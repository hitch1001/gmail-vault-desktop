import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import type { VaultDatabase } from '@main/db/database'
import type { AccountRepository } from '@main/db/accountRepository'
import { normalizeTotpInput } from '@main/services/totpService'
import { cleanAccountCell, isLikelyTotpSecret } from '@main/services/accountParser'
import type { AccountDetail, AccountStatus, AccountUpsertInput } from '@shared/types/account'
import type {
  ExportFieldKey,
  ExportOptions,
  ImportExecuteOptions,
  ImportExecuteResult,
  ImportFieldKey,
  ImportFormat,
  ImportPreviewOptions,
  ImportPreviewResult,
  ImportRowValidation
} from '@shared/types/importExport'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const HEADER_SYNONYMS: Array<{ field: ImportFieldKey; patterns: RegExp[] }> = [
  { field: 'email', patterns: [/^(email|e-mail|gmail|mail|邮箱|谷歌邮箱|账号|账户)$/i] },
  {
    field: 'imapAppPassword',
    patterns: [/^(imap_?app_?password|app_?password|应用专用密码|应用密码|imap密码)$/i]
  },
  { field: 'password', patterns: [/^(password|passwd|pwd|pass|密码|登录密码)$/i] },
  {
    field: 'recoveryEmail',
    patterns: [/^(recovery_?email|aux_?email|backup_?email|辅助邮箱|恢复邮箱|密保邮箱)$/i]
  },
  { field: 'recoveryPhone', patterns: [/^(recovery_?phone|phone|mobile|辅助手机|手机号|电话)$/i] },
  {
    field: 'totpSecret',
    patterns: [/^(totp|totp_?secret|2fa|2fa_?secret|secret|otp|两步验证|2fa密钥|动态码密钥|密钥)$/i]
  },
  { field: 'backupCodes', patterns: [/^(backup_?codes|备用码|备用验证码|恢复码)$/i] },
  { field: 'oauthClientId', patterns: [/^(oauth_?client_?id|client_?id)$/i] },
  { field: 'oauthClientSecret', patterns: [/^(oauth_?client_?secret|client_?secret)$/i] },
  {
    field: 'oauthRefreshToken',
    patterns: [/^(oauth_?refresh_?token|refresh_?token|rt|令牌|刷新令牌)$/i]
  },
  { field: 'groupName', patterns: [/^(group|group_?name|category|folder|分组|所属分组|分类)$/i] },
  { field: 'tagNames', patterns: [/^(tags|tag|tag_?names|labels|标签)$/i] },
  { field: 'status', patterns: [/^(status|state|状态|账号状态)$/i] },
  { field: 'notes', patterns: [/^(notes|note|remark|remarks|memo|comment|备注|说明|状态备注)$/i] }
]

const EXPORT_FIELD_HEADERS: Record<ExportFieldKey, string> = {
  email: '邮箱',
  password: '密码',
  recoveryEmail: '辅助邮箱',
  recoveryPhone: '辅助手机号',
  totpSecret: '2FA密钥',
  backupCodes: '备用验证码',
  authType: '连接方式',
  oauthClientId: 'OAuth_ClientId',
  oauthClientSecret: 'OAuth_ClientSecret',
  oauthRefreshToken: 'OAuth_RefreshToken',
  imapAppPassword: 'IMAP应用密码',
  groupName: '分组',
  tagNames: '标签',
  status: '状态',
  notes: '备注'
}

const SECRET_EXPORT_FIELDS = new Set<ExportFieldKey>([
  'password',
  'totpSecret',
  'backupCodes',
  'oauthClientSecret',
  'oauthRefreshToken',
  'imapAppPassword'
])

export function decodeTextBuffer(buf: Buffer): string {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    text = new TextDecoder('gb18030').decode(buf)
  }
  return text.replace(/^\uFEFF/, '')
}

function parseCsvMatrix(rawText: string, delimiter = ','): string[][] {
  const clean = rawText.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let currentRow: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    const next = clean[i + 1]

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        field += ch
      }
      continue
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true
      continue
    }

    if (clean.startsWith(delimiter, i)) {
      currentRow.push(field.trim())
      field = ''
      i += delimiter.length - 1
      continue
    }

    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && next === '\n') {
        i++
      }
      currentRow.push(field.trim())
      field = ''
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow)
      }
      currentRow = []
      continue
    }

    field += ch
  }

  currentRow.push(field.trim())
  if (currentRow.some((cell) => cell.length > 0)) {
    rows.push(currentRow)
  }

  return rows
}

function detectDelimiter(rawText: string, format: ImportFormat): string {
  const sampleLines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 10)

  if (sampleLines.length === 0) {
    return format === 'csv' ? ',' : '----'
  }

  if (format === 'txt') {
    const candidates = ['-----', '----', '---', '--', '\t', '|', ',', ';', ':']
    for (const cand of candidates) {
      const counts = sampleLines.map((line) => line.split(cand).length)
      const withMultipleCols = counts.filter((c) => c >= 2).length
      if (withMultipleCols >= Math.ceil(sampleLines.length * 0.6)) {
        return cand
      }
    }
    return '----'
  }

  const csvCandidates = [',', '\t', ';', '|']
  let best = ','
  let bestScore = 0
  for (const cand of csvCandidates) {
    const avgCols =
      sampleLines.reduce((acc, line) => acc + line.split(cand).length, 0) / sampleLines.length
    if (avgCols > bestScore) {
      bestScore = avgCols
      best = cand
    }
  }
  return best
}

function matchHeaderField(headerCell: string): ImportFieldKey | null {
  const clean = headerCell.trim()
  if (!clean) return null
  for (const item of HEADER_SYNONYMS) {
    if (item.patterns.some((re) => re.test(clean))) {
      return item.field
    }
  }
  return null
}

function isValidTotpCandidate(val: string): boolean {
  return isLikelyTotpSecret(val)
}

function inferColumnsFromDataRows(dataRows: string[][], colCount: number): ImportFieldKey[] {
  const mapping: ImportFieldKey[] = new Array(colCount).fill('ignore')
  let emailAssigned = false
  let passwordAssigned = false
  let recoveryAssigned = false
  let totpAssigned = false

  for (let col = 0; col < colCount; col++) {
    const values = dataRows
      .slice(0, 15)
      .map((r) => cleanAccountCell(r[col] ?? '', true))
      .filter(Boolean)

    if (values.length === 0) continue

    const emailRatio = values.filter((v) => EMAIL_REGEX.test(v)).length / values.length
    if (emailRatio >= 0.6) {
      if (!emailAssigned) {
        mapping[col] = 'email'
        emailAssigned = true
      } else if (!recoveryAssigned) {
        mapping[col] = 'recoveryEmail'
        recoveryAssigned = true
      }
      continue
    }

    if (values.some((v) => v.startsWith('1//'))) {
      mapping[col] = 'oauthRefreshToken'
      continue
    }

    if (values.some((v) => v.endsWith('.apps.googleusercontent.com'))) {
      mapping[col] = 'oauthClientId'
      continue
    }

    // 第 2 列（紧跟邮箱后）优先识别为登录密码（除非它是明确的 otpauth:// 链接）
    if (col === 1 && emailAssigned && !passwordAssigned && !values.some((v) => /^otpauth:\/\//i.test(v))) {
      mapping[col] = 'password'
      passwordAssigned = true
      continue
    }

    const totpRatio = values.filter((v) => isValidTotpCandidate(v)).length / values.length
    if (!totpAssigned && totpRatio >= 0.6) {
      mapping[col] = 'totpSecret'
      totpAssigned = true
      continue
    }

    if (!passwordAssigned) {
      mapping[col] = 'password'
      passwordAssigned = true
      continue
    }

    mapping[col] = 'notes'
  }

  // 若符合典型的 4 列结构 (邮箱 --- 密码 --- null --- 2FA密钥)，自动将第 3 列归为辅助邮箱
  if (
    colCount >= 4 &&
    mapping[0] === 'email' &&
    mapping[1] === 'password' &&
    mapping[2] === 'ignore' &&
    mapping[3] === 'totpSecret' &&
    !recoveryAssigned
  ) {
    mapping[2] = 'recoveryEmail'
  }

  return mapping
}

function parseStatusValue(raw: string | undefined, fallback: AccountStatus = 'active'): AccountStatus {
  const v = (raw ?? '').trim().toLowerCase()
  if (v === 'active' || v === '正常') return 'active'
  if (v === 'unverified' || v === '未检测') return 'unverified'
  if (v === 'locked' || v === '风控' || v === '锁定' || v === '异常') return 'locked'
  if (v === 'disabled' || v === '停用' || v === '封禁') return 'disabled'
  if (v === 'archived' || v === '归档') return 'archived'
  return fallback
}

function escapeCsvCell(val: string): string {
  if (/[",\r\n]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`
  }
  return val
}

export class ImportExportService {
  constructor(
    private readonly db: VaultDatabase,
    private readonly repo: AccountRepository
  ) {}

  previewFile(filePath: string, options: ImportPreviewOptions = {}): ImportPreviewResult {
    const ext = extname(filePath).toLowerCase()
    const inferredFormat: ImportFormat =
      options.format ?? (ext === '.json' ? 'json' : ext === '.csv' ? 'csv' : 'txt')
    const content = decodeTextBuffer(readFileSync(filePath))
    return this.previewText(content, { ...options, format: inferredFormat })
  }

  executeFile(filePath: string, options: ImportExecuteOptions): ImportExecuteResult {
    const ext = extname(filePath).toLowerCase()
    const inferredFormat: ImportFormat =
      options.format ?? (ext === '.json' ? 'json' : ext === '.csv' ? 'csv' : 'txt')
    const content = decodeTextBuffer(readFileSync(filePath))
    return this.executeText(content, { ...options, format: inferredFormat })
  }

  previewText(rawText: string, options: ImportPreviewOptions = {}): ImportPreviewResult {
    const format = this.resolveFormat(rawText, options.format)

    if (format === 'json') {
      return this.previewJson(rawText)
    }

    const delimiter = options.delimiter || detectDelimiter(rawText, format)
    const isDashDelim = /^-{2,}$/.test(delimiter)
    const rawMatrix =
      format === 'txt' && delimiter.length > 1
        ? rawText
            .replace(/^\uFEFF/, '')
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => line.split(delimiter).map((c) => cleanAccountCell(c, isDashDelim)))
        : parseCsvMatrix(rawText, delimiter).map((row) =>
            row.map((c) => cleanAccountCell(c, false))
          )
    const matrix = rawMatrix

    if (matrix.length === 0) {
      return {
        format,
        detectedDelimiter: delimiter,
        hasHeader: false,
        headers: [],
        inferredMapping: [],
        totalRows: 0,
        validRowCount: 0,
        duplicateInDbCount: 0,
        warningCount: 0,
        sampleRows: []
      }
    }

    const maxCols = Math.max(...matrix.map((r) => r.length))
    const firstRow = matrix[0]
    const firstRowHasEmail = firstRow.some((cell) => EMAIL_REGEX.test(cell))
    const matchedHeaderFields = firstRow.map((cell) => matchHeaderField(cell))
    const detectedHasHeader =
      options.hasHeader !== undefined
        ? options.hasHeader
        : !firstRowHasEmail && matchedHeaderFields.some((m) => m !== null)

    const dataRows = detectedHasHeader ? matrix.slice(1) : matrix
    const headers = detectedHasHeader
      ? Array.from({ length: maxCols }, (_, i) => firstRow[i] || `列 ${i + 1}`)
      : Array.from({ length: maxCols }, (_, i) => `列 ${i + 1}`)

    let inferredMapping: ImportFieldKey[]
    if (options.columnMapping && options.columnMapping.length > 0) {
      inferredMapping = Array.from(
        { length: maxCols },
        (_, i) => options.columnMapping![i] ?? 'ignore'
      )
    } else if (detectedHasHeader) {
      inferredMapping = Array.from({ length: maxCols }, (_, i) => matchedHeaderFields[i] ?? 'ignore')
    } else {
      inferredMapping = inferColumnsFromDataRows(dataRows, maxCols)
    }

    return this.buildValidationSummary(
      format,
      delimiter,
      detectedHasHeader,
      headers,
      inferredMapping,
      dataRows
    )
  }

  executeText(rawText: string, options: ImportExecuteOptions): ImportExecuteResult {
    const format = this.resolveFormat(rawText, options.format)
    const existingEmails = new Map(
      this.repo.listAccounts().map((acc) => [acc.email.toLowerCase(), acc.id])
    )

    if (format === 'json') {
      const items = this.parseJsonRecords(rawText)
      return this.applyNormalizedRecords(items, existingEmails, options)
    }

    const preview = this.previewText(rawText, {
      format,
      delimiter: options.delimiter,
      hasHeader: options.hasHeader,
      columnMapping: options.columnMapping
    })

    const delimiter = preview.detectedDelimiter
    const isDashDelim = /^-{2,}$/.test(delimiter)
    const allRows =
      format === 'txt' && delimiter.length > 1
        ? rawText
            .replace(/^\uFEFF/, '')
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => line.split(delimiter).map((c) => cleanAccountCell(c, isDashDelim)))
        : parseCsvMatrix(rawText, delimiter).map((row) =>
            row.map((c) => cleanAccountCell(c, false))
          )

    const dataRows = preview.hasHeader ? allRows.slice(1) : allRows
    const mapping = options.columnMapping ?? preview.inferredMapping

    const records = dataRows.map((cells, idx) => {
      const obj: Record<string, string> = { __row: String(idx + (preview.hasHeader ? 2 : 1)) }
      mapping.forEach((fieldKey, colIdx) => {
        if (fieldKey !== 'ignore' && cells[colIdx] !== undefined) {
          obj[fieldKey] = cells[colIdx].trim()
        }
      })
      return obj
    })

    return this.applyNormalizedRecords(records, existingEmails, options)
  }

  exportToString(options: ExportOptions): { content: string; count: number; extension: string } {
    const allList = this.repo.listAccounts()
    const targetIds = options.accountIds
      ? new Set(options.accountIds)
      : new Set(allList.map((a) => a.id))

    const details: AccountDetail[] = allList
      .filter((a) => targetIds.has(a.id))
      .map((a) =>
        options.includeSecrets
          ? this.repo.getAccountDetail(a.id)
          : {
              ...a,
              password: '',
              totpSecret: '',
              backupCodes: '',
              oauthClientSecret: '',
              oauthRefreshToken: '',
              imapAppPassword: ''
            }
      )

    if (options.format === 'json') {
      const payload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        includeSecrets: options.includeSecrets,
        count: details.length,
        accounts: details.map((d) => ({
          email: d.email,
          ...(options.includeSecrets
            ? {
                password: d.password,
                totpSecret: d.totpSecret,
                backupCodes: d.backupCodes,
                oauthClientSecret: d.oauthClientSecret,
                oauthRefreshToken: d.oauthRefreshToken,
                imapAppPassword: d.imapAppPassword
              }
            : {}),
          recoveryEmail: d.recoveryEmail,
          recoveryPhone: d.recoveryPhone,
          authType: d.authType,
          oauthClientId: d.oauthClientId,
          groupName: d.groupName ?? '',
          tagNames: d.tags.map((t) => t.name).join(';'),
          status: d.status,
          notes: d.notes
        }))
      }
      return {
        content: JSON.stringify(payload, null, 2),
        count: details.length,
        extension: 'json'
      }
    }

    const defaultFields: ExportFieldKey[] = options.includeSecrets
      ? [
          'email',
          'password',
          'recoveryEmail',
          'totpSecret',
          'groupName',
          'tagNames',
          'status',
          'oauthRefreshToken',
          'imapAppPassword',
          'notes'
        ]
      : ['email', 'recoveryEmail', 'groupName', 'tagNames', 'status', 'authType', 'notes']

    const activeFields = (options.fields ?? defaultFields).filter(
      (f) => options.includeSecrets || !SECRET_EXPORT_FIELDS.has(f)
    )

    const readField = (d: AccountDetail, key: ExportFieldKey): string => {
      switch (key) {
        case 'email':
          return d.email
        case 'password':
          return d.password
        case 'recoveryEmail':
          return d.recoveryEmail
        case 'recoveryPhone':
          return d.recoveryPhone
        case 'totpSecret':
          return d.totpSecret
        case 'backupCodes':
          return d.backupCodes
        case 'authType':
          return d.authType
        case 'oauthClientId':
          return d.oauthClientId
        case 'oauthClientSecret':
          return d.oauthClientSecret
        case 'oauthRefreshToken':
          return d.oauthRefreshToken
        case 'imapAppPassword':
          return d.imapAppPassword
        case 'groupName':
          return d.groupName ?? ''
        case 'tagNames':
          return d.tags.map((t) => t.name).join(';')
        case 'status':
          return d.status
        case 'notes':
          return d.notes
      }
    }

    if (options.format === 'txt') {
      const delim = options.txtDelimiter || '----'
      const lines = details.map((d) =>
        activeFields.map((f) => readField(d, f).replace(/\r?\n/g, ' ')).join(delim)
      )
      return {
        content: lines.join('\n'),
        count: details.length,
        extension: 'txt'
      }
    }

    // CSV (带 UTF-8 BOM，兼容中文 Excel / Numbers 直接双击打开)
    const headerRow = activeFields.map((f) => escapeCsvCell(EXPORT_FIELD_HEADERS[f])).join(',')
    const dataLines = details.map((d) =>
      activeFields.map((f) => escapeCsvCell(readField(d, f))).join(',')
    )
    return {
      content: '\uFEFF' + [headerRow, ...dataLines].join('\r\n'),
      count: details.length,
      extension: 'csv'
    }
  }

  private resolveFormat(rawText: string, explicit?: ImportFormat): ImportFormat {
    if (explicit) return explicit
    const trimmed = rawText.replace(/^\uFEFF/, '').trim()
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      return 'json'
    }
    if (/--+/.test(trimmed)) {
      return 'txt'
    }
    return 'csv'
  }

  private parseJsonRecords(rawText: string): Array<Record<string, string>> {
    const parsed = JSON.parse(rawText.replace(/^\uFEFF/, ''))
    const arr: Array<Record<string, unknown>> = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.accounts)
        ? parsed.accounts
        : []

    return arr.map((item, idx) => {
      const normalized: Record<string, string> = { __row: String(idx + 1) }
      for (const [k, v] of Object.entries(item)) {
        if (v === null || v === undefined) continue
        if (Array.isArray(v)) {
          normalized[k] = v.join(';')
        } else {
          normalized[k] = String(v)
        }
      }
      return normalized
    })
  }

  private previewJson(rawText: string): ImportPreviewResult {
    const records = this.parseJsonRecords(rawText)
    const fields: ImportFieldKey[] = [
      'email',
      'password',
      'recoveryEmail',
      'totpSecret',
      'groupName',
      'tagNames',
      'notes'
    ]
    const dataRows = records.map((rec) => fields.map((f) => rec[f] ?? ''))
    return this.buildValidationSummary('json', 'JSON', true, fields, fields, dataRows)
  }

  private buildValidationSummary(
    format: ImportFormat,
    delimiter: string,
    hasHeader: boolean,
    headers: string[],
    mapping: ImportFieldKey[],
    dataRows: string[][]
  ): ImportPreviewResult {
    const existingSet = new Set(this.repo.listAccounts().map((a) => a.email.toLowerCase()))
    const emailColIdx = mapping.indexOf('email')
    const totpColIdx = mapping.indexOf('totpSecret')

    let validRowCount = 0
    let duplicateInDbCount = 0
    let warningCount = 0
    const sampleRows: ImportRowValidation[] = []

    dataRows.forEach((cells, idx) => {
      const rawEmail = emailColIdx >= 0 ? (cells[emailColIdx] ?? '').trim().toLowerCase() : ''
      const validEmail = EMAIL_REGEX.test(rawEmail)
      const isDuplicateInDb = validEmail && existingSet.has(rawEmail)

      const rawTotp = totpColIdx >= 0 ? (cells[totpColIdx] ?? '').trim() : ''
      let validTotp = true
      if (rawTotp) {
        try {
          normalizeTotpInput(rawTotp)
        } catch {
          validTotp = false
        }
      }

      const warnings: string[] = []
      if (!validEmail) warnings.push('邮箱格式无效或未映射邮箱列')
      if (!validTotp) warnings.push('2FA 密钥不是有效的 Base32 格式')
      if (isDuplicateInDb) duplicateInDbCount++
      if (warnings.length > 0) warningCount++
      if (validEmail && validTotp) validRowCount++

      if (sampleRows.length < 20) {
        sampleRows.push({
          rowIndex: idx + (hasHeader ? 2 : 1),
          values: cells,
          email: rawEmail,
          validEmail,
          validTotp,
          isDuplicateInDb,
          warnings
        })
      }
    })

    return {
      format,
      detectedDelimiter: delimiter,
      hasHeader,
      headers,
      inferredMapping: mapping,
      totalRows: dataRows.length,
      validRowCount,
      duplicateInDbCount,
      warningCount,
      sampleRows
    }
  }

  private applyNormalizedRecords(
    records: Array<Record<string, string>>,
    existingEmails: Map<string, string>,
    options: ImportExecuteOptions
  ): ImportExecuteResult {
    let inserted = 0
    let updated = 0
    let skipped = 0
    let failed = 0
    const errors: Array<{ row: number; email: string; reason: string }> = []

    this.db.transaction(() => {
      for (const rec of records) {
        const rowNum = Number(rec.__row || 0)
        const rawEmail = (rec.email ?? '').trim().toLowerCase()
        if (!EMAIL_REGEX.test(rawEmail)) {
          failed++
          errors.push({ row: rowNum, email: rawEmail || '(空)', reason: '邮箱地址格式无效' })
          continue
        }

        try {
          // 处理分组与标签
          let resolvedGroupId: string | null | undefined = options.defaultGroupId
          if (rec.groupName?.trim()) {
            resolvedGroupId = this.repo.upsertGroup({ name: rec.groupName.trim() }).id
          }

          let resolvedTagIds: string[] | undefined = options.defaultTagIds
            ? [...options.defaultTagIds]
            : undefined
          if (rec.tagNames?.trim()) {
            const names = rec.tagNames
              .split(/[;,，、|]+/)
              .map((s) => s.trim())
              .filter(Boolean)
            const tagIds = names.map((name) => this.repo.upsertTag({ name }).id)
            resolvedTagIds = Array.from(new Set([...(resolvedTagIds ?? []), ...tagIds]))
          }

          const existingId = existingEmails.get(rawEmail)

          if (!existingId) {
            const created = this.repo.upsertAccount({
              email: rawEmail,
              password: rec.password,
              recoveryEmail: rec.recoveryEmail,
              recoveryPhone: rec.recoveryPhone,
              totpSecret: rec.totpSecret,
              backupCodes: rec.backupCodes,
              oauthClientId: rec.oauthClientId,
              oauthClientSecret: rec.oauthClientSecret,
              oauthRefreshToken: rec.oauthRefreshToken,
              imapAppPassword: rec.imapAppPassword,
              groupId: resolvedGroupId ?? null,
              tagIds: resolvedTagIds,
              status: parseStatusValue(rec.status, options.defaultStatus ?? 'active'),
              notes: rec.notes
            })
            existingEmails.set(rawEmail, created.id)
            inserted++
            continue
          }

          if (options.conflictStrategy === 'skip') {
            skipped++
            continue
          }

          if (options.conflictStrategy === 'merge') {
            const current = this.repo.getAccountDetail(existingId)
            const patch: AccountUpsertInput = {
              id: existingId,
              email: rawEmail,
              password: current.password || rec.password || undefined,
              recoveryEmail: current.recoveryEmail || rec.recoveryEmail || undefined,
              recoveryPhone: current.recoveryPhone || rec.recoveryPhone || undefined,
              totpSecret: current.totpSecret || rec.totpSecret || undefined,
              backupCodes: current.backupCodes || rec.backupCodes || undefined,
              oauthClientId: current.oauthClientId || rec.oauthClientId || undefined,
              oauthClientSecret: current.oauthClientSecret || rec.oauthClientSecret || undefined,
              oauthRefreshToken: current.oauthRefreshToken || rec.oauthRefreshToken || undefined,
              imapAppPassword: current.imapAppPassword || rec.imapAppPassword || undefined,
              groupId: current.groupId ?? resolvedGroupId ?? null,
              tagIds:
                resolvedTagIds && resolvedTagIds.length > 0
                  ? Array.from(new Set([...current.tags.map((t) => t.id), ...resolvedTagIds]))
                  : undefined,
              notes: current.notes || rec.notes || undefined
            }
            this.repo.upsertAccount(patch)
            updated++
            continue
          }

          // overwrite: 凡导入行提供了非空值的字段均覆盖更新
          const overwritePatch: AccountUpsertInput = {
            id: existingId,
            email: rawEmail,
            ...(rec.password ? { password: rec.password } : {}),
            ...(rec.recoveryEmail ? { recoveryEmail: rec.recoveryEmail } : {}),
            ...(rec.recoveryPhone ? { recoveryPhone: rec.recoveryPhone } : {}),
            ...(rec.totpSecret ? { totpSecret: rec.totpSecret } : {}),
            ...(rec.backupCodes ? { backupCodes: rec.backupCodes } : {}),
            ...(rec.oauthClientId ? { oauthClientId: rec.oauthClientId } : {}),
            ...(rec.oauthClientSecret ? { oauthClientSecret: rec.oauthClientSecret } : {}),
            ...(rec.oauthRefreshToken ? { oauthRefreshToken: rec.oauthRefreshToken } : {}),
            ...(rec.imapAppPassword ? { imapAppPassword: rec.imapAppPassword } : {}),
            ...(resolvedGroupId !== undefined ? { groupId: resolvedGroupId } : {}),
            ...(resolvedTagIds !== undefined ? { tagIds: resolvedTagIds } : {}),
            ...(rec.status ? { status: parseStatusValue(rec.status) } : {}),
            ...(rec.notes ? { notes: rec.notes } : {})
          }
          this.repo.upsertAccount(overwritePatch)
          updated++
        } catch (err) {
          failed++
          errors.push({
            row: rowNum,
            email: rawEmail,
            reason: err instanceof Error ? err.message : '导入异常'
          })
        }
      }
    })

    return {
      totalProcessed: records.length,
      inserted,
      updated,
      skipped,
      failed,
      errors
    }
  }
}
