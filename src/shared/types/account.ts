export type AccountStatus = 'active' | 'unverified' | 'locked' | 'disabled' | 'archived'
export type AuthProtocol = 'none' | 'oauth2' | 'imap'
export type LoginCheckStatus =
  | 'unknown'
  | 'ok'
  | 'wrong_password'
  | 'risk_challenge'
  | 'disabled'
  | 'error'
export type AntigravityCheckStatus = 'unknown' | 'eligible' | 'ineligible' | 'error'
export type FamilyCheckStatus = 'unknown' | 'none' | 'manager' | 'member'

export type CredentialFilter =
  | 'all'
  | 'has_totp'
  | 'missing_totp'
  | 'has_oauth2'
  | 'has_imap'
  | 'agy_eligible'
  | 'agy_ineligible'
  | 'in_family'
  | 'no_family'
  | 'unchecked'

export interface GroupItem {
  id: string
  name: string
  color: string
  sortOrder: number
  accountCount: number
  createdAt: string
}

export interface TagItem {
  id: string
  name: string
  color: string
  accountCount?: number
}

export interface AccountListItem {
  id: string
  email: string
  recoveryEmail: string
  recoveryPhone: string
  groupId: string | null
  groupName: string | null
  groupColor: string | null
  tags: TagItem[]
  status: AccountStatus
  authType: AuthProtocol
  oauthClientId: string
  hasPassword: boolean
  hasTotp: boolean
  hasBackupCodes: boolean
  hasOauthRefreshToken: boolean
  hasImapAppPassword: boolean
  notes: string
  loginStatus: LoginCheckStatus
  antigravityStatus: AntigravityCheckStatus
  antigravityDetail: string
  familyStatus: FamilyCheckStatus
  familyMemberCount: number
  familyInvitedCount: number
  familyDetail: string
  lastCheckedAt: string | null
  lastError: string | null
  createdAt: string
  updatedAt: string
}

export interface AccountDetail extends AccountListItem {
  password: string
  totpSecret: string
  backupCodes: string
  oauthClientSecret: string
  oauthRefreshToken: string
  imapAppPassword: string
}

export interface AccountUpsertInput {
  id?: string
  email: string
  password?: string
  recoveryEmail?: string
  recoveryPhone?: string
  totpSecret?: string
  backupCodes?: string
  authType?: AuthProtocol
  oauthClientId?: string
  oauthClientSecret?: string
  oauthRefreshToken?: string
  imapAppPassword?: string
  groupId?: string | null
  tagIds?: string[]
  status?: AccountStatus
  notes?: string
}

export interface AccountFilter {
  keyword?: string
  groupId?: string | 'all' | 'ungrouped'
  tagIds?: string[]
  status?: AccountStatus | 'all'
  credentialFilter?: CredentialFilter
}

export type BatchAccountAction =
  | { type: 'moveGroup'; accountIds: string[]; groupId: string | null }
  | { type: 'addTags'; accountIds: string[]; tagIds: string[] }
  | { type: 'removeTags'; accountIds: string[]; tagIds: string[] }
  | { type: 'updateStatus'; accountIds: string[]; status: AccountStatus }
  | { type: 'delete'; accountIds: string[] }

export interface AccountStats {
  total: number
  byStatus: Record<AccountStatus, number>
  withTotp: number
  withOauth: number
  withImap: number
  ungrouped: number
  checkedCount: number
  agyEligible: number
  inFamily: number
}

export interface AccountHealthPatch {
  loginStatus: LoginCheckStatus
  antigravityStatus: AntigravityCheckStatus
  antigravityDetail: string
  familyStatus: FamilyCheckStatus
  familyMemberCount: number
  familyInvitedCount: number
  familyDetail: string
  lastError?: string | null
}

export interface TotpTokenResult {
  code: string
  period: number
  remainingSeconds: number
}

export interface VaultStatus {
  masterPasswordEnabled: boolean
  unlocked: boolean
  autoLockMinutes: number
  clearClipboardSeconds: number
  dbFilePath: string
}

export interface SecuritySettingsPatch {
  autoLockMinutes?: number
  clearClipboardSeconds?: number
}

export interface ParsedAccountItem {
  email: string
  password: string
  recoveryEmail: string
  recoveryPhone: string
  totpSecret: string
  oauthClientId: string
  oauthRefreshToken: string
  imapAppPassword: string
  notes: string
  alreadyExists?: boolean
}

export interface ClipboardParseResult {
  rawText: string
  recognized: boolean
  accounts: ParsedAccountItem[]
  newCount: number
  duplicateCount: number
}

