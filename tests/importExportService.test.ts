import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { VaultDatabase } from '@main/db/database'
import { AccountRepository } from '@main/db/accountRepository'
import { CryptoVault } from '@main/services/cryptoVault'
import { ImportExportService, decodeTextBuffer } from '@main/services/importExportService'

describe('ImportExportService', () => {
  let tempDir: string
  let vaultDb: VaultDatabase
  let vault: CryptoVault
  let repo: AccountRepository
  let svc: ImportExportService

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'gmail-import-test-'))
    vaultDb = await VaultDatabase.open(join(tempDir, 'vault.sqlite'))
    vault = new CryptoVault(vaultDb.createMetaStore())
    vault.initialize()
    repo = new AccountRepository(vaultDb, vault)
    svc = new ImportExportService(vaultDb, repo)
  })

  afterEach(() => {
    vaultDb?.close()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('auto-detects ---- delimiter and infers email/password/recoveryEmail/totpSecret without headers', () => {
    const rawTxt = [
      'one@gmail.com----PassOne!1----rec1@outlook.com----JBSWY3DPEHPK3PXP',
      'two@gmail.com----PassTwo!2----rec2@yahoo.com----GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
    ].join('\n')

    const preview = svc.previewText(rawTxt, { format: 'txt' })
    expect(preview.detectedDelimiter).toBe('----')
    expect(preview.hasHeader).toBe(false)
    expect(preview.inferredMapping).toEqual(['email', 'password', 'recoveryEmail', 'totpSecret'])
    expect(preview.totalRows).toBe(2)
    expect(preview.validRowCount).toBe(2)

    const result = svc.executeText(rawTxt, {
      format: 'txt',
      conflictStrategy: 'skip'
    })
    expect(result.inserted).toBe(2)
    expect(result.failed).toBe(0)

    const one = repo.findByEmail('one@gmail.com')!
    const detail = repo.getAccountDetail(one.id)
    expect(detail.password).toBe('PassOne!1')
    expect(detail.recoveryEmail).toBe('rec1@outlook.com')
    expect(detail.totpSecret).toBe('JBSWY3DPEHPK3PXP')
  })

  it('handles --- delimiter, null placeholders, and trailing -- on 2FA secrets in batch import', () => {
    const rawTxt = [
      'demo.sample01@gmail.com---DemoPass2721---null---JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP--',
      'withrec@gmail.com---pass2722---backup@outlook.com---JBSWY3DPEHPK3PXP--'
    ].join('\n')

    const preview = svc.previewText(rawTxt, { format: 'txt' })
    expect(preview.detectedDelimiter).toBe('---')
    expect(preview.hasHeader).toBe(false)
    expect(preview.inferredMapping).toEqual(['email', 'password', 'recoveryEmail', 'totpSecret'])
    expect(preview.validRowCount).toBe(2)

    const result = svc.executeText(rawTxt, { format: 'txt', conflictStrategy: 'skip' })
    expect(result.inserted).toBe(2)

    const acc1 = repo.getAccountDetail(repo.findByEmail('demo.sample01@gmail.com')!.id)
    expect(acc1.password).toBe('DemoPass2721')
    expect(acc1.recoveryEmail).toBe('')
    expect(acc1.notes).toBe('')
    expect(acc1.totpSecret).toBe('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP')
  })

  it('decodes GBK/GB18030 buffers and parses CSV with Chinese headers, quotes, groups, and tags', () => {
    // GBK bytes for "邮箱,密码,备注\ngbk@gmail.com,Secret88,主力号"
    const gbkHeader = Buffer.from([
      0xd3, 0xca, 0xcf, 0xe4, 0x2c, // 邮箱,
      0xc3, 0xdc, 0xc2, 0xeb, 0x2c, // 密码,
      0xb1, 0xb8, 0xd7, 0xa2, 0x0a // 备注\n
    ])
    const gbkRow = Buffer.concat([
      Buffer.from('gbk@gmail.com,Secret88,', 'ascii'),
      Buffer.from([0xd6, 0xf7, 0xc1, 0xa6, 0xba, 0xc5]) // 主力号
    ])
    const decoded = decodeTextBuffer(Buffer.concat([gbkHeader, gbkRow]))
    expect(decoded).toBe('邮箱,密码,备注\ngbk@gmail.com,Secret88,主力号')

    const csvWithQuotes = [
      '\uFEFF邮箱,密码,辅助邮箱,2FA密钥,分组,标签,备注',
      'quoted@gmail.com,"Pwd,With,Comma",aux@hotmail.com,JBSWY3DPEHPK3PXP,跨境业务,"美区;老号","备注含,逗号与""引号"""'
    ].join('\r\n')

    const preview = svc.previewText(csvWithQuotes, { format: 'csv' })
    expect(preview.hasHeader).toBe(true)
    expect(preview.inferredMapping).toEqual([
      'email',
      'password',
      'recoveryEmail',
      'totpSecret',
      'groupName',
      'tagNames',
      'notes'
    ])

    const res = svc.executeText(csvWithQuotes, { format: 'csv', conflictStrategy: 'skip' })
    expect(res.inserted).toBe(1)

    const acc = repo.findByEmail('quoted@gmail.com')!
    const detail = repo.getAccountDetail(acc.id)
    expect(detail.password).toBe('Pwd,With,Comma')
    expect(detail.groupName).toBe('跨境业务')
    expect(detail.tags.map((t) => t.name).sort()).toEqual(['美区', '老号'])
    expect(detail.notes).toBe('备注含,逗号与"引号"')
  })

  it('handles skip, merge, and overwrite conflict strategies accurately', () => {
    repo.upsertAccount({
      email: 'conflict@gmail.com',
      password: 'OriginalPassword',
      notes: 'OriginalNote'
    })

    const incomingTxt =
      'conflict@gmail.com----NewPassword----added-rec@gmail.com----JBSWY3DPEHPK3PXP'

    // 1. Skip: 不改动原有记录
    const skipRes = svc.executeText(incomingTxt, { format: 'txt', conflictStrategy: 'skip' })
    expect(skipRes.skipped).toBe(1)
    expect(repo.getAccountDetail(repo.findByEmail('conflict@gmail.com')!.id).recoveryEmail).toBe('')

    // 2. Merge: 保留已有的 OriginalPassword，仅补齐原本为空的 recoveryEmail 与 totpSecret
    const mergeRes = svc.executeText(incomingTxt, { format: 'txt', conflictStrategy: 'merge' })
    expect(mergeRes.updated).toBe(1)
    const afterMerge = repo.getAccountDetail(repo.findByEmail('conflict@gmail.com')!.id)
    expect(afterMerge.password).toBe('OriginalPassword')
    expect(afterMerge.recoveryEmail).toBe('added-rec@gmail.com')
    expect(afterMerge.totpSecret).toBe('JBSWY3DPEHPK3PXP')
    expect(afterMerge.notes).toBe('OriginalNote')

    // 3. Overwrite: 用新密码覆盖旧密码
    const overwriteRes = svc.executeText(incomingTxt, {
      format: 'txt',
      conflictStrategy: 'overwrite'
    })
    expect(overwriteRes.updated).toBe(1)
    const afterOverwrite = repo.getAccountDetail(repo.findByEmail('conflict@gmail.com')!.id)
    expect(afterOverwrite.password).toBe('NewPassword')
  })

  it('exports TXT, CSV, and JSON (both with secrets and redacted) and supports lossless JSON re-import', () => {
    const grp = repo.upsertGroup({ name: '导出测试组', color: '#10b981' })
    const tag = repo.upsertTag({ name: '重要', color: '#ef4444' })
    repo.upsertAccount({
      email: 'export1@gmail.com',
      password: 'ExportPwd!1',
      recoveryEmail: 'rec-exp@gmail.com',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      oauthRefreshToken: '1//0gTokenExport',
      groupId: grp.id,
      tagIds: [tag.id],
      notes: '完整备份验证'
    })

    const txtOut = svc.exportToString({
      format: 'txt',
      includeSecrets: true,
      txtDelimiter: '----',
      fields: ['email', 'password', 'recoveryEmail', 'totpSecret']
    })
    expect(txtOut.content.trim()).toBe(
      'export1@gmail.com----ExportPwd!1----rec-exp@gmail.com----JBSWY3DPEHPK3PXP'
    )

    const csvSafe = svc.exportToString({
      format: 'csv',
      includeSecrets: false
    })
    expect(csvSafe.content).toContain('export1@gmail.com')
    expect(csvSafe.content).not.toContain('ExportPwd!1')
    expect(csvSafe.content).not.toContain('JBSWY3DPEHPK3PXP')

    const jsonFull = svc.exportToString({
      format: 'json',
      includeSecrets: true
    })
    expect(jsonFull.content).toContain('1//0gTokenExport')

    // 清空账号后通过 JSON 完整恢复
    const allIds = repo.listAccounts().map((a) => a.id)
    repo.batchAction({ type: 'delete', accountIds: allIds })
    expect(repo.listAccounts()).toHaveLength(0)

    const reimportRes = svc.executeText(jsonFull.content, {
      format: 'json',
      conflictStrategy: 'overwrite'
    })
    expect(reimportRes.inserted).toBe(1)

    const restored = repo.getAccountDetail(repo.findByEmail('export1@gmail.com')!.id)
    expect(restored.password).toBe('ExportPwd!1')
    expect(restored.totpSecret).toBe('JBSWY3DPEHPK3PXP')
    expect(restored.oauthRefreshToken).toBe('1//0gTokenExport')
    expect(restored.groupName).toBe('导出测试组')
    expect(restored.tags.map((t) => t.name)).toEqual(['重要'])
  })
})
