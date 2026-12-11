import type {
  AccountAutomationOutcome,
  AutomationLogLevel,
  AutomationMode,
  AutomationProgressEvent,
  AutomationStepStage
} from '@shared/types/automation'

export interface AutomationAccountCredentials {
  id: string
  email: string
  password: string
  totpSecret: string
  recoveryEmail: string
}

export interface AutomationStepDrivers {
  loginGoogle: () => Promise<void>
  closePayments: () => Promise<{ closedCount: number; hadProfile: boolean }>
  inviteFamilyMembers: (inviteeEmails: string[]) => Promise<{ invited: string[] }>
}

export interface ExecuteAccountFlowParams {
  runId: string
  account: AutomationAccountCredentials
  mode: AutomationMode
  closePaymentsProfile: boolean
  inviteeEmails: string[]
  signal: AbortSignal
  onProgress: (event: AutomationProgressEvent) => void
  steps: AutomationStepDrivers
}

export class AutomationCancelledError extends Error {
  constructor() {
    super('操作已由用户中止')
    this.name = 'AutomationCancelledError'
  }
}

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new AutomationCancelledError()
  }
}

export async function executeAccountAutomationFlow(
  params: ExecuteAccountFlowParams
): Promise<AccountAutomationOutcome> {
  const { runId, account, mode, closePaymentsProfile, inviteeEmails, signal, onProgress, steps } =
    params

  const emit = (stage: AutomationStepStage, level: AutomationLogLevel, message: string) => {
    onProgress({
      runId,
      accountId: account.id,
      accountEmail: account.email,
      stage,
      level,
      message,
      timestamp: new Date().toISOString()
    })
  }

  try {
    throwIfAborted(signal)
    emit('google_login', 'info', `开始自动登录账号 ${account.email}...`)
    await steps.loginGoogle()
    emit('google_login', 'success', `账号 ${account.email} 登录就绪`)

    if (mode === 'login_only') {
      emit('done', 'success', `一键登录完成，浏览器窗口已保持独立打开`)
      return {
        accountId: account.id,
        email: account.email,
        success: true
      }
    }

    let paymentsClosed = false
    if (closePaymentsProfile) {
      throwIfAborted(signal)
      emit('close_payments', 'info', '正在打开 Google 支付中心检查并关闭现有支付资料...')
      const payRes = await steps.closePayments()
      paymentsClosed = payRes.closedCount > 0 || !payRes.hadProfile
      if (payRes.closedCount > 0) {
        emit('close_payments', 'success', `已关闭 ${payRes.closedCount} 份支付资料`)
      } else {
        emit('close_payments', 'info', '该账号当前无激活的支付资料，直接进入家庭组邀请')
      }
    }

    throwIfAborted(signal)
    emit(
      'family_invite',
      'info',
      `正在进入 Google 家庭组并发送邀请至: ${inviteeEmails.join(', ')}...`
    )
    const famRes = await steps.inviteFamilyMembers(inviteeEmails)
    emit(
      'done',
      'success',
      `家庭组邀请发送成功 (${famRes.invited.join(', ')})`
    )

    return {
      accountId: account.id,
      email: account.email,
      success: true,
      paymentsClosed,
      invitedEmails: famRes.invited
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const isCancel = err instanceof AutomationCancelledError || signal.aborted
    emit(
      'done',
      isCancel ? 'warning' : 'error',
      isCancel ? '任务已手动停止' : `执行中断: ${msg}`
    )
    return {
      accountId: account.id,
      email: account.email,
      success: false,
      errorMessage: msg
    }
  }
}
