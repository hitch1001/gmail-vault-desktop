import type { Page } from 'puppeteer-core'
import type {
  AccountHealthPatch,
  AntigravityCheckStatus,
  FamilyCheckStatus,
  LoginCheckStatus
} from '@shared/types/account'
import type { AutomationLogLevel, AutomationStepStage } from '@shared/types/automation'
import { cancellableSleep, collectVisibleTextAcrossFrames } from './domHelpers'
import { completeGoogleAuthStateLoop, ensureGoogleLoggedIn } from './googleFlows'
import { throwIfAborted, type AutomationAccountCredentials } from './workflowOrchestrator'

// Antigravity / Google AI 明确不支持的账号服务条款关联地区
const BLOCKED_AGY_REGION_PATTERNS = [
  /^(中国|中华人民共和国|中国大陆|China|People's Republic of China)$/i,
  /^(香港|中国香港|Hong Kong)$/i,
  /^(澳门|中国澳门|Macao|Macau)$/i,
  /^(俄罗斯|Russia|Russian Federation)$/i,
  /^(白俄罗斯|Belarus)$/i,
  /^(伊朗|Iran)$/i,
  /^(朝鲜|North Korea|DPRK)$/i,
  /^(古巴|Cuba)$/i,
  /^(叙利亚|Syria)$/i
]

export function parseGoogleTosCountry(termsText: string): string | null {
  const patterns = [
    /国家\/地区版本[:：]\s*([^\r\n]+)/i,
    /國家\/地區版本[:：]\s*([^\r\n]+)/i,
    /Country version:\s*([^\r\n]+)/i
  ]
  for (const re of patterns) {
    const m = termsText.match(re)
    if (m && m[1]) {
      const cleaned = m[1].trim().replace(/[。.，,]+$/, '')
      if (cleaned) return cleaned
    }
  }
  return null
}

export interface AntigravityEvalSignals {
  tosCountry: string | null
  geminiUrl: string
  geminiBodyText: string
  hasAgePrompt: boolean
  cloudCodeVerdict?: { eligible: boolean; tierLabel?: string; reason?: string } | null
}

export function evaluateAntigravityEligibility(signals: AntigravityEvalSignals): {
  status: AntigravityCheckStatus
  detail: string
} {
  if (signals.cloudCodeVerdict) {
    if (!signals.cloudCodeVerdict.eligible) {
      return {
        status: 'ineligible',
        detail: signals.cloudCodeVerdict.reason || 'CloudCode 接口返回账号不可用'
      }
    }
    const regionPart = signals.tosCountry ? ` · ${signals.tosCountry}` : ''
    return {
      status: 'eligible',
      detail: `${signals.cloudCodeVerdict.tierLabel || '可用'}${regionPart}`
    }
  }

  const country = signals.tosCountry?.trim() || null
  if (country && BLOCKED_AGY_REGION_PATTERNS.some((re) => re.test(country))) {
    return {
      status: 'ineligible',
      detail: `地区受限 (${country})`
    }
  }

  const text = signals.geminiBodyText || ''
  const url = signals.geminiUrl || ''

  if (
    signals.hasAgePrompt ||
    url.includes('age-verification') ||
    /验证你的年龄|验证您的年龄|未满\s*18|verify your age|not old enough to access/i.test(text)
  ) {
    return {
      status: 'ineligible',
      detail: '需完成 18+ 年龄验证'
    }
  }

  if (
    /管理员未启用|管理员已停用|无权访问.*Gemini|disabled by your administrator|contact your administrator/i.test(
      text
    )
  ) {
    return {
      status: 'ineligible',
      detail: 'Workspace 组织管理员限制'
    }
  }

  if (
    /目前不支持你所在的地区|不支持你的账号|isn't available in your country|not supported for your account/i.test(
      text
    )
  ) {
    return {
      status: 'ineligible',
      detail: country ? `地区或账号受限 (${country})` : 'AI 服务地区或账号受限'
    }
  }

  const hasAiPro = /Gemini Advanced|AI Pro|AI Ultra|Google One AI/i.test(text)
  const tierPrefix = hasAiPro ? 'AI Pro' : '可用'

  return {
    status: 'eligible',
    detail: country ? `${tierPrefix} · ${country}` : tierPrefix
  }
}

export interface FamilySnapshotInput {
  url: string
  bodyText: string
  memberLinkCount: number
  pendingInviteLinkCount: number
}

export function parseFamilyPageSnapshot(snap: FamilySnapshotInput): {
  familyStatus: FamilyCheckStatus
  memberCount: number
  invitedCount: number
  detail: string
} {
  const { url, bodyText, memberLinkCount, pendingInviteLinkCount } = snap

  const isCreateView =
    url.includes('/family/create') ||
    (/创建家庭群组|Create a family group/i.test(bodyText) &&
      !/您的家庭群组|Your family group|删除家庭群组|退出家庭群组|Delete family group|Leave family group/i.test(
        bodyText
      ))

  if (isCreateView) {
    return {
      familyStatus: 'none',
      memberCount: 0,
      invitedCount: 0,
      detail: '未加入家庭组'
    }
  }

  const isManager =
    /删除家庭群组|Delete family group/i.test(bodyText) ||
    /\((您|You)\)[\s\S]{0,40}(家庭群组管理员|Family manager)/i.test(bodyText)

  const role: FamilyCheckStatus = isManager ? 'manager' : 'member'
  const roleLabel = role === 'manager' ? '管理员' : '成员'

  // 解析已发送待接受邀请数量
  const textInviteMatches = bodyText.match(/已发送邀请|Invitation sent/gi)?.length ?? 0
  const invitedCount = Math.max(pendingInviteLinkCount, textInviteMatches)

  // 解析已加入成员数：优先结合“还可以邀请 X 人”反推，与 DOM 成员链接数交叉校验
  let derivedJoined: number | null = null
  const remainMatch =
    bodyText.match(/还(?:可以|能|可)邀请\s*(\d+)\s*(?:人|位|名)/) ||
    bodyText.match(/invite\s+(?:up\s+to\s+)?(\d+)\s+more/i)

  if (remainMatch) {
    const remainSlots = Number(remainMatch[1])
    if (remainSlots >= 0 && remainSlots <= 5) {
      const totalOccupied = 6 - remainSlots
      derivedJoined = Math.max(1, totalOccupied - invitedCount)
    }
  }

  const fromLinks = 1 + Math.max(0, memberLinkCount)
  const memberCount = Math.min(
    6,
    Math.max(1, derivedJoined !== null ? derivedJoined : fromLinks)
  )

  const inviteSuffix = invitedCount > 0 ? ` (+${invitedCount}待接受)` : ''
  return {
    familyStatus: role,
    memberCount,
    invitedCount,
    detail: `${roleLabel} · ${memberCount}/6人${inviteSuffix}`
  }
}

function classifyLoginError(errMessage: string): LoginCheckStatus {
  if (/密码不正确|Wrong password|未保存登录密码/i.test(errMessage)) {
    return 'wrong_password'
  }
  if (/已停用|被停用|已被锁定|disabled|suspended/i.test(errMessage)) {
    return 'disabled'
  }
  if (/安全校验|人机|短信|两步验证|验证码/i.test(errMessage)) {
    return 'risk_challenge'
  }
  return 'error'
}

export async function inspectAccountOnPage(
  page: Page,
  account: AutomationAccountCredentials,
  emit: (stage: AutomationStepStage, level: AutomationLogLevel, message: string) => void,
  signal: AbortSignal
): Promise<AccountHealthPatch> {
  // 1. 检测账号是否能正常登录
  emit('google_login', 'info', `正在检测账号 ${account.email} 登录状态...`)
  try {
    await ensureGoogleLoggedIn(
      page,
      account,
      (lvl, msg) => emit('google_login', lvl, msg),
      signal
    )
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const pageText = await collectVisibleTextAcrossFrames(page).catch(() => '')
    const combined = `${msg} ${pageText}`
    const loginStatus = classifyLoginError(combined)

    emit('google_login', 'error', `登录检测未通过: ${msg}`)
    return {
      loginStatus,
      antigravityStatus: 'unknown',
      antigravityDetail: '因未登录跳过',
      familyStatus: 'unknown',
      familyMemberCount: 0,
      familyInvitedCount: 0,
      familyDetail: '因未登录跳过',
      lastError: msg
    }
  }

  emit('google_login', 'success', 'Google 账号可正常登录')

  // 2. 检测账号关联国家/地区与 Antigravity / Google AI 可用性
  throwIfAborted(signal)
  emit('check_antigravity', 'info', '正在检测账号关联地区与 Antigravity 可用资格...')

  let tosCountry: string | null = null
  try {
    await page.goto('https://policies.google.com/terms?hl=zh-CN', {
      waitUntil: 'domcontentloaded',
      timeout: 25_000
    })
    await cancellableSleep(900, signal)
    const termsText = await collectVisibleTextAcrossFrames(page)
    tosCountry = parseGoogleTosCountry(termsText)
  } catch {
    // ignore ToS fetch failure, continue to Gemini check
  }

  let geminiUrl = ''
  let geminiBodyText = ''
  let hasAgePrompt = false
  try {
    await page.goto('https://gemini.google.com/app?hl=zh-CN', {
      waitUntil: 'domcontentloaded',
      timeout: 30_000
    })
    await cancellableSleep(2000, signal)
    if (page.url().includes('accounts.google.com')) {
      await completeGoogleAuthStateLoop(
        page,
        account,
        (lvl, msg) => emit('check_antigravity', lvl, msg),
        signal,
        async () => !page.url().includes('accounts.google.com')
      )
      await cancellableSleep(1500, signal)
    }
    geminiUrl = page.url()
    geminiBodyText = await collectVisibleTextAcrossFrames(page)
    hasAgePrompt = geminiUrl.includes('age-verification')
  } catch {
    // fallback to ToS country signal if Gemini page timed out
  }

  const agyVerdict = evaluateAntigravityEligibility({
    tosCountry,
    geminiUrl,
    geminiBodyText,
    hasAgePrompt
  })

  emit(
    'check_antigravity',
    agyVerdict.status === 'eligible' ? 'success' : 'warning',
    `Antigravity 判定结果: ${agyVerdict.detail}`
  )

  // 3. 检测账号是否加入家庭组以及家庭组成员人数
  throwIfAborted(signal)
  emit('check_family', 'info', '正在读取 Google 家庭群组状态与成员人数...')

  let familySnap = {
    familyStatus: 'unknown' as FamilyCheckStatus,
    memberCount: 0,
    invitedCount: 0,
    detail: '读取超时'
  }

  try {
    await page.goto('https://myaccount.google.com/family/details?hl=zh-CN', {
      waitUntil: 'domcontentloaded',
      timeout: 30_000
    })
    if (page.url().includes('accounts.google.com')) {
      await completeGoogleAuthStateLoop(
        page,
        account,
        (lvl, msg) => emit('check_family', lvl, msg),
        signal,
        async () => !page.url().includes('accounts.google.com')
      )
    }
    await cancellableSleep(2000, signal)

    const domCounts = await page
      .evaluate(() => {
        const memberLinks = new Set(
          Array.from(document.querySelectorAll('a[href*="family/member/"]')).map((a) =>
            a.getAttribute('href')
          )
        )
        const inviteLinks = new Set(
          Array.from(document.querySelectorAll('a[href*="family/invitation/"]')).map((a) =>
            a.getAttribute('href')
          )
        )
        return {
          memberLinkCount: memberLinks.size,
          pendingInviteLinkCount: inviteLinks.size
        }
      })
      .catch(() => ({ memberLinkCount: 0, pendingInviteLinkCount: 0 }))

    const famText = await collectVisibleTextAcrossFrames(page)
    familySnap = parseFamilyPageSnapshot({
      url: page.url(),
      bodyText: famText,
      memberLinkCount: domCounts.memberLinkCount,
      pendingInviteLinkCount: domCounts.pendingInviteLinkCount
    })

    emit('check_family', 'success', `家庭组状态: ${familySnap.detail}`)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    emit('check_family', 'warning', `家庭组页面读取异常: ${msg}`)
  }

  emit(
    'done',
    'success',
    `巡检完成 — 登录正常 | AGY: ${agyVerdict.detail} | 家庭组: ${familySnap.detail}`
  )

  return {
    loginStatus: 'ok',
    antigravityStatus: agyVerdict.status,
    antigravityDetail: agyVerdict.detail,
    familyStatus: familySnap.familyStatus,
    familyMemberCount: familySnap.memberCount,
    familyInvitedCount: familySnap.invitedCount,
    familyDetail: familySnap.detail,
    lastError: null
  }
}
