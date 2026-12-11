import { contextBridge, ipcRenderer } from 'electron'
import type { AutomationProgressListener, VaultBridgeApi } from '@shared/types/ipc'
import type { AutomationProgressEvent } from '@shared/types/automation'

const vaultApi: VaultBridgeApi & {
  onAutoLocked: (cb: () => void) => () => void
  onAutomationProgress: (cb: AutomationProgressListener) => () => void
  onAccountHealthUpdated: (cb: (accountId: string) => void) => () => void
} = {
  platform: process.platform,
  getVaultStatus: () => ipcRenderer.invoke('vault:getStatus'),
  unlockVault: (masterPassword) => ipcRenderer.invoke('vault:unlock', masterPassword),
  lockVault: () => ipcRenderer.invoke('vault:lock'),
  enableMasterPassword: (masterPassword) =>
    ipcRenderer.invoke('vault:enableMasterPassword', masterPassword),
  changeMasterPassword: (currentPassword, newPassword) =>
    ipcRenderer.invoke('vault:changeMasterPassword', currentPassword, newPassword),
  disableMasterPassword: (currentPassword) =>
    ipcRenderer.invoke('vault:disableMasterPassword', currentPassword),
  updateSecuritySettings: (patch) => ipcRenderer.invoke('vault:updateSecuritySettings', patch),
  revealDbInFolder: () => ipcRenderer.invoke('vault:revealDbInFolder'),
  backupDatabaseFile: () => ipcRenderer.invoke('vault:backupDatabaseFile'),
  restoreDatabaseFile: () => ipcRenderer.invoke('vault:restoreDatabaseFile'),

  listAccounts: (filter) => ipcRenderer.invoke('accounts:list', filter),
  getAccountStats: () => ipcRenderer.invoke('accounts:stats'),
  getAccountDetail: (id) => ipcRenderer.invoke('accounts:detail', id),
  upsertAccount: (input) => ipcRenderer.invoke('accounts:upsert', input),
  batchAction: (action) => ipcRenderer.invoke('accounts:batchAction', action),

  getBatchTotpCodes: (accountIds) => ipcRenderer.invoke('totp:batchCodes', accountIds),
  previewTotpSecret: (rawSecret) => ipcRenderer.invoke('totp:previewSecret', rawSecret),
  copyAccountField: (accountId, field) =>
    ipcRenderer.invoke('accounts:copyField', accountId, field),

  listGroups: () => ipcRenderer.invoke('groups:list'),
  upsertGroup: (input) => ipcRenderer.invoke('groups:upsert', input),
  deleteGroup: (id) => ipcRenderer.invoke('groups:delete', id),

  listTags: () => ipcRenderer.invoke('tags:list'),
  upsertTag: (input) => ipcRenderer.invoke('tags:upsert', input),
  deleteTag: (id) => ipcRenderer.invoke('tags:delete', id),

  parseAccountText: (rawText) => ipcRenderer.invoke('importExport:parseText', rawText),
  parseClipboardText: () => ipcRenderer.invoke('importExport:parseClipboard'),
  pickImportFile: () => ipcRenderer.invoke('importExport:pickFile'),
  previewImportFromText: (rawText, options) =>
    ipcRenderer.invoke('importExport:previewText', rawText, options),
  previewImportFromFile: (filePath, options) =>
    ipcRenderer.invoke('importExport:previewFile', filePath, options),
  executeImportFromText: (rawText, options) =>
    ipcRenderer.invoke('importExport:executeText', rawText, options),
  executeImportFromFile: (filePath, options) =>
    ipcRenderer.invoke('importExport:executeFile', filePath, options),
  exportAccountsToFile: (options) => ipcRenderer.invoke('importExport:exportToFile', options),

  detectLocalBrowser: () => ipcRenderer.invoke('automation:detectBrowser'),
  startAutomation: (request) => ipcRenderer.invoke('automation:start', request),
  startHealthCheck: (request) => ipcRenderer.invoke('automation:startHealthCheck', request),
  cancelAutomation: () => ipcRenderer.invoke('automation:cancel'),

  onAutoLocked: (cb: () => void) => {
    const handler = () => cb()
    ipcRenderer.on('vault:autoLocked', handler)
    return () => {
      ipcRenderer.removeListener('vault:autoLocked', handler)
    }
  },

  onAutomationProgress: (cb: AutomationProgressListener) => {
    const handler = (_e: unknown, payload: AutomationProgressEvent) => cb(payload)
    ipcRenderer.on('automation:progress', handler)
    return () => {
      ipcRenderer.removeListener('automation:progress', handler)
    }
  },

  onAccountHealthUpdated: (cb: (accountId: string) => void) => {
    const handler = (_e: unknown, accountId: string) => cb(accountId)
    ipcRenderer.on('accounts:healthUpdated', handler)
    return () => {
      ipcRenderer.removeListener('accounts:healthUpdated', handler)
    }
  }
}

contextBridge.exposeInMainWorld('vaultApi', vaultApi)
