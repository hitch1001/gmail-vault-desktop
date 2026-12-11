import { normalizeTotpInput } from './totpService'
import type { ClipboardParseResult, ParsedAccountItem } from '@shared/types/account'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const NULL_PLACEHOLDERS = new Set([
  'null',
  'none',
  'nil',
  'undefined',
  'n/a',
  'na',
  '无',
  '空',
  '-',
  '--'
])

export function cleanAccountCell(raw: string, stripEdgeDashes = false): string {
  let val = (raw ?? '').trim()
  if (!val) return ''
  if (stripEdgeDashes) {
    val = val.replace(/^-{2,}/, '').replace(/-{2,}$/, '').trim()
  }
  if (!val) return ''
  if (NULL_PLACEHOLDERS.has(val.toLowerCase())) {
    return ''
  }
  return val
}

export function isLikelyTotpSecret(raw: string): boolean {
  const cleaned = cleanAccountCell(raw, true)
  if (!cleaned) return false
  if (/^otpauth:\/\//i.test(cleaned)) {
    try {
      normalizeTotpInput(cleaned)
      return true
    } catch {
      return false
    }
  }
  const stripped = cleaned.replace(/[\s\-=]+/g, '')
  if (stripped.length < 16 || stripped.includes('@')) {
    return false
  }
  if (!/^[A-Za-z2-7]+$/.test(stripped)) {
    return false
  }
  try {
    normalizeTotpInput(cleaned)
    return true
  } catch {
    return false
  }
}

function emptyParsedItem(email = ''): ParsedAccountItem {
  return {
    email,
    password: '',
    recoveryEmail: '',
    recoveryPhone: '',
    totpSecret: '',
    oauthClientId: '',
    oauthRefreshToken: '',
    imapAppPassword: '',
    notes: ''
  }
}

function tryParseLabeledBlock(lines: string[]): ParsedAccountItem | null {
  const kvRegex =
    /^\s*(邮箱|谷歌邮箱|账号|账户|email|gmail|mail|密码|登录密码|password|passwd|pwd|pass|辅助邮箱|恢复邮箱|密保邮箱|recovery[_\s]*email|recovery|辅助手机|手机号|phone|2fa(?:密钥)?|totp(?:[_\s]*secret|密钥)?|动态码密钥|两步验证|密钥|secret|refresh[_\s]*token|令牌|client[_\s]*id|应用(?:专用)?密码|app[_\s]*password|备注|说明|note|notes)\s*[:：=]\s*(.*)$/i

  const item = emptyParsedItem()
  let matchedCount = 0

  for (const line of lines) {
    const m = line.match(kvRegex)
    if (!m) continue
    matchedCount++
    const key = m[1].toLowerCase().replace(/[\s_]+/g, '')
    const rawVal = m[2].trim()
    const val = cleanAccountCell(rawVal, true)

    if (['邮箱', '谷歌邮箱', '账号', '账户', 'email', 'gmail', 'mail'].includes(key)) {
      if (EMAIL_REGEX.test(val.toLowerCase())) {
        item.email = val.toLowerCase()
      }
    } else if (['密码', '登录密码', 'password', 'passwd', 'pwd', 'pass'].includes(key)) {
      item.password = val
    } else if (
      ['辅助邮箱', '恢复邮箱', '密保邮箱', 'recoveryemail', 'recovery'].includes(key)
    ) {
      item.recoveryEmail = val.toLowerCase()
    } else if (['辅助手机', '手机号', 'phone'].includes(key)) {
      item.recoveryPhone = val
    } else if (
      ['2fa', '2fa密钥', 'totp', 'totpsecret', 'totp密钥', '动态码密钥', '两步验证', '密钥', 'secret'].includes(
        key
      )
    ) {
      if (val && isLikelyTotpSecret(val)) {
        item.totpSecret = normalizeTotpInput(val).secret
      }
    } else if (['refreshtoken', '令牌'].includes(key)) {
      item.oauthRefreshToken = val
    } else if (['clientid'].includes(key)) {
      item.oauthClientId = val
    } else if (['应用专用密码', '应用密码', 'apppassword'].includes(key)) {
      item.imapAppPassword = val
    } else if (['备注', '说明', 'note', 'notes'].includes(key)) {
      item.notes = val
    }
  }

  if (matchedCount >= 2 && item.email) {
    return item
  }
  return null
}

function splitSingleAccountLine(line: string): { tokens: string[]; isDashDelim: boolean } | null {
  const dashCandidates = ['-----', '----', '---', '--']
  for (const dash of dashCandidates) {
    if (line.includes(dash)) {
      const parts = line.split(dash)
      if (parts.length >= 2) {
        return { tokens: parts, isDashDelim: true }
      }
    }
  }

  const otherCandidates = ['\t', '|', ';', ',']
  for (const sep of otherCandidates) {
    if (line.includes(sep)) {
      const parts = line.split(sep)
      if (parts.length >= 2) {
        return { tokens: parts, isDashDelim: false }
      }
    }
  }

  // 处理冒号分隔（保护 otpauth:// 不被拆碎）
  if (line.includes(':') && !/^otpauth:\/\//i.test(line)) {
    const placeholder = '__OTPAUTH_COLON__'
    const safeLine = line.replace(/otpauth:\/\//gi, `otpauth${placeholder}//`)
    if (safeLine.includes(':')) {
      const parts = safeLine
        .split(':')
        .map((p) => p.replace(new RegExp(placeholder, 'g'), ':'))
      if (parts.length >= 2) {
        return { tokens: parts, isDashDelim: false }
      }
    }
  }

  // 处理空格分隔（例如 "user@gmail.com pass123 JBSWY3DPEHPK3PXP"）
  const wsParts = line.trim().split(/\s+/)
  if (wsParts.length >= 2 && wsParts.some((p) => EMAIL_REGEX.test(p.toLowerCase()))) {
    return { tokens: wsParts, isDashDelim: false }
  }

  return null
}

function parseLineToAccount(line: string): ParsedAccountItem | null {
  const split = splitSingleAccountLine(line)
  if (!split) return null

  const cleanedTokens = split.tokens.map((t) => cleanAccountCell(t, split.isDashDelim))
  const emailIdx = cleanedTokens.findIndex((t) => EMAIL_REGEX.test(t.toLowerCase()))
  if (emailIdx === -1) return null

  const item = emptyParsedItem(cleanedTokens[emailIdx].toLowerCase())

  for (let i = 0; i < cleanedTokens.length; i++) {
    if (i === emailIdx) continue
    const val = cleanedTokens[i]
    if (!val) continue

    if (EMAIL_REGEX.test(val.toLowerCase()) && !item.recoveryEmail) {
      item.recoveryEmail = val.toLowerCase()
      continue
    }

    if (val.startsWith('1//') && !item.oauthRefreshToken) {
      item.oauthRefreshToken = val
      continue
    }

    if (val.endsWith('.apps.googleusercontent.com') && !item.oauthClientId) {
      item.oauthClientId = val
      continue
    }

    // 紧跟邮箱后的第 1 个非空非邮箱字段优先作为登录密码（除非它是明确的 otpauth:// 链接）
    if (
      i === emailIdx + 1 &&
      !item.password &&
      !/^otpauth:\/\//i.test(val)
    ) {
      item.password = val
      continue
    }

    if (!item.totpSecret && isLikelyTotpSecret(val)) {
      item.totpSecret = normalizeTotpInput(val).secret
      continue
    }

    if (!item.password) {
      item.password = val
      continue
    }

    if (/^[a-z]{4}(\s+[a-z]{4}){3}$/i.test(val) && !item.imapAppPassword) {
      item.imapAppPassword = val
      continue
    }

    item.notes = item.notes ? `${item.notes} | ${val}` : val
  }

  // 要求除了邮箱本身之外至少识别出密码/2FA/辅助邮箱/Token 之一，或原始行有明确多列结构，避免误把普通单个邮箱地址当作完整账号导入串
  const hasAnyExtra = Boolean(
    item.password ||
      item.totpSecret ||
      item.recoveryEmail ||
      item.oauthRefreshToken ||
      item.imapAppPassword
  )
  if (!hasAnyExtra) {
    return null
  }

  return item
}

export function parseCopiedAccountText(
  rawText: string,
  existingEmailsSet?: Set<string>
): ClipboardParseResult {
  const trimmed = (rawText ?? '').replace(/^\uFEFF/, '').trim()
  if (!trimmed || trimmed.length > 500_000) {
    return {
      rawText: trimmed,
      recognized: false,
      accounts: [],
      newCount: 0,
      duplicateCount: 0
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  let accounts: ParsedAccountItem[] = []

  // 1. 先尝试逐行分隔符账号解析
  for (const line of lines) {
    const parsed = parseLineToAccount(line)
    if (parsed) {
      accounts.push(parsed)
    }
  }

  // 2. 若逐行未匹配出账号，再尝试键值对块解析（如聊天消息里的 "账号：xxx\n密码：yyy"）
  if (accounts.length === 0) {
    const labeled = tryParseLabeledBlock(lines)
    if (labeled) {
      accounts = [labeled]
    }
  }

  let newCount = 0
  let duplicateCount = 0
  if (existingEmailsSet) {
    accounts = accounts.map((acc) => {
      const exists = existingEmailsSet.has(acc.email.toLowerCase())
      if (exists) duplicateCount++
      else newCount++
      return { ...acc, alreadyExists: exists }
    })
  } else {
    newCount = accounts.length
  }

  return {
    rawText: trimmed,
    recognized: accounts.length > 0,
    accounts,
    newCount,
    duplicateCount
  }
}
