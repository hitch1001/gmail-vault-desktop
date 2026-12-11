import type {
  AccountDetail,
  AccountFilter,
  AccountListItem,
  AccountStats,
  AccountUpsertInput,
  BatchAccountAction,
  ClipboardParseResult,
  GroupItem,
  SecuritySettingsPatch,
  TagItem,
  TotpTokenResult,
  VaultStatus
} from './account'
import type {
  ExportOptions,
  ImportExecuteOptions,
  ImportExecuteResult,
  ImportPreviewOptions,
  ImportPreviewResult
} from './importExport'
import type {
  AutomationProgressEvent,
  FamilyAutomationRequest,
  FamilyAutomationResult,
  HealthCheckBatchResult,
  HealthCheckRequest
} from './automation'

export interface VaultBridgeApi {
  readonly platform?: string
  // 保险库与主密码锁管理
  getVaultStatus(): Promise<VaultStatus>
  unlockVault(masterPassword: string): Promise<VaultStatus>
  lockVault(): Promise<VaultStatus>
  enableMasterPassword(masterPassword: string): Promise<VaultStatus>
  changeMasterPassword(currentPassword: string, newPassword: string): Promise<void>
  disableMasterPassword(currentPassword: string): Promise<VaultStatus>
  updateSecuritySettings(patch: SecuritySettingsPatch): Promise<VaultStatus>
  revealDbInFolder(): Promise<void>
  backupDatabaseFile(): Promise<{ saved: boolean; filePath?: string }>
  restoreDatabaseFile(): Promise<{ restored: boolean; status?: VaultStatus }>

  // 账号台账与批量操作
  listAccounts(filter?: AccountFilter): Promise<AccountListItem[]>
  getAccountStats(): Promise<AccountStats>
  getAccountDetail(id: string): Promise<AccountDetail>
  upsertAccount(input: AccountUpsertInput): Promise<AccountListItem>
  batchAction(action: BatchAccountAction): Promise<{ affected: number }>

  // 2FA 动态码与安全剪贴板
  getBatchTotpCodes(accountIds: string[]): Promise<Record<string, TotpTokenResult>>
  previewTotpSecret(rawSecret: string): Promise<TotpTokenResult>
  copyAccountField(
    accountId: string,
    field: 'email' | 'password' | 'recoveryEmail' | 'totpCode' | 'oauthRefreshToken' | 'imapAppPassword'
  ): Promise<{ copiedValuePreview: string }>

  // 分组与标签
  listGroups(): Promise<GroupItem[]>
  upsertGroup(input: { id?: string; name: string; color?: string }): Promise<GroupItem>
  deleteGroup(id: string): Promise<void>

  listTags(): Promise<TagItem[]>
  upsertTag(input: { id?: string; name: string; color?: string }): Promise<TagItem>
  deleteTag(id: string): Promise<void>

  // 智能导入、剪贴板自动识别与导出
  parseAccountText(rawText: string): Promise<ClipboardParseResult>
  parseClipboardText(): Promise<ClipboardParseResult>
  pickImportFile(): Promise<{ fileName: string; filePath: string; format: 'txt' | 'csv' | 'json' } | null>
  previewImportFromText(rawText: string, options?: ImportPreviewOptions): Promise<ImportPreviewResult>
  previewImportFromFile(filePath: string, options?: ImportPreviewOptions): Promise<ImportPreviewResult>
  executeImportFromText(rawText: string, options: ImportExecuteOptions): Promise<ImportExecuteResult>
  executeImportFromFile(filePath: string, options: ImportExecuteOptions): Promise<ImportExecuteResult>
  exportAccountsToFile(options: ExportOptions): Promise<{ saved: boolean; filePath?: string; count?: number }>

  // 浏览器一键登录、家庭组自动化与账号巡检
  detectLocalBrowser(): Promise<{ found: boolean; executablePath?: string; browserName?: string }>
  startAutomation(request: FamilyAutomationRequest): Promise<FamilyAutomationResult>
  startHealthCheck(request: HealthCheckRequest): Promise<HealthCheckBatchResult>
  cancelAutomation(): Promise<void>
}

export type AutomationEventUnsubscribe = () => void
export type AutomationProgressListener = (event: AutomationProgressEvent) => void
