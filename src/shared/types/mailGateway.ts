import type { AuthProtocol } from './account'

/**
 * 二期收信与连通性状态检测网关标准契约（MVP 首期预留接口，暂不发起网络请求）
 */
export interface MailConnectivityResult {
  ok: boolean
  protocol: AuthProtocol
  checkedAt: string
  latencyMs?: number
  errorCode?: 'AUTH_FAILED' | 'TOKEN_REVOKED' | 'ACCOUNT_LOCKED' | 'NETWORK_ERROR'
  errorMessage?: string
}

export interface MailSummaryItem {
  messageId: string
  from: string
  subject: string
  snippet: string
  receivedAt: string
  extractedOtpCode?: string | null
}

export interface MailCredentialPayload {
  email: string
  authType: AuthProtocol
  oauthClientId?: string
  oauthClientSecret?: string
  oauthRefreshToken?: string
  imapAppPassword?: string
}

export interface IMailGateway {
  checkConnectivity(credential: MailCredentialPayload): Promise<MailConnectivityResult>
  fetchRecentMessages(credential: MailCredentialPayload, limit?: number): Promise<MailSummaryItem[]>
  extractVerificationCode(subject: string, bodyText: string): string | null
}
