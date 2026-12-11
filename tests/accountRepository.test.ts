import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { VaultDatabase } from '@main/db/database'
import { AccountRepository, DuplicateEmailError } from '@main/db/accountRepository'
import { CryptoVault } from '@main/services/cryptoVault'

describe('AccountRepository & VaultDatabase', () => {
  let tempDir: string
  let dbPath: string
  let vaultDb: VaultDatabase
  let vault: CryptoVault
  let repo: AccountRepository

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'gmail-vault-test-'))
    dbPath = join(tempDir, 'gmail-vault.sqlite')
    vaultDb = await VaultDatabase.open(dbPath)
    vault = new CryptoVault(vaultDb.createMetaStore())
    vault.initialize()
    repo = new AccountRepository(vaultDb, vault)
  })

  afterEach(() => {
    vaultDb?.close()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('seeds default groups, encrypts all sensitive fields in SQLite, and reads decrypted detail', () => {
    const groups = repo.listGroups()
    expect(groups.length).toBeGreaterThanOrEqual(3)

    const tagVip = repo.upsertTag({ name: '主力美区', color: '#2563eb' })
    const tagVoice = repo.upsertTag({ name: 'Google Voice', color: '#16a34a' })

    const created = repo.upsertAccount({
      email: '  Alice.Test@Gmail.COM ',
      password: 'PlainPassword!99',
      recoveryEmail: 'rec@outlook.com',
      recoveryPhone: '+12025550199',
      totpSecret: 'jbsw y3dp ehpk 3pxp',
      backupCodes: '12345678\n87654321',
      authType: 'oauth2',
      oauthClientId: 'client-id-123.apps.googleusercontent.com',
      oauthClientSecret: 'client-secret-xyz',
      oauthRefreshToken: '1//0gRefreshTokenAbc',
      imapAppPassword: 'abcd efgh ijkl mnop',
      groupId: groups[0].id,
      tagIds: [tagVip.id, tagVoice.id],
      status: 'active',
      notes: '2023 注册老号'
    })

    expect(created.email).toBe('alice.test@gmail.com')
    expect(created.hasPassword).toBe(true)
    expect(created.hasTotp).toBe(true)
    expect(created.hasBackupCodes).toBe(true)
    expect(created.hasOauthRefreshToken).toBe(true)
    expect(created.hasImapAppPassword).toBe(true)
    expect(created.tags.map((t) => t.name).sort()).toEqual(['Google Voice', '主力美区'])

    // 验证底层 SQLite 表绝不明文存储任何敏感字段
    const rawRow = vaultDb.queryOne<Record<string, string>>(
      'SELECT password_enc, totp_secret_enc, oauth_refresh_token_enc, imap_app_password_enc FROM accounts WHERE id = ?',
      [created.id]
    )
    expect(rawRow).toBeTruthy()
    expect(rawRow!.password_enc).not.toContain('PlainPassword')
    expect(rawRow!.password_enc.startsWith('v1:')).toBe(true)
    expect(rawRow!.totp_secret_enc).not.toContain('JBSW')
    expect(rawRow!.oauth_refresh_token_enc).not.toContain('RefreshToken')
    expect(rawRow!.imap_app_password_enc).not.toContain('abcd')

    const detail = repo.getAccountDetail(created.id)
    expect(detail.password).toBe('PlainPassword!99')
    expect(detail.totpSecret).toBe('JBSWY3DPEHPK3PXP')
    expect(detail.oauthRefreshToken).toBe('1//0gRefreshTokenAbc')
    expect(detail.imapAppPassword).toBe('abcd efgh ijkl mnop')
  })

  it('rejects duplicate emails on insert and persists atomically across database reopens', async () => {
    repo.upsertAccount({
      email: 'dup@gmail.com',
      password: 'pwd1',
      totpSecret: 'JBSWY3DPEHPK3PXP'
    })

    expect(() =>
      repo.upsertAccount({
        email: 'DUP@gmail.com',
        password: 'pwd2'
      })
    ).toThrow(DuplicateEmailError)

    vaultDb.close()

    const reopenedDb = await VaultDatabase.open(dbPath)
    const reopenedVault = new CryptoVault(reopenedDb.createMetaStore())
    reopenedVault.initialize()
    const reopenedRepo = new AccountRepository(reopenedDb, reopenedVault)

    const list = reopenedRepo.listAccounts()
    expect(list).toHaveLength(1)
    expect(list[0].email).toBe('dup@gmail.com')
    expect(reopenedRepo.getAccountDetail(list[0].id).password).toBe('pwd1')
    reopenedDb.close()
  })

  it('filters accounts by keyword, group, tags, status, and credential completeness, and runs batch actions', () => {
    const groupA = repo.upsertGroup({ name: '营销组', color: '#8b5cf6' })
    const tagBound = repo.upsertTag({ name: '已绑卡', color: '#f59e0b' })

    const a1 = repo.upsertAccount({
      email: 'alpha@gmail.com',
      password: 'p1',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      groupId: groupA.id,
      tagIds: [tagBound.id],
      status: 'active',
      notes: '主力投放号'
    })

    const a2 = repo.upsertAccount({
      email: 'beta@gmail.com',
      password: 'p2',
      oauthRefreshToken: '1//tokenBeta',
      authType: 'oauth2',
      groupId: null,
      status: 'locked',
      notes: '需要接码申诉'
    })

    const a3 = repo.upsertAccount({
      email: 'gamma@gmail.com',
      imapAppPassword: 'xxxx yyyy zzzz wwww',
      authType: 'imap',
      groupId: null,
      status: 'unverified'
    })

    expect(repo.listAccounts({ keyword: '申诉' }).map((a) => a.email)).toEqual(['beta@gmail.com'])
    expect(repo.listAccounts({ groupId: groupA.id }).map((a) => a.email)).toEqual(['alpha@gmail.com'])
    expect(repo.listAccounts({ groupId: 'ungrouped' }).map((a) => a.email).sort()).toEqual([
      'beta@gmail.com',
      'gamma@gmail.com'
    ])
    expect(repo.listAccounts({ tagIds: [tagBound.id] }).map((a) => a.email)).toEqual(['alpha@gmail.com'])
    expect(repo.listAccounts({ status: 'locked' }).map((a) => a.email)).toEqual(['beta@gmail.com'])
    expect(repo.listAccounts({ credentialFilter: 'has_totp' }).map((a) => a.email)).toEqual([
      'alpha@gmail.com'
    ])
    expect(repo.listAccounts({ credentialFilter: 'has_oauth2' }).map((a) => a.email)).toEqual([
      'beta@gmail.com'
    ])
    expect(repo.listAccounts({ credentialFilter: 'has_imap' }).map((a) => a.email)).toEqual([
      'gamma@gmail.com'
    ])

    // 批量移动分组 + 批量添加标签 + 批量修改状态
    repo.batchAction({ type: 'moveGroup', accountIds: [a2.id, a3.id], groupId: groupA.id })
    repo.batchAction({ type: 'addTags', accountIds: [a2.id, a3.id], tagIds: [tagBound.id] })
    repo.batchAction({ type: 'updateStatus', accountIds: [a2.id], status: 'active' })

    expect(repo.listAccounts({ groupId: groupA.id })).toHaveLength(3)
    expect(repo.listAccounts({ tagIds: [tagBound.id] })).toHaveLength(3)
    expect(repo.getAccountDetail(a2.id).status).toBe('active')

    // 删除分组不会误删账号，而是将账号置为未分组
    repo.deleteGroup(groupA.id)
    expect(repo.listAccounts({ groupId: 'ungrouped' })).toHaveLength(3)

    // 批量删除账号
    const delRes = repo.batchAction({ type: 'delete', accountIds: [a1.id, a3.id] })
    expect(delRes.affected).toBe(2)
    expect(repo.listAccounts()).toHaveLength(1)
  })
})
