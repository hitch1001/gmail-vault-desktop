import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resolveDbFilePath } from '@main/db/resolveDbPath'

describe('resolveDbFilePath - portable and cross-device data loading', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'gmail-dbpath-test-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('prefers portable data/gmail-vault.sqlite next to Windows exe when present', () => {
    const exeDir = join(root, 'GmailVault-win')
    const portableDataDir = join(exeDir, 'data')
    mkdirSync(portableDataDir, { recursive: true })
    const portableDb = join(portableDataDir, 'gmail-vault.sqlite')
    writeFileSync(portableDb, 'PORTABLE_DB_BYTES')

    const resolved = resolveDbFilePath({
      isPackaged: true,
      platform: 'win32',
      exePath: join(exeDir, 'GmailVault.exe'),
      resourcesPath: join(exeDir, 'resources'),
      userDataDir: join(root, 'appdata', 'Gmail 邮箱管家'),
      appDataDir: join(root, 'appdata')
    })

    expect(resolved).toBe(portableDb)
  })

  it('seeds userData database from bundled seed-data/gmail-vault.sqlite on first launch on a new machine', () => {
    const resourcesDir = join(root, 'resources')
    const seedDir = join(resourcesDir, 'seed-data')
    mkdirSync(seedDir, { recursive: true })
    writeFileSync(join(seedDir, 'gmail-vault.sqlite'), 'SEEDED_24_ACCOUNTS')

    const userDataDir = join(root, 'appdata', 'Gmail 邮箱管家')

    const resolved = resolveDbFilePath({
      isPackaged: true,
      platform: 'darwin',
      exePath: '/Applications/Gmail 邮箱管家.app/Contents/MacOS/Gmail 邮箱管家',
      resourcesPath: resourcesDir,
      userDataDir,
      appDataDir: join(root, 'appdata')
    })

    expect(resolved).toBe(join(userDataDir, 'gmail-vault.sqlite'))
    expect(existsSync(resolved)).toBe(true)
    expect(readFileSync(resolved, 'utf8')).toBe('SEEDED_24_ACCOUNTS')
  })

  it('migrates legacy dev gmail-vault-desktop database into packaged userData when no userData db exists', () => {
    const appDataDir = join(root, 'appdata')
    const legacyDir = join(appDataDir, 'gmail-vault-desktop')
    mkdirSync(legacyDir, { recursive: true })
    writeFileSync(join(legacyDir, 'gmail-vault.sqlite'), 'LEGACY_DEV_DB')

    const userDataDir = join(appDataDir, 'Gmail 邮箱管家')

    const resolved = resolveDbFilePath({
      isPackaged: true,
      platform: 'darwin',
      exePath: '/Applications/Gmail 邮箱管家.app/Contents/MacOS/Gmail 邮箱管家',
      resourcesPath: join(root, 'resources'),
      userDataDir,
      appDataDir
    })

    expect(resolved).toBe(join(userDataDir, 'gmail-vault.sqlite'))
    expect(readFileSync(resolved, 'utf8')).toBe('LEGACY_DEV_DB')
  })
})
