import type { AccountStatus } from './account'

export type ImportFormat = 'txt' | 'csv' | 'json'

export type ImportFieldKey =
  | 'ignore'
  | 'email'
  | 'password'
  | 'recoveryEmail'
  | 'recoveryPhone'
  | 'totpSecret'
  | 'backupCodes'
  | 'oauthClientId'
  | 'oauthClientSecret'
  | 'oauthRefreshToken'
  | 'imapAppPassword'
  | 'groupName'
  | 'tagNames'
  | 'status'
  | 'notes'

export type ConflictStrategy = 'skip' | 'merge' | 'overwrite'

export interface ImportPreviewOptions {
  format?: ImportFormat
  delimiter?: string
  hasHeader?: boolean
  columnMapping?: ImportFieldKey[]
}

export interface ImportRowValidation {
  rowIndex: number
  values: string[]
  email: string
  validEmail: boolean
  validTotp: boolean
  isDuplicateInDb: boolean
  warnings: string[]
}

export interface ImportPreviewResult {
  format: ImportFormat
  detectedDelimiter: string
  hasHeader: boolean
  headers: string[]
  inferredMapping: ImportFieldKey[]
  totalRows: number
  validRowCount: number
  duplicateInDbCount: number
  warningCount: number
  sampleRows: ImportRowValidation[]
}

export interface ImportExecuteOptions {
  format?: ImportFormat
  delimiter?: string
  hasHeader?: boolean
  columnMapping?: ImportFieldKey[]
  conflictStrategy: ConflictStrategy
  defaultGroupId?: string | null
  defaultTagIds?: string[]
  defaultStatus?: AccountStatus
}

export interface ImportExecuteResult {
  totalProcessed: number
  inserted: number
  updated: number
  skipped: number
  failed: number
  errors: Array<{ row: number; email: string; reason: string }>
}

export type ExportFormat = 'csv' | 'txt' | 'json'

export type ExportFieldKey =
  | 'email'
  | 'password'
  | 'recoveryEmail'
  | 'recoveryPhone'
  | 'totpSecret'
  | 'backupCodes'
  | 'authType'
  | 'oauthClientId'
  | 'oauthClientSecret'
  | 'oauthRefreshToken'
  | 'imapAppPassword'
  | 'groupName'
  | 'tagNames'
  | 'status'
  | 'notes'

export interface ExportOptions {
  format: ExportFormat
  accountIds?: string[]
  includeSecrets: boolean
  txtDelimiter?: string
  fields?: ExportFieldKey[]
}
