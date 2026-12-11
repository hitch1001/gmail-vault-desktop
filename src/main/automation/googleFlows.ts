import type { Page } from 'puppeteer-core'
import { generateTotp } from '@main/services/totpService'
import type { AutomationLogLevel } from '@shared/types/automation'
import {
  cancellableSleep,
  clickMatchingTextAcrossFrames,
  collectVisibleTextAcrossFrames,
  findVisibleInputAcrossFrames,
  getAllFrames,
  scrollAllFramesToBottom,
  typeIntoInputCleanly
} from './domHelpers'
import { throwIfAborted, type AutomationAccountCredentials } from './workflowOrchestrator'

type StepLogger = (level: AutomationLogLevel, message: string) => void

async function isSignedIntoMyAccount(page: Page, targetEmail: string): Promise<boolean> {
  const url = page.url()
  if (!url.startsWith('https://myaccount.google.com')) {
    return false
  }
  try {
    return await page.evaluate((emailLower) => {
      const signOutOrAvatar = document.querySelector(
        'a[href*="SignOutOptions"], a[aria-label*="@"], img[alt*="@"]'
      )
      const signInBtn = document.querySelector('a[href*="ServiceLogin"]')
      if (signInBtn && !signOutOrAvatar) {
        return false
      }
      const html = document.documentElement.innerHTML.toLowerCase()
      return Boolean(signOutOrAvatar) && html.includes(emailLower)
    }, targetEmail.toLowerCase())
  } catch {
    return false
  }
}

/**
 * 处理 Google 登录与中途二次验证 (Re-auth) 状态机：
 * 自动完成选号 -> 邮箱 -> 密码 -> 切换到 TOTP / 辅助邮箱 -> 6位 2FA 动态码 -> 跳过通行密钥推广
 */
export async function completeGoogleAuthStateLoop(
  page: Page,
  account: AutomationAccountCredentials,
  log: StepLogger,
  signal: AbortSignal,
  isDoneCheck: () => Promise<boolean>
): Promise<void> {
  const startMs = Date.now()
  let maxWaitMs = 95_000
  let manualGateWarned = false
  let lastActionKey = ''
  let lastActionAt = 0

  const canAct = (key: string, cooldownMs = 2600): boolean => {
    const now = Date.now()
    if (key === lastActionKey && now - lastActionAt < cooldownMs) {
      return false
    }
    lastActionKey = key
    lastActionAt = now
    return true
  }

  while (Date.now() - startMs < maxWaitMs) {
    throwIfAborted(signal)

    if (await isDoneCheck()) {
      return
    }

    const url = page.url()
    const bodyText = await collectVisibleTextAcrossFrames(page)

    // 1. 快速识别明确的密码错误或账号不存在报错
    if (/密码不正确|Wrong password/i.test(bodyText)) {
      throw new Error('Google 提示登录密码不正确，请核对该账号保存的密码')
    }
    if (/找不到您的 Google 账号|Couldn't find your Google Account/i.test(bodyText)) {
      throw new Error(`Google 提示找不到账号: ${account.email}`)
    }

    // 2. 检测人机验证 / 手机短信验证码（严格遵守边界，不自动破解验证码，保持窗口供用户在界面直接操作完成）
    const hasCaptchaOrSms =
      url.includes('/challenge/ipp') ||
      url.includes('/challenge/iap') ||
      url.includes('/sorry/') ||
      /证明您不是机器人|Confirm you're not a robot|输入您收到的验证码.*短信/i.test(bodyText)

    if (hasCaptchaOrSms) {
      if (!manualGateWarned) {
        manualGateWarned = true
        maxWaitMs = Math.max(maxWaitMs, Date.now() - startMs + 180_000)
        log(
          'warning',
          '检测到 Google 安全校验（人机/短信验证），请在已打开的 Chrome 窗口中手动完成，完成后程序将自动继续...'
        )
      }
      await cancellableSleep(1500, signal)
      continue
    }

    // 3. 登录成功后的推广拦截页（通行密钥 Passkey / 恢复信息确认 / 暂不跳过）
    if (
      url.includes('/speedbump/') ||
      url.includes('passkeyenrollment') ||
      url.includes('/signinoptions/') ||
      /使用通行密钥更快登录|Sign in faster with a passkey|简化您的登录体验/i.test(bodyText)
    ) {
      if (canAct('skip_speedbump', 2200)) {
        const skipped = await clickMatchingTextAcrossFrames(page, [
          /^(暂不|跳过|以后再说|不，谢谢|取消|Not now|Skip|No thanks|Cancel)$/i
        ])
        if (skipped) {
          log('info', '已自动跳过 Google 通行密钥/安全建议引导页')
          await cancellableSleep(1500, signal)
          continue
        }
      }
    }

    // 4. 2FA TOTP 6位验证码输入框
    const totpInput = await findVisibleInputAcrossFrames(page, [
      'input#totpPin',
      'input[name="totpPin"]',
      'input[type="tel"][autocomplete="one-time-code"]',
      'input[id*="totp" i]'
    ])
    if (totpInput) {
      if (!account.totpSecret) {
        await totpInput.handle.dispose()
        if (!manualGateWarned) {
          manualGateWarned = true
          maxWaitMs = Math.max(maxWaitMs, Date.now() - startMs + 180_000)
          log(
            'warning',
            '页面要求输入两步验证码，但该账号未保存 2FA 密钥，请在 Chrome 窗口中手动输入验证码...'
          )
        }
        await cancellableSleep(1500, signal)
        continue
      }

      if (canAct('fill_totp', 4500)) {
        let token = generateTotp(account.totpSecret)
        if (token.remainingSeconds <= 3) {
          log('info', `当前 2FA 验证码仅剩 ${token.remainingSeconds}s，等待下一周期刷新后填入...`)
          await cancellableSleep((token.remainingSeconds + 1) * 1000, signal)
          token = generateTotp(account.totpSecret)
        }

        log('info', `正在填入 6 位 2FA 动态验证码 (${token.code})...`)
        await typeIntoInputCleanly(page, totpInput.handle, token.code)
        await totpInput.handle.dispose()

        const clickedNext = await clickMatchingTextAcrossFrames(page, [
          /^(下一步|继续|验证|确认|Next|Verify|Continue)$/i
        ])
        if (!clickedNext) {
          await page.keyboard.press('Enter')
        }
        await cancellableSleep(2200, signal)
        continue
      }
      await totpInput.handle.dispose()
    }

    // 5. 辅助邮箱验证输入框 (Confirm your recovery email)
    const recoveryInput = await findVisibleInputAcrossFrames(page, [
      'input#knowledge-preregistered-email-response',
      'input[name="knowledgePreregisteredEmailResponse"]'
    ])
    if (recoveryInput && account.recoveryEmail) {
      if (canAct('fill_recovery_email', 4000)) {
        log('info', `正在自动填入辅助邮箱验证 (${account.recoveryEmail})...`)
        await typeIntoInputCleanly(page, recoveryInput.handle, account.recoveryEmail)
        await recoveryInput.handle.dispose()
        const clicked = await clickMatchingTextAcrossFrames(page, [/^(下一步|确认|Next|Confirm)$/i])
        if (!clicked) await page.keyboard.press('Enter')
        await cancellableSleep(2200, signal)
        continue
      }
      await recoveryInput.handle.dispose()
    }

    // 6. 登录密码输入框
    const pwdInput = await findVisibleInputAcrossFrames(page, [
      'input[name="Passwd"]',
      'input[type="password"]'
    ])
    if (pwdInput) {
      if (!account.password) {
        await pwdInput.handle.dispose()
        throw new Error('该账号未保存登录密码，无法自动填写密码')
      }
      if (canAct('fill_password', 4000)) {
        log('info', '正在自动填写登录密码...')
        await typeIntoInputCleanly(page, pwdInput.handle, account.password)
        await pwdInput.handle.dispose()
        const clicked = await clickMatchingTextAcrossFrames(page, [/^(下一步|继续|登录|Next|Sign in)$/i])
        if (!clicked) await page.keyboard.press('Enter')
        await cancellableSleep(2400, signal)
        continue
      }
      await pwdInput.handle.dispose()
    }

    // 7. 邮箱账号输入框
    const emailInput = await findVisibleInputAcrossFrames(page, [
      'input#identifierId',
      'input[type="email"][name="identifier"]',
      'input[type="email"]'
    ])
    if (emailInput && url.includes('accounts.google.com')) {
      if (canAct('fill_email', 4000)) {
        log('info', `正在填写 Gmail 邮箱地址 ${account.email}...`)
        await typeIntoInputCleanly(page, emailInput.handle, account.email)
        await emailInput.handle.dispose()
        const clicked = await clickMatchingTextAcrossFrames(page, [/^(下一步|继续|Next|Continue)$/i])
        if (!clicked) await page.keyboard.press('Enter')
        await cancellableSleep(2200, signal)
        continue
      }
      await emailInput.handle.dispose()
    }

    // 8. 账号列表选择页 (Account Chooser)
    if (url.includes('accounts.google.com') && canAct('account_chooser', 2500)) {
      const pickedTarget = await page
        .evaluate((targetLower) => {
          const item = document.querySelector(
            `[data-identifier="${targetLower}"], [data-email="${targetLower}"]`
          ) as HTMLElement | null
          if (item) {
            item.click()
            return true
          }
          return false
        }, account.email.toLowerCase())
        .catch(() => false)

      if (pickedTarget) {
        await cancellableSleep(1800, signal)
        continue
      }

      const clickedUseAnother = await clickMatchingTextAcrossFrames(page, [
        /使用其他账号|添加其他账号|Use another account/i
      ])
      if (clickedUseAnother) {
        await cancellableSleep(1800, signal)
        continue
      }
    }

    // 9. 如果处在两步验证挑战页但默认弹出了手机推送/Passkey，自动切换到「Google 身份验证器 (TOTP)」或「辅助邮箱」
    if (url.includes('accounts.google.com') && url.includes('/challenge/')) {
      if (canAct('switch_2fa_method', 3000)) {
        const pickedTotp =
          (await page
            .evaluate(() => {
              const el = document.querySelector('[data-challengetype="6"]') as HTMLElement | null
              if (el) {
                el.click()
                return true
              }
              return false
            })
            .catch(() => false)) ||
          (await clickMatchingTextAcrossFrames(page, [
            /身份验证器|Google Authenticator|验证码应用|Authenticator app/i
          ]))

        if (pickedTotp) {
          log('info', '已切换验证方式至 Google 身份验证器 (2FA TOTP)')
          await cancellableSleep(1800, signal)
          continue
        }

        if (account.recoveryEmail) {
          const pickedRecovery = await clickMatchingTextAcrossFrames(page, [
            /确认您的辅助邮箱|Confirm your recovery email/i
          ])
          if (pickedRecovery) {
            log('info', '已切换验证方式至确认辅助邮箱')
            await cancellableSleep(1800, signal)
            continue
          }
        }

        const clickedTryAnother = await clickMatchingTextAcrossFrames(page, [
          /尝试其他方式|试试其他方式|其他验证方式|Try another way|More ways to verify/i
        ])
        if (clickedTryAnother) {
          log('info', '正在打开其他两步验证方式列表...')
          await cancellableSleep(1800, signal)
          continue
        }
      }
    }

    await cancellableSleep(700, signal)
  }

  throw new Error('等待 Google 登录完成超时，请检查打开的 Chrome 窗口页面状态')
}

export async function ensureGoogleLoggedIn(
  page: Page,
  account: AutomationAccountCredentials,
  log: StepLogger,
  signal: AbortSignal
): Promise<void> {
  await page.goto('https://myaccount.google.com/?hl=zh-CN', {
    waitUntil: 'domcontentloaded',
    timeout: 35_000
  })
  await cancellableSleep(1200, signal)

  if (await isSignedIntoMyAccount(page, account.email)) {
    log('info', '检测到独立浏览器会话已处于登录状态，直接复用会话')
    return
  }

  const loginUrl =
    'https://accounts.google.com/signin/v2/identifier?hl=zh-CN&flowName=GlifWebSignIn&flowEntry=ServiceLogin&continue=https%3A%2F%2Fmyaccount.google.com%2F%3Fhl%3Dzh-CN'
  await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 35_000 })

  await completeGoogleAuthStateLoop(page, account, log, signal, () =>
    isSignedIntoMyAccount(page, account.email)
  )
}

/**
 * 自动检查并关闭 Google 支付资料 (payments.google.com)
 */
export async function closeGooglePaymentsProfile(
  page: Page,
  account: AutomationAccountCredentials,
  log: StepLogger,
  signal: AbortSignal
): Promise<{ closedCount: number; hadProfile: boolean }> {
  await page.goto('https://payments.google.com/gp/w/home/settings?hl=zh-CN', {
    waitUntil: 'domcontentloaded',
    timeout: 40_000
  })

  // 若重定向到登录/二次验证，先自动过验证
  if (page.url().includes('accounts.google.com')) {
    await completeGoogleAuthStateLoop(page, account, log, signal, async () =>
      page.url().startsWith('https://payments.google.com')
    )
  }

  // 等待 Google Payments 的嵌套 iframe 加载完成
  let closeBtnFound = false
  for (let attempt = 0; attempt < 16; attempt++) {
    throwIfAborted(signal)
    await cancellableSleep(1000, signal)
    await scrollAllFramesToBottom(page)

    const currentUrl = page.url()
    const allText = await collectVisibleTextAcrossFrames(page)

    if (/关闭付款资料|Close payments profile|關閉付款設定檔/i.test(allText)) {
      closeBtnFound = true
      break
    }

    if (
      currentUrl.includes('/signup') ||
      /您还没有付款资料|没有付款资料|You don't have a payments profile|设置付款资料|添加付款方式/i.test(
        allText
      )
    ) {
      if (attempt >= 4) {
        return { closedCount: 0, hadProfile: false }
      }
    }
  }

  if (!closeBtnFound) {
    return { closedCount: 0, hadProfile: false }
  }

  log('info', '检测到激活的支付资料，正在点击「关闭付款资料」...')
  const clickedOpenClose = await clickMatchingTextAcrossFrames(page, [
    /^(关闭付款资料|Close payments profile|關閉付款設定檔)$/i,
    /关闭付款资料|Close payments profile/i
  ])
  if (!clickedOpenClose) {
    throw new Error('找到了支付资料页面但未能点击「关闭付款资料」按钮，请在浏览器窗口确认')
  }

  await cancellableSleep(2500, signal)

  // 点击关闭付款资料后，Google 常弹出二次密码验证（整页跳转或内嵌 iframe 密码框）
  const hasReauthInput = await findVisibleInputAcrossFrames(page, [
    'input[name="Passwd"]',
    'input[type="password"]',
    'input#totpPin'
  ])
  if (page.url().includes('accounts.google.com') || hasReauthInput) {
    if (hasReauthInput) await hasReauthInput.handle.dispose()
    log('info', '关闭支付资料触发 Google 二次身份确认，正在自动验证密码/2FA...')
    await completeGoogleAuthStateLoop(page, account, log, signal, async () => {
      if (page.url().includes('accounts.google.com')) return false
      const txt = await collectVisibleTextAcrossFrames(page)
      return /为什么要关闭|Why are you closing|关闭您的付款资料|Close your payments profile/i.test(
        txt
      )
    })
  }

  // 等待关闭原因表单加载并滚动到底部
  for (let i = 0; i < 12; i++) {
    await cancellableSleep(1000, signal)
    await scrollAllFramesToBottom(page)
    const txt = await collectVisibleTextAcrossFrames(page)
    if (/为什么要关闭|Why are you closing|关闭您的付款资料|Close your payments profile/i.test(txt)) {
      break
    }
  }

  // 选择关闭原因（兼容原生 <select> 和 Material 下拉框）
  log('info', '正在选择关闭支付资料原因并提交确认...')
  for (const frame of getAllFrames(page)) {
    try {
      const selectedNative = await frame.evaluate(() => {
        const selects = Array.from(document.querySelectorAll('select'))
        for (const sel of selects) {
          if (sel.options.length > 1) {
            // 优先选第 1 个非空且非“其他”的原因，避免要求填写额外文本框
            let targetIdx = 1
            for (let i = 1; i < sel.options.length; i++) {
              const label = sel.options[i].textContent || ''
              if (label.trim() && !/其他|Other/i.test(label)) {
                targetIdx = i
                break
              }
            }
            sel.selectedIndex = targetIdx
            sel.dispatchEvent(new Event('change', { bubbles: true }))
            return true
          }
        }
        return false
      })
      if (selectedNative) break
    } catch {
      // ignore
    }
  }

  // 尝试点击 Material 风格原因下拉框
  const openedReasonDropdown = await clickMatchingTextAcrossFrames(page, [
    /为什么要关闭|选择原因|Why are you closing|Select a reason/i
  ])
  if (openedReasonDropdown) {
    await cancellableSleep(700, signal)
    await clickMatchingTextAcrossFrames(page, [
      /不再需要|不需要此|不常使用|找到了其他|don't need|no longer need|don't use/i
    ])
    await cancellableSleep(600, signal)
  }

  // 如果出现必填的补充原因输入框，自动填上简短说明
  const reasonTextInput = await findVisibleInputAcrossFrames(page, [
    'input[aria-label*="原因" i]',
    'textarea[aria-label*="原因" i]',
    'input[aria-label*="reason" i]',
    'textarea[aria-label*="reason" i]'
  ])
  if (reasonTextInput) {
    await typeIntoInputCleanly(page, reasonTextInput.handle, 'No longer needed')
    await reasonTextInput.handle.dispose()
  }

  await scrollAllFramesToBottom(page)
  await cancellableSleep(500, signal)

  const confirmedClose = await clickMatchingTextAcrossFrames(page, [
    /^(关闭付款资料|确认关闭|Close payments profile)$/i
  ])
  if (!confirmedClose) {
    throw new Error('未能点击最终的「关闭付款资料」确认按钮，请在打开的 Chrome 窗口中确认')
  }

  // 等待关闭请求提交完成
  for (let i = 0; i < 15; i++) {
    await cancellableSleep(1000, signal)
    const url = page.url()
    const txt = await collectVisibleTextAcrossFrames(page)
    if (
      url.includes('myaccount.google.com') ||
      url.includes('/signup') ||
      /已关闭|closed|没有付款资料|设置付款资料/i.test(txt) ||
      !/为什么要关闭|Why are you closing/i.test(txt)
    ) {
      return { closedCount: 1, hadProfile: true }
    }
  }

  return { closedCount: 1, hadProfile: true }
}

/**
 * 自动创建/进入 Google 家庭群组并向指定邮箱列表发送邀请
 */
export async function inviteGoogleFamilyMembers(
  page: Page,
  account: AutomationAccountCredentials,
  inviteeEmails: string[],
  log: StepLogger,
  signal: AbortSignal
): Promise<{ invited: string[] }> {
  await page.goto('https://myaccount.google.com/family/details?hl=zh-CN', {
    waitUntil: 'domcontentloaded',
    timeout: 40_000
  })

  if (page.url().includes('accounts.google.com')) {
    await completeGoogleAuthStateLoop(page, account, log, signal, async () =>
      !page.url().includes('accounts.google.com')
    )
  }

  await cancellableSleep(2200, signal)

  // 状态推进循环：如果尚未建组 -> 点「创建家庭群组」 -> 点「确认」管理员 -> 点「邀请家庭成员」直到出现邮箱输入框
  const inviteInputSelectors = [
    'input[type="email"]',
    'input[aria-label*="电子邮件" i]',
    'input[aria-label*="邮箱" i]',
    'input[aria-label*="Email" i]',
    'input[placeholder*="电子邮件" i]',
    'input[placeholder*="邮箱" i]',
    'input[placeholder*="Email" i]',
    '[role="combobox"] input',
    'input[aria-autocomplete="list"]'
  ]

  let inviteInputFound = false
  for (let step = 0; step < 18; step++) {
    throwIfAborted(signal)

    if (page.url().includes('accounts.google.com')) {
      await completeGoogleAuthStateLoop(page, account, log, signal, async () =>
        !page.url().includes('accounts.google.com')
      )
    }

    const inputCandidate = await findVisibleInputAcrossFrames(page, inviteInputSelectors)
    if (inputCandidate) {
      await inputCandidate.handle.dispose()
      inviteInputFound = true
      break
    }

    const allText = await collectVisibleTextAcrossFrames(page)

    // 1. 尚未创建家庭组：点击「创建家庭群组 / 开始使用」
    const clickedCreate = await clickMatchingTextAcrossFrames(page, [
      /^(创建家庭群组|立即创建|开始创建|开始使用|Create a family group|Get started)$/i,
      /创建家庭群组|Create a family group/i
    ])
    if (clickedCreate) {
      log('info', '该账号尚未建组，正在自动创建 Google 家庭群组...')
      await cancellableSleep(2000, signal)
      continue
    }

    // 2. 确认成为家庭群组管理员
    if (/家庭群组管理员|family manager/i.test(allText)) {
      const clickedConfirmMgr = await clickMatchingTextAcrossFrames(page, [
        /^(确认|确定|继续|Confirm|Continue)$/i
      ])
      if (clickedConfirmMgr) {
        log('info', '已确认成为家庭群组管理员，正在进入成员邀请页...')
        await cancellableSleep(2200, signal)
        continue
      }
    }

    // 3. 已有家庭组详情页：点击「邀请家庭成员 / 发送邀请」
    const clickedInviteEntry = await clickMatchingTextAcrossFrames(page, [
      /邀请家庭成员|邀请成员|发送邀请|Invite family member|Invite member|Send invitations/i
    ])
    if (clickedInviteEntry) {
      log('info', '正在打开「邀请家庭成员」输入框...')
      await cancellableSleep(2200, signal)
      continue
    }

    // 4. 若满员无法邀请则给出清晰报错
    if (/已满|最多.*6.*名|family group is full/i.test(allText) && step >= 4) {
      throw new Error('该 Google 家庭群组人数已满（上限 6 人），无法继续发送新邀请')
    }

    await cancellableSleep(1000, signal)
  }

  if (!inviteInputFound) {
    // 尝试直接跳家庭组邀请直达路由再找一次输入框
    await page.goto('https:// families.google.com/families?hl=zh-CN'.replace(/\s+/g, ''), {
      waitUntil: 'domcontentloaded',
      timeout: 30_000
    }).catch(() => {})
    await cancellableSleep(2200, signal)
    await clickMatchingTextAcrossFrames(page, [
      /邀请家庭成员|邀请成员|发送邀请|Invite family member|Send invitations/i
    ])
    await cancellableSleep(2000, signal)
    const retryCandidate = await findVisibleInputAcrossFrames(page, inviteInputSelectors)
    if (retryCandidate) {
      await retryCandidate.handle.dispose()
      inviteInputFound = true
    }
  }

  if (!inviteInputFound) {
    throw new Error('未定位到家庭组成员邮箱输入框，请在打开的 Chrome 窗口中检查当前账号家庭组状态')
  }

  for (const targetEmail of inviteeEmails) {
    throwIfAborted(signal)
    const inputMatch = await findVisibleInputAcrossFrames(page, inviteInputSelectors)
    if (!inputMatch) {
      throw new Error(`准备输入 ${targetEmail} 时未找到受邀邮箱输入框`)
    }

    log('info', `正在填入受邀成员邮箱: ${targetEmail}`)
    await inputMatch.handle.click()
    await inputMatch.handle.type(targetEmail, { delay: 25 })
    await inputMatch.handle.dispose()
    await cancellableSleep(700, signal)

    // 如果 Google 弹出联系人建议下拉项 [role="option"]，优先点击对应选项；否则回车确认胶囊(chip)
    const EscapeRegex = targetEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pickedAutocomplete = await clickMatchingTextAcrossFrames(
      page,
      [new RegExp(EscapeRegex, 'i')],
      { candidateSelector: '[role="option"], li[data-value], [data-email]' }
    )
    if (!pickedAutocomplete) {
      await page.keyboard.press('Enter')
    }
    await cancellableSleep(600, signal)
  }

  log('info', '正在点击「发送」家庭组邀请...')
  const clickedSend = await clickMatchingTextAcrossFrames(page, [
    /^(发送|发送邀请|邀请|Send|Send invitations|Invite)$/i
  ])
  if (!clickedSend) {
    throw new Error('已填入受邀邮箱，但未能点击「发送」按钮，请在打开的 Chrome 窗口手动点击发送')
  }

  await cancellableSleep(3200, signal)

  // 发送邀请后若触发二次身份确认，自动过验证
  if (page.url().includes('accounts.google.com')) {
    log('info', '发送家庭组邀请触发二次身份确认，正在自动验证...')
    await completeGoogleAuthStateLoop(page, account, log, signal, async () =>
      !page.url().includes('accounts.google.com')
    )
    await cancellableSleep(2500, signal)
  }

  const finalText = await collectVisibleTextAcrossFrames(page)
  if (/无法发送邀请|不能邀请|12 个月内只能切换|上限|Couldn't send|limit/i.test(finalText)) {
    throw new Error('Google 家庭组页面返回发送受限提示，请查看打开的 Chrome 窗口详情')
  }

  return { invited: inviteeEmails }
}
