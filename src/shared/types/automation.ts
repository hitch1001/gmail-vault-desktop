export type AutomationMode = 'login_only' | 'family_invite'

export type AutomationStepStage =
  | 'launch_browser'
  | 'google_login'
  | 'close_payments'
  | 'family_invite'
  | 'done'

export type AutomationLogLevel = 'info' | 'success' | 'warning' | 'error'

export interface AutomationProgressEvent {
  runId: string
  accountId: string
  accountEmail: string
  stage: AutomationStepStage
  level: AutomationLogLevel
  message: string
  timestamp: string
}

export interface FamilyAutomationRequest {
  accountIds: string[]
  mode: AutomationMode
  closePaymentsProfile: boolean
  inviteeEmailsRaw: string
  proxyServer?: string
  customBrowserPath?: string
  autoCloseBrowser?: boolean
}

export interface AccountAutomationOutcome {
  accountId: string
  email: string
  success: boolean
  paymentsClosed?: boolean
  invitedEmails?: string[]
  errorMessage?: string
}

export interface FamilyAutomationResult {
  runId: string
  cancelled: boolean
  outcomes: AccountAutomationOutcome[]
}
