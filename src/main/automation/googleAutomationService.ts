import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { AccountRepository } from '@main/db/accountRepository'
import type {
  AccountAutomationOutcome,
  AutomationLogLevel,
  AutomationProgressEvent,
  AutomationStepStage,
  FamilyAutomationRequest,
  FamilyAutomationResult,
  HealthCheckAccountOutcome,
  HealthCheckBatchResult,
  HealthCheckRequest
} from '@shared/types/automation'
import {
  buildAccountProfileDir,
  detectChromiumExecutable,
  openAccountBrowserSession,
  parseInviteeEmails
} from './browserLauncher'
import {
  closeGooglePaymentsProfile,
  ensureGoogleLoggedIn,
  inviteGoogleFamilyMembers
} from './googleFlows'
import { inspectAccountOnPage } from './accountHealthInspector'
import { executeAccountAutomationFlow } from './workflowOrchestrator'

export class GoogleAutomationService {
  private activeAbortController: AbortController | null = null

  constructor(
    private readonly repo: AccountRepository,
    private readonly profilesRootDir: string
  ) {}

  detectBrowser(customPath?: string) {
    const found = detectChromiumExecutable(process.platform, process.env, undefined, customPath)
    if (!found) {
      return { found: false }
    }
    return {
      found: true,
      executablePath: found.executablePath,
      browserName: found.browserName
    }
  }

  cancelActiveRun(): void {
    if (this.activeAbortController) {
      this.activeAbortController.abort()
    }
  }

  async run(
    request: FamilyAutomationRequest,
    onProgress: (event: AutomationProgressEvent) => void
  ): Promise<FamilyAutomationResult> {
    if (this.activeAbortController) {
      throw new Error('当前已有正在执行的浏览器自动化任务，请等待完成或先点击停止')
    }

    if (request.accountIds.length === 0) {
      throw new Error('请先选择要执行的 Gmail 账号')
    }

    const inviteeEmails =
      request.mode === 'family_invite' ? parseInviteeEmails(request.inviteeEmailsRaw) : []

    const browserInfo = detectChromiumExecutable(
      process.platform,
      process.env,
      undefined,
      request.customBrowserPath
    )
    if (!browserInfo) {
      throw new Error(
        '未在本机检测到 Google Chrome 或 Microsoft Edge 浏览器，请先安装 Chrome 或在高级选项指定浏览器路径'
      )
    }

    const runId = randomUUID()
    const abortController = new AbortController()
    this.activeAbortController = abortController

    const outcomes: AccountAutomationOutcome[] = []

    try {
      for (const accountId of request.accountIds) {
        if (abortController.signal.aborted) {
          break
        }

        const detail = this.repo.getAccountDetail(accountId)
        const profileDir = buildAccountProfileDir(this.profilesRootDir, detail.id, detail.email)

        const emitStage = (
          stage: AutomationStepStage,
          level: AutomationLogLevel,
          message: string
        ) => {
          onProgress({
            runId,
            accountId: detail.id,
            accountEmail: detail.email,
            stage,
            level,
            message,
            timestamp: new Date().toISOString()
          })
        }

        emitStage(
          'launch_browser',
          'info',
          `正在启动 ${browserInfo.browserName} 独立环境 (${detail.email})...`
        )

        let session: Awaited<ReturnType<typeof openAccountBrowserSession>> | null = null
        try {
          session = await openAccountBrowserSession({
            executablePath: browserInfo.executablePath,
            profileDir,
            proxyServer: request.proxyServer
          })

          if (session.reusedExisting) {
            emitStage('launch_browser', 'info', '已连接并复用当前已打开的该账号专属浏览器窗口')
          }

          const page = session.page
          const creds = {
            id: detail.id,
            email: detail.email,
            password: detail.password,
            totpSecret: detail.totpSecret,
            recoveryEmail: detail.recoveryEmail
          }

          const outcome = await executeAccountAutomationFlow({
            runId,
            account: creds,
            mode: request.mode,
            closePaymentsProfile: request.closePaymentsProfile,
            inviteeEmails,
            signal: abortController.signal,
            onProgress,
            steps: {
              loginGoogle: () =>
                ensureGoogleLoggedIn(
                  page,
                  creds,
                  (lvl, msg) => emitStage('google_login', lvl, msg),
                  abortController.signal
                ),
              closePayments: () =>
                closeGooglePaymentsProfile(
                  page,
                  creds,
                  (lvl, msg) => emitStage('close_payments', lvl, msg),
                  abortController.signal
                ),
              inviteFamilyMembers: (emails) =>
                inviteGoogleFamilyMembers(
                  page,
                  creds,
                  emails,
                  (lvl, msg) => emitStage('family_invite', lvl, msg),
                  abortController.signal
                )
            }
          })

          outcomes.push(outcome)

          // 一键登录模式始终保留浏览器窗口；家庭组模式仅在全部成功且勾选了“自动关闭浏览器”时才关闭窗口，报错时保留现场方便查看
          const shouldClose =
            request.mode !== 'login_only' &&
            Boolean(request.autoCloseBrowser) &&
            outcome.success
          await session.finish(shouldClose)
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          emitStage('done', 'error', `浏览器启动或执行失败: ${msg}`)
          outcomes.push({
            accountId: detail.id,
            email: detail.email,
            success: false,
            errorMessage: msg
          })
          if (session) {
            await session.finish(false)
          }
        }
      }

      return {
        runId,
        cancelled: abortController.signal.aborted,
        outcomes
      }
    } finally {
      this.activeAbortController = null
    }
  }

  async runHealthCheck(
    request: HealthCheckRequest,
    onProgress: (event: AutomationProgressEvent) => void,
    onAccountUpdated?: (accountId: string) => void
  ): Promise<HealthCheckBatchResult> {
    if (this.activeAbortController) {
      throw new Error('当前已有正在执行的浏览器自动化或巡检任务，请等待完成或先点击停止')
    }

    if (request.accountIds.length === 0) {
      throw new Error('没有需要检测的 Gmail 账号')
    }

    const browserInfo = detectChromiumExecutable(process.platform, process.env)
    if (!browserInfo) {
      throw new Error('未在本机检测到 Google Chrome 或 Microsoft Edge 浏览器')
    }

    const runId = randomUUID()
    const abortController = new AbortController()
    this.activeAbortController = abortController
    const outcomes: HealthCheckAccountOutcome[] = []
    const shouldCloseEach = request.autoCloseBrowser ?? true

    try {
      for (let idx = 0; idx < request.accountIds.length; idx++) {
        if (abortController.signal.aborted) {
          break
        }

        const accountId = request.accountIds[idx]
        const detail = this.repo.getAccountDetail(accountId)
        const profileDir = buildAccountProfileDir(this.profilesRootDir, detail.id, detail.email)

        const emitStage = (
          stage: AutomationStepStage,
          level: AutomationLogLevel,
          message: string
        ) => {
          onProgress({
            runId,
            accountId: detail.id,
            accountEmail: detail.email,
            stage,
            level,
            message: `[${idx + 1}/${request.accountIds.length}] ${message}`,
            timestamp: new Date().toISOString()
          })
        }

        emitStage('launch_browser', 'info', `正在启动 ${browserInfo.browserName} 巡检会话...`)

        let session: Awaited<ReturnType<typeof openAccountBrowserSession>> | null = null
        try {
          session = await openAccountBrowserSession({
            executablePath: browserInfo.executablePath,
            profileDir,
            proxyServer: request.proxyServer,
            headless: request.headless
          })

          const patch = await inspectAccountOnPage(
            session.page,
            {
              id: detail.id,
              email: detail.email,
              password: detail.password,
              totpSecret: detail.totpSecret,
              recoveryEmail: detail.recoveryEmail
            },
            emitStage,
            abortController.signal
          )

          this.repo.updateAccountHealth(detail.id, patch)
          onAccountUpdated?.(detail.id)

          outcomes.push({
            accountId: detail.id,
            email: detail.email,
            loginStatus: patch.loginStatus,
            antigravityStatus: patch.antigravityStatus,
            antigravityDetail: patch.antigravityDetail,
            familyStatus: patch.familyStatus,
            familyMemberCount: patch.familyMemberCount,
            familyInvitedCount: patch.familyInvitedCount,
            familyDetail: patch.familyDetail,
            errorMessage: patch.lastError ?? undefined
          })

          await session.finish(shouldCloseEach)
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          if (!abortController.signal.aborted) {
            this.repo.updateAccountHealth(detail.id, {
              loginStatus: 'error',
              antigravityStatus: 'unknown',
              antigravityDetail: '',
              familyStatus: 'unknown',
              familyMemberCount: 0,
              familyInvitedCount: 0,
              familyDetail: '',
              lastError: msg
            })
            onAccountUpdated?.(detail.id)
          }
          emitStage('done', abortController.signal.aborted ? 'warning' : 'error', msg)
          outcomes.push({
            accountId: detail.id,
            email: detail.email,
            loginStatus: 'error',
            antigravityStatus: 'unknown',
            antigravityDetail: '',
            familyStatus: 'unknown',
            familyMemberCount: 0,
            familyInvitedCount: 0,
            familyDetail: '',
            errorMessage: msg
          })
          if (session) {
            await session.finish(shouldCloseEach)
          }
        }
      }

      return {
        runId,
        cancelled: abortController.signal.aborted,
        outcomes
      }
    } finally {
      this.activeAbortController = null
    }
  }
}

export function resolveProfilesRootDir(userDataOrDbDir: string): string {
  return join(userDataOrDbDir, 'chrome-profiles')
}
