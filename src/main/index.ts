import { dirname, join } from 'node:path'
import { app, BrowserWindow, Menu, shell } from 'electron'
import { VaultDatabase } from './db/database'
import { resolveDbFilePath } from './db/resolveDbPath'
import { AccountRepository } from './db/accountRepository'
import { CryptoVault } from './services/cryptoVault'
import { ImportExportService } from './services/importExportService'
import {
  GoogleAutomationService,
  resolveProfilesRootDir
} from './automation/googleAutomationService'
import { VaultIpcController } from './ipc/ipcHandlers'

let vaultDb: VaultDatabase | null = null
let ipcController: VaultIpcController | null = null

function createMainWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 1020,
    minHeight: 660,
    show: false,
    autoHideMenuBar: true,
    title: 'Gmail 邮箱管家',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 16, y: 16 } : undefined,
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

app.whenReady().then(async () => {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null)
  }
  const dbPath = resolveDbFilePath({
    isPackaged: app.isPackaged,
    platform: process.platform,
    exePath: app.getPath('exe'),
    resourcesPath: process.resourcesPath,
    userDataDir: app.getPath('userData'),
    appDataDir: app.getPath('appData')
  })
  vaultDb = await VaultDatabase.open(dbPath)

  const cryptoVault = new CryptoVault(vaultDb.createMetaStore())
  cryptoVault.initialize()

  const accountRepo = new AccountRepository(vaultDb, cryptoVault)
  const importExportSvc = new ImportExportService(vaultDb, accountRepo)
  const automationSvc = new GoogleAutomationService(
    accountRepo,
    resolveProfilesRootDir(dirname(dbPath))
  )

  ipcController = new VaultIpcController(
    vaultDb,
    cryptoVault,
    accountRepo,
    importExportSvc,
    automationSvc
  )
  ipcController.register()

  createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  ipcController?.dispose()
  vaultDb?.close()
})
