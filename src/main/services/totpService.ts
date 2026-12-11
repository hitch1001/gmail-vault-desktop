import { createHmac } from 'node:crypto'
import type { TotpTokenResult } from '@shared/types/account'

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export type TotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512'

export interface NormalizedTotpConfig {
  secret: string
  digits: number
  period: number
  algorithm: TotpAlgorithm
}

export class InvalidTotpSecretError extends Error {
  constructor(message = '无效的 2FA Base32 密钥格式') {
    super(message)
    this.name = 'InvalidTotpSecretError'
  }
}

function decodeBase32(cleanSecret: string): Buffer {
  let bits = 0
  let value = 0
  const bytes: number[] = []

  for (let i = 0; i < cleanSecret.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleanSecret[i])
    if (idx === -1) {
      throw new InvalidTotpSecretError(`密钥包含非法 Base32 字符: "${cleanSecret[i]}"`)
    }
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }

  if (bytes.length === 0) {
    throw new InvalidTotpSecretError('2FA 密钥长度过短')
  }

  return Buffer.from(bytes)
}

export function normalizeTotpInput(rawInput: string): NormalizedTotpConfig {
  const trimmed = (rawInput ?? '').trim()
  if (!trimmed) {
    throw new InvalidTotpSecretError('2FA 密钥不能为空')
  }

  let secretCandidate = trimmed
  let digits = 6
  let period = 30
  let algorithm: TotpAlgorithm = 'SHA1'

  if (/^otpauth:\/\//i.test(trimmed)) {
    let parsedUrl: URL
    try {
      parsedUrl = new URL(trimmed)
    } catch {
      throw new InvalidTotpSecretError('无效的 otpauth:// 链接格式')
    }
    const secretParam = parsedUrl.searchParams.get('secret')
    if (!secretParam) {
      throw new InvalidTotpSecretError('otpauth:// 链接缺少 secret 参数')
    }
    secretCandidate = secretParam

    const digitsParam = parsedUrl.searchParams.get('digits')
    if (digitsParam) {
      const parsedDigits = Number(digitsParam)
      if (parsedDigits === 6 || parsedDigits === 8) {
        digits = parsedDigits
      }
    }

    const periodParam = parsedUrl.searchParams.get('period')
    if (periodParam) {
      const parsedPeriod = Number(periodParam)
      if (Number.isInteger(parsedPeriod) && parsedPeriod > 0 && parsedPeriod <= 300) {
        period = parsedPeriod
      }
    }

    const algoParam = parsedUrl.searchParams.get('algorithm')?.toUpperCase()
    if (algoParam === 'SHA1' || algoParam === 'SHA256' || algoParam === 'SHA512') {
      algorithm = algoParam
    }
  }

  const cleanSecret = secretCandidate
    .replace(/[\s\-_]+/g, '')
    .replace(/=+$/g, '')
    .toUpperCase()

  if (!cleanSecret) {
    throw new InvalidTotpSecretError('2FA 密钥不能为空')
  }

  // 验证合法性
  decodeBase32(cleanSecret)

  return {
    secret: cleanSecret,
    digits,
    period,
    algorithm
  }
}

export function generateTotp(rawSecret: string, timestampMs = Date.now()): TotpTokenResult {
  const config = normalizeTotpInput(rawSecret)
  const keyBuf = decodeBase32(config.secret)

  const epochSeconds = Math.floor(timestampMs / 1000)
  const counter = Math.floor(epochSeconds / config.period)

  const counterBuf = Buffer.alloc(8)
  counterBuf.writeBigUInt64BE(BigInt(counter), 0)

  const hmacAlgo = config.algorithm.toLowerCase()
  const digest = createHmac(hmacAlgo, keyBuf).update(counterBuf).digest()

  const offset = digest[digest.length - 1] & 0x0f
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff)

  const code = (binary % 10 ** config.digits).toString().padStart(config.digits, '0')
  const remainingSeconds = config.period - (epochSeconds % config.period)

  return {
    code,
    period: config.period,
    remainingSeconds
  }
}

export function generateBatchTotp(
  secretsByAccountId: Record<string, string>,
  timestampMs = Date.now()
): Record<string, TotpTokenResult> {
  const results: Record<string, TotpTokenResult> = {}
  for (const [accountId, secret] of Object.entries(secretsByAccountId)) {
    if (!secret || !secret.trim()) {
      continue
    }
    try {
      results[accountId] = generateTotp(secret, timestampMs)
    } catch {
      // 忽略个别格式损坏的密钥，保证列表整体渲染不受影响
    }
  }
  return results
}
