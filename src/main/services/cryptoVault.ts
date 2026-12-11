import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'

export interface VaultMetaStore {
  get(key: string): string | null
  set(key: string, value: string): void
  delete(key: string): void
}

export interface OsKeyProtector {
  protect(dek: Buffer): string
  unprotect(wrapped: string): Buffer
}

export class VaultLockedError extends Error {
  constructor(message = '保险库已锁定，请先输入主密码解锁') {
    super(message)
    this.name = 'VaultLockedError'
  }
}

export class InvalidMasterPasswordError extends Error {
  constructor(message = '主密码错误，请重试') {
    super(message)
    this.name = 'InvalidMasterPasswordError'
  }
}

const META_MASTER_ENABLED = 'master_password_enabled'
const META_DEK_OS_WRAPPED = 'dek_os_wrapped'
const META_OS_FALLBACK_KEY = 'os_fallback_key'
const META_PW_SALT = 'pw_salt'
const META_DEK_PW_WRAPPED = 'dek_pw_wrapped'

function aesGcmEncrypt(plainBuf: Buffer, key32: Buffer): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key32, iv)
  const encrypted = Buffer.concat([cipher.update(plainBuf), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`
}

function aesGcmDecrypt(payload: string, key32: Buffer): Buffer {
  const parts = payload.split(':')
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('不支持的密文格式')
  }
  const iv = Buffer.from(parts[1], 'base64')
  const authTag = Buffer.from(parts[2], 'base64')
  const ciphertext = Buffer.from(parts[3], 'base64')

  const decipher = createDecipheriv('aes-256-gcm', key32, iv)
  decipher.setAuthTag(authTag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()])
}

function deriveKek(masterPassword: string, salt: Buffer): Buffer {
  return scryptSync(masterPassword, salt, 32, { N: 16384, r: 8, p: 1 })
}

function createFallbackProtector(metaStore: VaultMetaStore): OsKeyProtector {
  const getOrCreateFallbackKey = (): Buffer => {
    const existing = metaStore.get(META_OS_FALLBACK_KEY)
    if (existing) {
      return Buffer.from(existing, 'base64')
    }
    const key = randomBytes(32)
    metaStore.set(META_OS_FALLBACK_KEY, key.toString('base64'))
    return key
  }

  return {
    protect(dek: Buffer): string {
      return aesGcmEncrypt(dek, getOrCreateFallbackKey())
    },
    unprotect(wrapped: string): Buffer {
      return aesGcmDecrypt(wrapped, getOrCreateFallbackKey())
    }
  }
}

export class CryptoVault {
  private dek: Buffer | null = null
  private readonly protector: OsKeyProtector

  constructor(
    private readonly metaStore: VaultMetaStore,
    osProtector?: OsKeyProtector
  ) {
    this.protector = osProtector ?? createFallbackProtector(metaStore)
  }

  initialize(): void {
    const masterEnabled = this.metaStore.get(META_MASTER_ENABLED)
    if (masterEnabled === '1') {
      this.clearDekMemory()
      return
    }

    const osWrapped = this.metaStore.get(META_DEK_OS_WRAPPED)
    if (osWrapped) {
      this.dek = Buffer.from(this.protector.unprotect(osWrapped))
      return
    }

    // 首次初始化：生成 256-bit DEK 并默认无主密码保护落盘
    const freshDek = randomBytes(32)
    this.metaStore.set(META_MASTER_ENABLED, '0')
    this.metaStore.set(META_DEK_OS_WRAPPED, this.protector.protect(freshDek))
    this.dek = freshDek
  }

  isMasterPasswordEnabled(): boolean {
    return this.metaStore.get(META_MASTER_ENABLED) === '1'
  }

  isUnlocked(): boolean {
    return this.dek !== null
  }

  lock(): void {
    if (!this.isMasterPasswordEnabled()) {
      return
    }
    this.clearDekMemory()
  }

  unlock(masterPassword: string): void {
    if (!this.isMasterPasswordEnabled()) {
      if (!this.dek) {
        this.initialize()
      }
      return
    }

    const unwrapped = this.unwrapDekWithPassword(masterPassword)
    this.clearDekMemory()
    this.dek = unwrapped
  }

  enableMasterPassword(masterPassword: string): void {
    this.validateNewPassword(masterPassword)
    const activeDek = this.requireDek()

    const salt = randomBytes(16)
    const kek = deriveKek(masterPassword, salt)
    const wrappedDek = aesGcmEncrypt(activeDek, kek)

    this.metaStore.set(META_PW_SALT, salt.toString('base64'))
    this.metaStore.set(META_DEK_PW_WRAPPED, wrappedDek)
    this.metaStore.set(META_MASTER_ENABLED, '1')
    this.metaStore.delete(META_DEK_OS_WRAPPED)
  }

  changeMasterPassword(currentPassword: string, newPassword: string): void {
    this.validateNewPassword(newPassword)
    const verifiedDek = this.unwrapDekWithPassword(currentPassword)

    const newSalt = randomBytes(16)
    const newKek = deriveKek(newPassword, newSalt)
    const newWrapped = aesGcmEncrypt(verifiedDek, newKek)

    this.metaStore.set(META_PW_SALT, newSalt.toString('base64'))
    this.metaStore.set(META_DEK_PW_WRAPPED, newWrapped)
    this.clearDekMemory()
    this.dek = verifiedDek
  }

  disableMasterPassword(currentPassword: string): void {
    const verifiedDek = this.unwrapDekWithPassword(currentPassword)

    this.metaStore.set(META_DEK_OS_WRAPPED, this.protector.protect(verifiedDek))
    this.metaStore.set(META_MASTER_ENABLED, '0')
    this.metaStore.delete(META_PW_SALT)
    this.metaStore.delete(META_DEK_PW_WRAPPED)

    this.clearDekMemory()
    this.dek = verifiedDek
  }

  encrypt(plaintext: string): string {
    const activeDek = this.requireDek()
    if (!plaintext) {
      return ''
    }
    return aesGcmEncrypt(Buffer.from(plaintext, 'utf8'), activeDek)
  }

  decrypt(ciphertext: string): string {
    const activeDek = this.requireDek()
    if (!ciphertext) {
      return ''
    }
    return aesGcmDecrypt(ciphertext, activeDek).toString('utf8')
  }

  private unwrapDekWithPassword(masterPassword: string): Buffer {
    const saltB64 = this.metaStore.get(META_PW_SALT)
    const wrapped = this.metaStore.get(META_DEK_PW_WRAPPED)
    if (!saltB64 || !wrapped) {
      throw new InvalidMasterPasswordError('未找到主密码密钥元数据')
    }

    const salt = Buffer.from(saltB64, 'base64')
    const kek = deriveKek(masterPassword, salt)
    try {
      return aesGcmDecrypt(wrapped, kek)
    } catch {
      throw new InvalidMasterPasswordError()
    }
  }

  private validateNewPassword(password: string): void {
    if (!password || password.trim().length < 4) {
      throw new Error('主密码长度至少需要 4 个字符')
    }
  }

  private requireDek(): Buffer {
    if (!this.dek) {
      throw new VaultLockedError()
    }
    return this.dek
  }

  private clearDekMemory(): void {
    if (this.dek) {
      this.dek.fill(0)
      this.dek = null
    }
  }
}
