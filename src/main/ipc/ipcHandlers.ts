import { copyFileSync, writeFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import type { VaultDatabase } from '@main/db/database'
import type { AccountRepository } from '@main/db/accountRepository'
import type { CryptoVault } from '@main/services/cryptoVault'
import type { ImportExportService } from '@main/services/importExportService'
import { generateBatchTotp, generateTotp } from '@main/services/totpService'
import { parseCopiedAccountText } from '@main/services/accountParser'
import type { GoogleAutomationService } from '@main/automation/googleAutomationService'
import type { FamilyAutomationRequest, HealthCheckRequest } from '@shared/types/automation'
import type {
  AccountFilter,
  AccountUpsertInput,
  BatchAccountAction,
  SecuritySettingsPatch,
  VaultStatus
} from '@shared/types/account'
import type {
  ExportOptions,
  ImportExecuteOptions,
  ImportPreviewOptions
} from '@shared/types/importExport'

const META_AUTO_LOCK_MINUTES = 'auto_lock_minutes'
const META_CLEAR_CLIPBOARD_SECONDS = 'clear_clipboard_seconds'

export class VaultIpcController {
  private lastActivityMs = Date.now()
  private clipboardClearTimer: NodeJS.Timeout | null = null
  private idleCheckTimer: NodeJS.Timeout | null = null

  constructor(
    private readonly db: VaultDatabase,
    private readonly vault: CryptoVault,
    private readonly repo: AccountRepository,
    private readonly importExport: ImportExportService,
    private readonly automation: GoogleAutomationService
  ) {}

  register(): void {
    const meta = this.db.createMetaStore()

    const getVaultStatus = (): VaultStatus => ({
      masterPasswordEnabled: this.vault.isMasterPasswordEnabled(),
      unlocked: this.vault.isUnlocked(),
      autoLockMinutes: Number(meta.get(META_AUTO_LOCK_MINUTES) ?? '15'),
      clearClipboardSeconds: Number(meta.get(META_CLEAR_CLIPBOARD_SECONDS) ?? '30'),
      dbFilePath: this.db.filePath
    })

    const touchActivity = () => {
      this.lastActivityMs = Date.now()
    }

    // 启动空闲自动锁屏巡检（每 10 秒检查一次）
    this.idleCheckTimer = setInterval(() => {
      if (!this.vault.isMasterPasswordEnabled() || !this.vault.isUnlocked()) {
        return
      }
      const autoLockMinutes = Number(meta.get(META_AUTO_LOCK_MINUTES) ?? '15')
      if (autoLockMinutes <= 0) {
        return
      }
      const idleMs = Date.now() - this.lastActivityMs
      if (idleMs >= autoLockMinutes * 60 * 1000) {
        this.vault.lock()
        for (const win of BrowserWindow.getAllWindows()) {
          win.webContents.send('vault:autoLocked')
        }
      }
    }, 10_000)

    // 保险库与安全设置
    ipcMain.handle('vault:getStatus', () => {
      touchActivity()
      return getVaultStatus()
    })

    ipcMain.handle('vault:unlock', (_e, masterPassword: string) => {
      touchActivity()
      this.vault.unlock(masterPassword)
      return getVaultStatus()
    })

    ipcMain.handle('vault:lock', () => {
      this.vault.lock()
      return getVaultStatus()
    })

    ipcMain.handle('vault:enableMasterPassword', (_e, masterPassword: string) => {
      touchActivity()
      this.vault.enableMasterPassword(masterPassword)
      return getVaultStatus()
    })

    ipcMain.handle(
      'vault:changeMasterPassword',
      (_e, currentPassword: string, newPassword: string) => {
        touchActivity()
        this.vault.changeMasterPassword(currentPassword, newPassword)
      }
    )

    ipcMain.handle('vault:disableMasterPassword', (_e, currentPassword: string) => {
      touchActivity()
      this.vault.disableMasterPassword(currentPassword)
      return getVaultStatus()
    })

    ipcMain.handle('vault:updateSecuritySettings', (_e, patch: SecuritySettingsPatch) => {
      touchActivity()
      if (patch.autoLockMinutes !== undefined) {
        meta.set(META_AUTO_LOCK_MINUTES, String(Math.max(0, Math.floor(patch.autoLockMinutes))))
      }
      if (patch.clearClipboardSeconds !== undefined) {
        meta.set(
          META_CLEAR_CLIPBOARD_SECONDS,
          String(Math.max(0, Math.floor(patch.clearClipboardSeconds)))
        )
      }
      return getVaultStatus()
    })

    ipcMain.handle('vault:revealDbInFolder', () => {
      touchActivity()
      shell.showItemInFolder(this.db.filePath)
    })

    ipcMain.handle('vault:backupDatabaseFile', async () => {
      touchActivity()
      this.db.persist()
      const dateStr = new Date().toISOString().slice(0, 10)
      const saveRes = await dialog.showSaveDialog({
        title: '导出整库加密文件 (.sqlite)',
        defaultPath: `gmail-vault-backup-${dateStr}.sqlite`,
        filters: [{ name: 'SQLite 加密数据库', extensions: ['sqlite', 'db'] }]
      })
      if (saveRes.canceled || !saveRes.filePath) {
        return { saved: false }
      }
      copyFileSync(this.db.filePath, saveRes.filePath)
      return { saved: true, filePath: saveRes.filePath }
    })

    ipcMain.handle('vault:restoreDatabaseFile', async () => {
      touchActivity()
      const openRes = await dialog.showOpenDialog({
        title: '选择要恢复/迁移导入的 .sqlite 整库文件',
        properties: ['openFile'],
        filters: [
          { name: 'SQLite 加密数据库', extensions: ['sqlite', 'db'] },
          { name: '所有文件', extensions: ['*'] }
        ]
      })
      if (openRes.canceled || openRes.filePaths.length === 0) {
        return { restored: false }
      }
      await this.db.replaceFromExternalFile(openRes.filePaths[0])
      this.vault.initialize()
      return { restored: true, status: getVaultStatus() }
    })

    // 账号 CRUD 与批量操作
    ipcMain.handle('accounts:list', (_e, filter?: AccountFilter) => {
      touchActivity()
      return this.repo.listAccounts(filter)
    })

    ipcMain.handle('accounts:stats', () => {
      touchActivity()
      return this.repo.getAccountStats()
    })

    ipcMain.handle('accounts:detail', (_e, id: string) => {
      touchActivity()
      return this.repo.getAccountDetail(id)
    })

    ipcMain.handle('accounts:upsert', (_e, input: AccountUpsertInput) => {
      touchActivity()
      return this.repo.upsertAccount(input)
    })

    ipcMain.handle('accounts:batchAction', (_e, action: BatchAccountAction) => {
      touchActivity()
      return this.repo.batchAction(action)
    })

    // 2FA 与剪贴板安全复制
    ipcMain.handle('totp:batchCodes', (_e, accountIds: string[]) => {
      const secretsMap = this.repo.getBatchDecryptedTotpSecrets(accountIds)
      return generateBatchTotp(secretsMap)
    })

    ipcMain.handle('totp:previewSecret', (_e, rawSecret: string) => {
      touchActivity()
      return generateTotp(rawSecret)
    })

    ipcMain.handle(
      'accounts:copyField',
      (
        _e,
        accountId: string,
        field:
          | 'email'
          | 'password'
          | 'recoveryEmail'
          | 'totpCode'
          | 'oauthRefreshToken'
          | 'imapAppPassword'
      ) => {
        touchActivity()
        const detail = this.repo.getAccountDetail(accountId)
        let valueToCopy = ''
        let preview = ''
        let isSensitive = false

        switch (field) {
          case 'email':
            valueToCopy = detail.email
            preview = detail.email
            break
          case 'recoveryEmail':
            valueToCopy = detail.recoveryEmail
            preview = detail.recoveryEmail
            break
          case 'password':
            valueToCopy = detail.password
            preview = '登录密码'
            isSensitive = true
            break
          case 'totpCode':
            if (!detail.totpSecret) {
              throw new Error('该账号尚未配置 2FA 密钥')
            }
            valueToCopy = generateTotp(detail.totpSecret).code
            preview = `验证码 ${valueToCopy}`
            break
          case 'oauthRefreshToken':
            valueToCopy = detail.oauthRefreshToken
            preview = 'OAuth2 Refresh Token'
            isSensitive = true
            break
          case 'imapAppPassword':
            valueToCopy = detail.imapAppPassword
            preview = 'IMAP 应用专用密码'
            isSensitive = true
            break
        }

        if (!valueToCopy) {
          throw new Error('该字段为空，无法复制')
        }

        clipboard.writeText(valueToCopy)

        const clearSeconds = Number(meta.get(META_CLEAR_CLIPBOARD_SECONDS) ?? '30')
        if (isSensitive && clearSeconds > 0) {
          if (this.clipboardClearTimer) {
            clearTimeout(this.clipboardClearTimer)
          }
          const snapshot = valueToCopy
          this.clipboardClearTimer = setTimeout(() => {
            if (clipboard.readText() === snapshot) {
              clipboard.clear()
            }
          }, clearSeconds * 1000)
        }

        return { copiedValuePreview: preview }
      }
    )

    // 分组与标签
    ipcMain.handle('groups:list', () => {
      touchActivity()
      return this.repo.listGroups()
    })

    ipcMain.handle('groups:upsert', (_e, input: { id?: string; name: string; color?: string }) => {
      touchActivity()
      return this.repo.upsertGroup(input)
    })

    ipcMain.handle('groups:delete', (_e, id: string) => {
      touchActivity()
      this.repo.deleteGroup(id)
    })

    ipcMain.handle('tags:list', () => {
      touchActivity()
      return this.repo.listTags()
    })

    ipcMain.handle('tags:upsert', (_e, input: { id?: string; name: string; color?: string }) => {
      touchActivity()
      return this.repo.upsertTag(input)
    })

    ipcMain.handle('tags:delete', (_e, id: string) => {
      touchActivity()
      this.repo.deleteTag(id)
    })

    // 导入、剪贴板智能识别与导出
    ipcMain.handle('importExport:parseText', (_e, rawText: string) => {
      touchActivity()
      const existingSet = new Set(this.repo.listAccounts().map((a) => a.email.toLowerCase()))
      return parseCopiedAccountText(rawText, existingSet)
    })

    ipcMain.handle('importExport:parseClipboard', () => {
      const clipText = clipboard.readText() ?? ''
      const existingSet = new Set(this.repo.listAccounts().map((a) => a.email.toLowerCase()))
      return parseCopiedAccountText(clipText, existingSet)
    })

    ipcMain.handle('importExport:pickFile', async () => {
      touchActivity()
      const res = await dialog.showOpenDialog({
        title: '选择要导入的 Gmail 账号文件',
        properties: ['openFile'],
        filters: [
          { name: '账号数据文件 (TXT / CSV / JSON)', extensions: ['txt', 'csv', 'json'] },
          { name: '所有文件', extensions: ['*'] }
        ]
      })
      if (res.canceled || res.filePaths.length === 0) {
        return null
      }
      const filePath = res.filePaths[0]
      const ext = extname(filePath).toLowerCase()
      const format: 'txt' | 'csv' | 'json' =
        ext === '.json' ? 'json' : ext === '.csv' ? 'csv' : 'txt'
      return {
        fileName: basename(filePath),
        filePath,
        format
      }
    })

    ipcMain.handle(
      'importExport:previewText',
      (_e, rawText: string, options?: ImportPreviewOptions) => {
        touchActivity()
        return this.importExport.previewText(rawText, options)
      }
    )

    ipcMain.handle(
      'importExport:previewFile',
      (_e, filePath: string, options?: ImportPreviewOptions) => {
        touchActivity()
        return this.importExport.previewFile(filePath, options)
      }
    )

    ipcMain.handle(
      'importExport:executeText',
      (_e, rawText: string, options: ImportExecuteOptions) => {
        touchActivity()
        return this.importExport.executeText(rawText, options)
      }
    )

    ipcMain.handle(
      'importExport:executeFile',
      (_e, filePath: string, options: ImportExecuteOptions) => {
        touchActivity()
        return this.importExport.executeFile(filePath, options)
      }
    )

    ipcMain.handle('importExport:exportToFile', async (_e, options: ExportOptions) => {
      touchActivity()
      const exported = this.importExport.exportToString(options)
      const dateStr = new Date().toISOString().slice(0, 10)
      const defaultName = `gmail-accounts-${dateStr}.${exported.extension}`

      const saveRes = await dialog.showSaveDialog({
        title: '导出 Gmail 账号数据',
        defaultPath: defaultName,
        filters: [
          {
            name: exported.extension.toUpperCase(),
            extensions: [exported.extension]
          }
        ]
      })

      if (saveRes.canceled || !saveRes.filePath) {
        return { saved: false }
      }

      writeFileSync(saveRes.filePath, exported.content, 'utf8')
      return {
        saved: true,
        filePath: saveRes.filePath,
        count: exported.count
      }
    })

    // 浏览器一键登录与家庭组邀请自动化
    ipcMain.handle('automation:detectBrowser', () => {
      touchActivity()
      return this.automation.detectBrowser()
    })

    ipcMain.handle('automation:start', async (_e, request: FamilyAutomationRequest) => {
      touchActivity()
      return this.automation.run(request, (progressEvent) => {
        touchActivity()
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed()) {
            win.webContents.send('automation:progress', progressEvent)
          }
        }
      })
    })

    ipcMain.handle('automation:startHealthCheck', async (_e, request: HealthCheckRequest) => {
      touchActivity()
      return this.automation.runHealthCheck(
        request,
        (progressEvent) => {
          touchActivity()
          for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) {
              win.webContents.send('automation:progress', progressEvent)
            }
          }
        },
        (updatedAccountId) => {
          for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) {
              win.webContents.send('accounts:healthUpdated', updatedAccountId)
            }
          }
        }
      )
    })

    ipcMain.handle('automation:cancel', () => {
      touchActivity()
      this.automation.cancelActiveRun()
    })
  }

  dispose(): void {
    this.automation.cancelActiveRun()
    if (this.idleCheckTimer) clearInterval(this.idleCheckTimer)
    if (this.clipboardClearTimer) clearTimeout(this.clipboardClearTimer)
  }
}
