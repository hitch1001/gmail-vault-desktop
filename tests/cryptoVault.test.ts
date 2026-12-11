import { describe, expect, it } from 'vitest'
import {
  CryptoVault,
  InvalidMasterPasswordError,
  VaultLockedError,
  type VaultMetaStore
} from '@main/services/cryptoVault'

function createMemoryMetaStore(): VaultMetaStore {
  const map = new Map<string, string>()
  return {
    get: (key) => map.get(key) ?? null,
    set: (key, value) => {
      map.set(key, value)
    },
    delete: (key) => {
      map.delete(key)
    }
  }
}

describe('CryptoVault', () => {
  it('opens unlocked by default without master password and encrypts with random IV', () => {
    const store = createMemoryMetaStore()
    const vault = new CryptoVault(store)
    vault.initialize()

    expect(vault.isMasterPasswordEnabled()).toBe(false)
    expect(vault.isUnlocked()).toBe(true)

    const c1 = vault.encrypt('MySuperSecretPwd!123')
    const c2 = vault.encrypt('MySuperSecretPwd!123')

    expect(c1).not.toBe('MySuperSecretPwd!123')
    expect(c1.startsWith('v1:')).toBe(true)
    expect(c1).not.toBe(c2)
    expect(vault.decrypt(c1)).toBe('MySuperSecretPwd!123')
    expect(vault.decrypt(c2)).toBe('MySuperSecretPwd!123')
    expect(vault.encrypt('')).toBe('')
    expect(vault.decrypt('')).toBe('')
  })

  it('persists DEK across restarts in passwordless mode', () => {
    const store = createMemoryMetaStore()
    const vault1 = new CryptoVault(store)
    vault1.initialize()
    const cipher = vault1.encrypt('refresh-token-xyz')

    const vault2 = new CryptoVault(store)
    vault2.initialize()
    expect(vault2.isUnlocked()).toBe(true)
    expect(vault2.decrypt(cipher)).toBe('refresh-token-xyz')
  })

  it('enables master password, locks memory, blocks wrong password, and unlocks with right password', () => {
    const store = createMemoryMetaStore()
    const vault = new CryptoVault(store)
    vault.initialize()

    const existingCipher = vault.encrypt('2fa-secret-before-lock')
    vault.enableMasterPassword('MasterPass#2026')

    expect(vault.isMasterPasswordEnabled()).toBe(true)
    expect(vault.isUnlocked()).toBe(true)
    expect(vault.decrypt(existingCipher)).toBe('2fa-secret-before-lock')

    vault.lock()
    expect(vault.isUnlocked()).toBe(false)
    expect(() => vault.decrypt(existingCipher)).toThrow(VaultLockedError)
    expect(() => vault.encrypt('anything')).toThrow(VaultLockedError)

    expect(() => vault.unlock('WrongPassword')).toThrow(InvalidMasterPasswordError)
    expect(vault.isUnlocked()).toBe(false)

    vault.unlock('MasterPass#2026')
    expect(vault.isUnlocked()).toBe(true)
    expect(vault.decrypt(existingCipher)).toBe('2fa-secret-before-lock')
  })

  it('starts in locked state on restart when master password is enabled', () => {
    const store = createMemoryMetaStore()
    const vault1 = new CryptoVault(store)
    vault1.initialize()
    const cipher = vault1.encrypt('app-password-16chars')
    vault1.enableMasterPassword('CorrectHorseBattery')

    const vault2 = new CryptoVault(store)
    vault2.initialize()
    expect(vault2.isMasterPasswordEnabled()).toBe(true)
    expect(vault2.isUnlocked()).toBe(false)
    expect(() => vault2.decrypt(cipher)).toThrow(VaultLockedError)

    vault2.unlock('CorrectHorseBattery')
    expect(vault2.decrypt(cipher)).toBe('app-password-16chars')
  })

  it('changes and disables master password while preserving all encrypted data', () => {
    const store = createMemoryMetaStore()
    const vault = new CryptoVault(store)
    vault.initialize()
    const cipher = vault.encrypt('keep-me-safe')

    vault.enableMasterPassword('OldPass123')
    expect(() => vault.changeMasterPassword('BadOldPass', 'NewPass456')).toThrow(
      InvalidMasterPasswordError
    )

    vault.changeMasterPassword('OldPass123', 'NewPass456')
    vault.lock()
    expect(() => vault.unlock('OldPass123')).toThrow(InvalidMasterPasswordError)
    vault.unlock('NewPass456')
    expect(vault.decrypt(cipher)).toBe('keep-me-safe')

    vault.disableMasterPassword('NewPass456')
    expect(vault.isMasterPasswordEnabled()).toBe(false)

    const restarted = new CryptoVault(store)
    restarted.initialize()
    expect(restarted.isUnlocked()).toBe(true)
    expect(restarted.decrypt(cipher)).toBe('keep-me-safe')
  })
})
