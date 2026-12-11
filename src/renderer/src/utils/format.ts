import type { AccountStatus, AuthProtocol } from '@shared/types/account'
import type { ImportFieldKey } from '@shared/types/importExport'

export function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '')
  }
  return String(err)
}

export const STATUS_META: Record<
  AccountStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  active: {
    label: '正常',
    badgeClass: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    dotClass: 'bg-emerald-500'
  },
  unverified: {
    label: '未检测',
    badgeClass: 'bg-slate-100 text-slate-600 ring-slate-500/20',
    dotClass: 'bg-slate-400'
  },
  locked: {
    label: '风控验证',
    badgeClass: 'bg-amber-50 text-amber-700 ring-amber-600/20',
    dotClass: 'bg-amber-500'
  },
  disabled: {
    label: '已停用',
    badgeClass: 'bg-rose-50 text-rose-700 ring-rose-600/20',
    dotClass: 'bg-rose-500'
  },
  archived: {
    label: '已归档',
    badgeClass: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
    dotClass: 'bg-indigo-400'
  }
}

export const AUTH_PROTOCOL_LABELS: Record<AuthProtocol, string> = {
  none: '仅本地台账',
  oauth2: 'Google OAuth2',
  imap: 'IMAP 应用密码'
}

export const IMPORT_FIELD_OPTIONS: Array<{ value: ImportFieldKey; label: string }> = [
  { value: 'ignore', label: '忽略此列' },
  { value: 'email', label: 'Gmail 邮箱 (必填)' },
  { value: 'password', label: '登录密码' },
  { value: 'recoveryEmail', label: '辅助邮箱' },
  { value: 'recoveryPhone', label: '辅助手机号' },
  { value: 'totpSecret', label: '2FA 密钥 (TOTP)' },
  { value: 'backupCodes', label: '8位备用验证码' },
  { value: 'oauthRefreshToken', label: 'OAuth2 Refresh Token' },
  { value: 'oauthClientId', label: 'OAuth2 Client ID' },
  { value: 'oauthClientSecret', label: 'OAuth2 Client Secret' },
  { value: 'imapAppPassword', label: 'IMAP 应用专用密码' },
  { value: 'groupName', label: '所属分组名称' },
  { value: 'tagNames', label: '标签 (分号/逗号分隔)' },
  { value: 'status', label: '账号状态' },
  { value: 'notes', label: '状态备注' }
]

export function generateRandomPassword(length = 16): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*'
  const bytes = new Uint32Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

export const PRESET_COLORS = [
  '#3b82f6',
  '#10b981',
  '#8b5cf6',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#06b6d4',
  '#64748b'
]
