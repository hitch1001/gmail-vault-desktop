import { randomUUID } from 'node:crypto'
import type { SqlValue } from 'sql.js'
import type { VaultDatabase } from './database'
import type { CryptoVault } from '@main/services/cryptoVault'
import { normalizeTotpInput } from '@main/services/totpService'
import type {
  AccountDetail,
  AccountFilter,
  AccountHealthPatch,
  AccountListItem,
  AccountStats,
  AccountStatus,
  AccountUpsertInput,
  AntigravityCheckStatus,
  AuthProtocol,
  BatchAccountAction,
  FamilyCheckStatus,
  GroupItem,
  LoginCheckStatus,
  TagItem
} from '@shared/types/account'

export class DuplicateEmailError extends Error {
  constructor(email: string) {
    super(`邮箱账号已存在: ${email}`)
    this.name = 'DuplicateEmailError'
  }
}

interface RawAccountRow {
  id: string
  email: string
  password_enc: string
  recovery_email: string
  recovery_phone: string
  totp_secret_enc: string
  backup_codes_enc: string
  auth_type: string
  oauth_client_id: string
  oauth_client_secret_enc: string
  oauth_refresh_token_enc: string
  imap_app_password_enc: string
  group_id: string | null
  group_name: string | null
  group_color: string | null
  status: string
  notes: string
  login_status: string
  antigravity_status: string
  antigravity_detail: string
  family_status: string
  family_member_count: number
  family_invited_count: number
  family_detail: string
  last_checked_at: string | null
  last_error: string | null
  created_at: string
  updated_at: string
}

const VALID_STATUSES: AccountStatus[] = ['active', 'unverified', 'locked', 'disabled', 'archived']
const VALID_PROTOCOLS: AuthProtocol[] = ['none', 'oauth2', 'imap']

const TAG_PALETTE = ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899', '#06b6d4']

export function normalizeEmail(rawEmail: string): string {
  const email = (rawEmail ?? '').trim().toLowerCase()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(`无效的邮箱地址: "${rawEmail}"`)
  }
  return email
}

export class AccountRepository {
  constructor(
    private readonly db: VaultDatabase,
    private readonly vault: CryptoVault
  ) {}

  listGroups(): GroupItem[] {
    const rows = this.db.queryAll<{
      id: string
      name: string
      color: string
      sort_order: number
      account_count: number
      created_at: string
    }>(`
      SELECT
        g.id,
        g.name,
        g.color,
        g.sort_order,
        g.created_at,
        COUNT(a.id) AS account_count
      FROM groups g
      LEFT JOIN accounts a ON a.group_id = g.id
      GROUP BY g.id
      ORDER BY g.sort_order ASC, g.created_at ASC
    `)

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      sortOrder: Number(r.sort_order),
      accountCount: Number(r.account_count),
      createdAt: r.created_at
    }))
  }

  upsertGroup(input: { id?: string; name: string; color?: string }): GroupItem {
    const name = input.name.trim()
    if (!name) {
      throw new Error('分组名称不能为空')
    }
    const color = input.color?.trim() || '#3b82f6'

    if (input.id) {
      this.db.run('UPDATE groups SET name = ?, color = ? WHERE id = ?', [name, color, input.id])
      const updated = this.listGroups().find((g) => g.id === input.id)
      if (!updated) throw new Error('分组不存在')
      return updated
    }

    const existing = this.listGroups().find((g) => g.name.toLowerCase() === name.toLowerCase())
    if (existing) {
      return existing
    }

    const id = randomUUID()
    const maxOrderRow = this.db.queryOne<{ max_order: number | null }>(
      'SELECT MAX(sort_order) AS max_order FROM groups'
    )
    const nextOrder = (maxOrderRow?.max_order ?? -1) + 1
    const now = new Date().toISOString()

    this.db.run(
      'INSERT INTO groups (id, name, color, sort_order, created_at) VALUES (?, ?, ?, ?, ?)',
      [id, name, color, nextOrder, now]
    )

    return {
      id,
      name,
      color,
      sortOrder: nextOrder,
      accountCount: 0,
      createdAt: now
    }
  }

  deleteGroup(id: string): void {
    this.db.transaction(() => {
      this.db.run('UPDATE accounts SET group_id = NULL WHERE group_id = ?', [id])
      this.db.run('DELETE FROM groups WHERE id = ?', [id])
    })
  }

  listTags(): TagItem[] {
    const rows = this.db.queryAll<{
      id: string
      name: string
      color: string
      account_count: number
    }>(`
      SELECT
        t.id,
        t.name,
        t.color,
        COUNT(at.account_id) AS account_count
      FROM tags t
      LEFT JOIN account_tags at ON at.tag_id = t.id
      GROUP BY t.id
      ORDER BY t.name ASC
    `)

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      accountCount: Number(r.account_count)
    }))
  }

  upsertTag(input: { id?: string; name: string; color?: string }): TagItem {
    const name = input.name.trim()
    if (!name) {
      throw new Error('标签名称不能为空')
    }

    if (input.id) {
      const color = input.color?.trim() || '#6366f1'
      this.db.run('UPDATE tags SET name = ?, color = ? WHERE id = ?', [name, color, input.id])
      return { id: input.id, name, color }
    }

    const existing = this.db.queryOne<{ id: string; name: string; color: string }>(
      'SELECT id, name, color FROM tags WHERE LOWER(name) = LOWER(?)',
      [name]
    )
    if (existing) {
      return existing
    }

    const id = randomUUID()
    const color =
      input.color?.trim() || TAG_PALETTE[Math.abs(name.charCodeAt(0)) % TAG_PALETTE.length]
    this.db.run('INSERT INTO tags (id, name, color) VALUES (?, ?, ?)', [id, name, color])
    return { id, name, color, accountCount: 0 }
  }

  deleteTag(id: string): void {
    this.db.transaction(() => {
      this.db.run('DELETE FROM account_tags WHERE tag_id = ?', [id])
      this.db.run('DELETE FROM tags WHERE id = ?', [id])
    })
  }

  findByEmail(rawEmail: string): AccountListItem | null {
    const email = rawEmail.trim().toLowerCase()
    const row = this.db.queryOne<RawAccountRow>(
      `
      SELECT a.*, g.name AS group_name, g.color AS group_color
      FROM accounts a
      LEFT JOIN groups g ON g.id = a.group_id
      WHERE a.email = ?
      `,
      [email]
    )
    if (!row) return null
    const tagsByAccount = this.loadTagsMap([row.id])
    return this.mapListItem(row, tagsByAccount.get(row.id) ?? [])
  }

  listAccounts(filter: AccountFilter = {}): AccountListItem[] {
    const conditions: string[] = []
    const params: SqlValue[] = []

    if (filter.keyword?.trim()) {
      const kw = `%${filter.keyword.trim().toLowerCase()}%`
      conditions.push(
        '(LOWER(a.email) LIKE ? OR LOWER(a.recovery_email) LIKE ? OR LOWER(a.notes) LIKE ?)'
      )
      params.push(kw, kw, kw)
    }

    if (filter.groupId && filter.groupId !== 'all') {
      if (filter.groupId === 'ungrouped') {
        conditions.push('a.group_id IS NULL')
      } else {
        conditions.push('a.group_id = ?')
        params.push(filter.groupId)
      }
    }

    if (filter.status && filter.status !== 'all') {
      conditions.push('a.status = ?')
      params.push(filter.status)
    }

    if (filter.credentialFilter && filter.credentialFilter !== 'all') {
      switch (filter.credentialFilter) {
        case 'has_totp':
          conditions.push("a.totp_secret_enc != ''")
          break
        case 'missing_totp':
          conditions.push("a.totp_secret_enc = ''")
          break
        case 'has_oauth2':
          conditions.push("a.oauth_refresh_token_enc != ''")
          break
        case 'has_imap':
          conditions.push("a.imap_app_password_enc != ''")
          break
        case 'agy_eligible':
          conditions.push("a.antigravity_status = 'eligible'")
          break
        case 'agy_ineligible':
          conditions.push("a.antigravity_status = 'ineligible'")
          break
        case 'in_family':
          conditions.push("a.family_status IN ('manager', 'member')")
          break
        case 'no_family':
          conditions.push("a.family_status = 'none'")
          break
        case 'unchecked':
          conditions.push("a.login_status = 'unknown'")
          break
      }
    }

    if (filter.tagIds && filter.tagIds.length > 0) {
      const placeholders = filter.tagIds.map(() => '?').join(', ')
      conditions.push(
        `a.id IN (
          SELECT account_id FROM account_tags
          WHERE tag_id IN (${placeholders})
          GROUP BY account_id
          HAVING COUNT(DISTINCT tag_id) = ?
        )`
      )
      params.push(...filter.tagIds, filter.tagIds.length)
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const rows = this.db.queryAll<RawAccountRow>(
      `
      SELECT a.*, g.name AS group_name, g.color AS group_color
      FROM accounts a
      LEFT JOIN groups g ON g.id = a.group_id
      ${whereClause}
      ORDER BY a.created_at DESC, a.email ASC
      `,
      params
    )

    const tagsByAccount = this.loadTagsMap(rows.map((r) => r.id))
    return rows.map((r) => this.mapListItem(r, tagsByAccount.get(r.id) ?? []))
  }

  getAccountStats(): AccountStats {
    const rows = this.db.queryAll<{
      status: string
      has_totp: number
      has_oauth: number
      has_imap: number
      is_ungrouped: number
      is_checked: number
      is_agy_eligible: number
      is_in_family: number
    }>(`
      SELECT
        status,
        CASE WHEN totp_secret_enc != '' THEN 1 ELSE 0 END AS has_totp,
        CASE WHEN oauth_refresh_token_enc != '' THEN 1 ELSE 0 END AS has_oauth,
        CASE WHEN imap_app_password_enc != '' THEN 1 ELSE 0 END AS has_imap,
        CASE WHEN group_id IS NULL THEN 1 ELSE 0 END AS is_ungrouped,
        CASE WHEN login_status != 'unknown' THEN 1 ELSE 0 END AS is_checked,
        CASE WHEN antigravity_status = 'eligible' THEN 1 ELSE 0 END AS is_agy_eligible,
        CASE WHEN family_status IN ('manager', 'member') THEN 1 ELSE 0 END AS is_in_family
      FROM accounts
    `)

    const byStatus: Record<AccountStatus, number> = {
      active: 0,
      unverified: 0,
      locked: 0,
      disabled: 0,
      archived: 0
    }

    let withTotp = 0
    let withOauth = 0
    let withImap = 0
    let ungrouped = 0
    let checkedCount = 0
    let agyEligible = 0
    let inFamily = 0

    for (const r of rows) {
      const st = VALID_STATUSES.includes(r.status as AccountStatus)
        ? (r.status as AccountStatus)
        : 'active'
      byStatus[st]++
      if (r.has_totp) withTotp++
      if (r.has_oauth) withOauth++
      if (r.has_imap) withImap++
      if (r.is_ungrouped) ungrouped++
      if (r.is_checked) checkedCount++
      if (r.is_agy_eligible) agyEligible++
      if (r.is_in_family) inFamily++
    }

    return {
      total: rows.length,
      byStatus,
      withTotp,
      withOauth,
      withImap,
      ungrouped,
      checkedCount,
      agyEligible,
      inFamily
    }
  }

  updateAccountHealth(accountId: string, patch: AccountHealthPatch): AccountListItem {
    const existing = this.db.queryOne<RawAccountRow>('SELECT * FROM accounts WHERE id = ?', [
      accountId
    ])
    if (!existing) {
      throw new Error('待更新巡检状态的账号不存在')
    }

    let syncedStatus = existing.status
    if (existing.status !== 'archived') {
      if (patch.loginStatus === 'ok') {
        syncedStatus = 'active'
      } else if (
        patch.loginStatus === 'risk_challenge' ||
        patch.loginStatus === 'wrong_password'
      ) {
        syncedStatus = 'locked'
      } else if (patch.loginStatus === 'disabled') {
        syncedStatus = 'disabled'
      }
    }

    const now = new Date().toISOString()
    this.db.run(
      `
      UPDATE accounts SET
        status = ?,
        login_status = ?,
        antigravity_status = ?,
        antigravity_detail = ?,
        family_status = ?,
        family_member_count = ?,
        family_invited_count = ?,
        family_detail = ?,
        last_checked_at = ?,
        last_error = ?,
        updated_at = ?
      WHERE id = ?
      `,
      [
        syncedStatus,
        patch.loginStatus,
        patch.antigravityStatus,
        patch.antigravityDetail,
        patch.familyStatus,
        patch.familyMemberCount,
        patch.familyInvitedCount,
        patch.familyDetail,
        now,
        patch.lastError ?? null,
        now,
        accountId
      ]
    )

    return this.getListItemById(accountId)
  }

  getAccountDetail(id: string): AccountDetail {
    const row = this.db.queryOne<RawAccountRow>(
      `
      SELECT a.*, g.name AS group_name, g.color AS group_color
      FROM accounts a
      LEFT JOIN groups g ON g.id = a.group_id
      WHERE a.id = ?
      `,
      [id]
    )
    if (!row) {
      throw new Error('未找到对应的邮箱账号')
    }

    const tags = this.loadTagsMap([id]).get(id) ?? []
    const base = this.mapListItem(row, tags)

    return {
      ...base,
      password: this.vault.decrypt(row.password_enc),
      totpSecret: this.vault.decrypt(row.totp_secret_enc),
      backupCodes: this.vault.decrypt(row.backup_codes_enc),
      oauthClientSecret: this.vault.decrypt(row.oauth_client_secret_enc),
      oauthRefreshToken: this.vault.decrypt(row.oauth_refresh_token_enc),
      imapAppPassword: this.vault.decrypt(row.imap_app_password_enc)
    }
  }

  getBatchDecryptedTotpSecrets(accountIds: string[]): Record<string, string> {
    if (accountIds.length === 0) return {}
    const placeholders = accountIds.map(() => '?').join(', ')
    const rows = this.db.queryAll<{ id: string; totp_secret_enc: string }>(
      `SELECT id, totp_secret_enc FROM accounts WHERE id IN (${placeholders}) AND totp_secret_enc != ''`,
      accountIds
    )

    const map: Record<string, string> = {}
    for (const r of rows) {
      try {
        map[r.id] = this.vault.decrypt(r.totp_secret_enc)
      } catch {
        // 锁定状态或密文异常时跳过
      }
    }
    return map
  }

  upsertAccount(input: AccountUpsertInput): AccountListItem {
    const email = normalizeEmail(input.email)
    const normalizedTotp =
      input.totpSecret !== undefined
        ? input.totpSecret.trim()
          ? normalizeTotpInput(input.totpSecret).secret
          : ''
        : undefined

    const now = new Date().toISOString()

    return this.db.transaction(() => {
      if (!input.id) {
        const conflict = this.db.queryOne<{ id: string }>(
          'SELECT id FROM accounts WHERE email = ?',
          [email]
        )
        if (conflict) {
          throw new DuplicateEmailError(email)
        }

        const id = randomUUID()
        const status =
          input.status && VALID_STATUSES.includes(input.status) ? input.status : 'active'
        const authType = this.resolveAuthType(
          input.authType,
          input.oauthRefreshToken,
          input.imapAppPassword
        )

        this.db.run(
          `
          INSERT INTO accounts (
            id, email, password_enc, recovery_email, recovery_phone,
            totp_secret_enc, backup_codes_enc, auth_type,
            oauth_client_id, oauth_client_secret_enc, oauth_refresh_token_enc,
            imap_app_password_enc, group_id, status, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
          [
            id,
            email,
            this.vault.encrypt(input.password?.trim() ?? ''),
            input.recoveryEmail?.trim().toLowerCase() ?? '',
            input.recoveryPhone?.trim() ?? '',
            this.vault.encrypt(normalizedTotp ?? ''),
            this.vault.encrypt(input.backupCodes?.trim() ?? ''),
            authType,
            input.oauthClientId?.trim() ?? '',
            this.vault.encrypt(input.oauthClientSecret?.trim() ?? ''),
            this.vault.encrypt(input.oauthRefreshToken?.trim() ?? ''),
            this.vault.encrypt(input.imapAppPassword?.trim() ?? ''),
            input.groupId ?? null,
            status,
            input.notes?.trim() ?? '',
            now,
            now
          ]
        )

        if (input.tagIds && input.tagIds.length > 0) {
          this.replaceAccountTags(id, input.tagIds)
        }

        return this.getListItemById(id)
      }

      // 更新已有账号
      const existing = this.db.queryOne<RawAccountRow>('SELECT * FROM accounts WHERE id = ?', [
        input.id
      ])
      if (!existing) {
        throw new Error('待更新的邮箱账号不存在')
      }

      const emailConflict = this.db.queryOne<{ id: string }>(
        'SELECT id FROM accounts WHERE email = ? AND id != ?',
        [email, input.id]
      )
      if (emailConflict) {
        throw new DuplicateEmailError(email)
      }

      const passwordEnc =
        input.password !== undefined
          ? this.vault.encrypt(input.password.trim())
          : existing.password_enc
      const totpEnc =
        normalizedTotp !== undefined
          ? this.vault.encrypt(normalizedTotp)
          : existing.totp_secret_enc
      const backupEnc =
        input.backupCodes !== undefined
          ? this.vault.encrypt(input.backupCodes.trim())
          : existing.backup_codes_enc
      const oauthSecretEnc =
        input.oauthClientSecret !== undefined
          ? this.vault.encrypt(input.oauthClientSecret.trim())
          : existing.oauth_client_secret_enc
      const oauthRefreshEnc =
        input.oauthRefreshToken !== undefined
          ? this.vault.encrypt(input.oauthRefreshToken.trim())
          : existing.oauth_refresh_token_enc
      const imapAppEnc =
        input.imapAppPassword !== undefined
          ? this.vault.encrypt(input.imapAppPassword.trim())
          : existing.imap_app_password_enc

      const status =
        input.status && VALID_STATUSES.includes(input.status)
          ? input.status
          : (existing.status as AccountStatus)

      const authType =
        input.authType && VALID_PROTOCOLS.includes(input.authType)
          ? input.authType
          : (existing.auth_type as AuthProtocol)

      const groupId = input.groupId !== undefined ? input.groupId : existing.group_id

      this.db.run(
        `
        UPDATE accounts SET
          email = ?,
          password_enc = ?,
          recovery_email = ?,
          recovery_phone = ?,
          totp_secret_enc = ?,
          backup_codes_enc = ?,
          auth_type = ?,
          oauth_client_id = ?,
          oauth_client_secret_enc = ?,
          oauth_refresh_token_enc = ?,
          imap_app_password_enc = ?,
          group_id = ?,
          status = ?,
          notes = ?,
          updated_at = ?
        WHERE id = ?
        `,
        [
          email,
          passwordEnc,
          input.recoveryEmail !== undefined
            ? input.recoveryEmail.trim().toLowerCase()
            : existing.recovery_email,
          input.recoveryPhone !== undefined ? input.recoveryPhone.trim() : existing.recovery_phone,
          totpEnc,
          backupEnc,
          authType,
          input.oauthClientId !== undefined
            ? input.oauthClientId.trim()
            : existing.oauth_client_id,
          oauthSecretEnc,
          oauthRefreshEnc,
          imapAppEnc,
          groupId,
          status,
          input.notes !== undefined ? input.notes.trim() : existing.notes,
          now,
          input.id
        ]
      )

      if (input.tagIds !== undefined) {
        this.replaceAccountTags(input.id, input.tagIds)
      }

      return this.getListItemById(input.id)
    })
  }

  batchAction(action: BatchAccountAction): { affected: number } {
    if (action.accountIds.length === 0) {
      return { affected: 0 }
    }

    const placeholders = action.accountIds.map(() => '?').join(', ')
    const now = new Date().toISOString()

    return this.db.transaction(() => {
      switch (action.type) {
        case 'moveGroup':
          this.db.run(
            `UPDATE accounts SET group_id = ?, updated_at = ? WHERE id IN (${placeholders})`,
            [action.groupId, now, ...action.accountIds]
          )
          return { affected: action.accountIds.length }

        case 'updateStatus':
          this.db.run(
            `UPDATE accounts SET status = ?, updated_at = ? WHERE id IN (${placeholders})`,
            [action.status, now, ...action.accountIds]
          )
          return { affected: action.accountIds.length }

        case 'addTags':
          for (const accId of action.accountIds) {
            for (const tagId of action.tagIds) {
              this.db.run(
                'INSERT OR IGNORE INTO account_tags (account_id, tag_id) VALUES (?, ?)',
                [accId, tagId]
              )
            }
          }
          return { affected: action.accountIds.length }

        case 'removeTags':
          if (action.tagIds.length > 0) {
            const tagPlaceholders = action.tagIds.map(() => '?').join(', ')
            this.db.run(
              `DELETE FROM account_tags WHERE account_id IN (${placeholders}) AND tag_id IN (${tagPlaceholders})`,
              [...action.accountIds, ...action.tagIds]
            )
          }
          return { affected: action.accountIds.length }

        case 'delete':
          this.db.run(`DELETE FROM account_tags WHERE account_id IN (${placeholders})`, [
            ...action.accountIds
          ])
          this.db.run(`DELETE FROM accounts WHERE id IN (${placeholders})`, [
            ...action.accountIds
          ])
          return { affected: action.accountIds.length }
      }
    })
  }

  private resolveAuthType(
    explicit: AuthProtocol | undefined,
    refreshToken: string | undefined,
    imapAppPassword: string | undefined
  ): AuthProtocol {
    if (explicit && VALID_PROTOCOLS.includes(explicit)) {
      return explicit
    }
    if (refreshToken?.trim()) return 'oauth2'
    if (imapAppPassword?.trim()) return 'imap'
    return 'none'
  }

  private replaceAccountTags(accountId: string, tagIds: string[]): void {
    this.db.run('DELETE FROM account_tags WHERE account_id = ?', [accountId])
    const uniqueTagIds = Array.from(new Set(tagIds.filter(Boolean)))
    for (const tagId of uniqueTagIds) {
      this.db.run('INSERT OR IGNORE INTO account_tags (account_id, tag_id) VALUES (?, ?)', [
        accountId,
        tagId
      ])
    }
  }

  private getListItemById(id: string): AccountListItem {
    const row = this.db.queryOne<RawAccountRow>(
      `
      SELECT a.*, g.name AS group_name, g.color AS group_color
      FROM accounts a
      LEFT JOIN groups g ON g.id = a.group_id
      WHERE a.id = ?
      `,
      [id]
    )
    if (!row) {
      throw new Error('读取保存后的邮箱记录失败')
    }
    const tags = this.loadTagsMap([id]).get(id) ?? []
    return this.mapListItem(row, tags)
  }

  private loadTagsMap(accountIds: string[]): Map<string, TagItem[]> {
    const map = new Map<string, TagItem[]>()
    if (accountIds.length === 0) return map

    const placeholders = accountIds.map(() => '?').join(', ')
    const rows = this.db.queryAll<{
      account_id: string
      id: string
      name: string
      color: string
    }>(
      `
      SELECT at.account_id, t.id, t.name, t.color
      FROM account_tags at
      INNER JOIN tags t ON t.id = at.tag_id
      WHERE at.account_id IN (${placeholders})
      ORDER BY t.name ASC
      `,
      accountIds
    )

    for (const r of rows) {
      const list = map.get(r.account_id) ?? []
      list.push({ id: r.id, name: r.name, color: r.color })
      map.set(r.account_id, list)
    }
    return map
  }

  private mapListItem(row: RawAccountRow, tags: TagItem[]): AccountListItem {
    return {
      id: row.id,
      email: row.email,
      recoveryEmail: row.recovery_email,
      recoveryPhone: row.recovery_phone,
      groupId: row.group_id,
      groupName: row.group_name,
      groupColor: row.group_color,
      tags,
      status: VALID_STATUSES.includes(row.status as AccountStatus)
        ? (row.status as AccountStatus)
        : 'active',
      authType: VALID_PROTOCOLS.includes(row.auth_type as AuthProtocol)
        ? (row.auth_type as AuthProtocol)
        : 'none',
      oauthClientId: row.oauth_client_id,
      hasPassword: Boolean(row.password_enc),
      hasTotp: Boolean(row.totp_secret_enc),
      hasBackupCodes: Boolean(row.backup_codes_enc),
      hasOauthRefreshToken: Boolean(row.oauth_refresh_token_enc),
      hasImapAppPassword: Boolean(row.imap_app_password_enc),
      notes: row.notes,
      loginStatus: (row.login_status as LoginCheckStatus) || 'unknown',
      antigravityStatus: (row.antigravity_status as AntigravityCheckStatus) || 'unknown',
      antigravityDetail: row.antigravity_detail ?? '',
      familyStatus: (row.family_status as FamilyCheckStatus) || 'unknown',
      familyMemberCount: Number(row.family_member_count ?? 0),
      familyInvitedCount: Number(row.family_invited_count ?? 0),
      familyDetail: row.family_detail ?? '',
      lastCheckedAt: row.last_checked_at,
      lastError: row.last_error,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }
  }
}
