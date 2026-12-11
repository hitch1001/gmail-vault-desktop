import { describe, expect, it } from 'vitest'
import {
  InvalidTotpSecretError,
  generateBatchTotp,
  generateTotp,
  normalizeTotpInput
} from '@main/services/totpService'

describe('TotpService', () => {
  // RFC 6238 ASCII "12345678901234567890" => Base32 "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
  const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'

  it('computes accurate RFC 6238 6-digit codes and remaining seconds', () => {
    const res59 = generateTotp(RFC_SECRET, 59_000)
    expect(res59.code).toBe('287082')
    expect(res59.period).toBe(30)
    expect(res59.remainingSeconds).toBe(1)

    const res109 = generateTotp(RFC_SECRET, 1_111_111_109_000)
    expect(res109.code).toBe('081804')
    expect(res109.remainingSeconds).toBe(1)

    const res111 = generateTotp(RFC_SECRET, 1_111_111_111_000)
    expect(res111.code).toBe('050471')
    expect(res111.remainingSeconds).toBe(29)

    const resExactBoundary = generateTotp(RFC_SECRET, 60_000)
    expect(resExactBoundary.remainingSeconds).toBe(30)
  })

  it('normalizes messy Base32 strings with spaces, hyphens, and lowercase letters', () => {
    const parsed = normalizeTotpInput('  jbsw y3dp-ehpk 3pxp==  ')
    expect(parsed.secret).toBe('JBSWY3DPEHPK3PXP')
    expect(parsed.digits).toBe(6)
    expect(parsed.period).toBe(30)

    const token = generateTotp('jbsw y3dp-ehpk 3pxp', 1_700_000_000_000)
    expect(token.code).toMatch(/^\d{6}$/)
  })

  it('parses otpauth:// URIs exported from Google Authenticator or 2FA setups', () => {
    const uri =
      'otpauth://totp/Google:demo%40gmail.com?secret=JBSWY3DPEHPK3PXP&issuer=Google&algorithm=SHA1&digits=6&period=30'
    const parsed = normalizeTotpInput(uri)
    expect(parsed.secret).toBe('JBSWY3DPEHPK3PXP')
    expect(parsed.digits).toBe(6)
    expect(parsed.period).toBe(30)

    const fromUri = generateTotp(uri, 1_700_000_000_000)
    const fromRaw = generateTotp('JBSWY3DPEHPK3PXP', 1_700_000_000_000)
    expect(fromUri.code).toBe(fromRaw.code)
  })

  it('rejects empty or invalid Base32 characters', () => {
    expect(() => normalizeTotpInput('')).toThrow(InvalidTotpSecretError)
    expect(() => normalizeTotpInput('1890INVALID!')).toThrow(InvalidTotpSecretError)
  })

  it('generates batch TOTP tokens while skipping empty or malformed entries safely', () => {
    const batch = generateBatchTotp(
      {
        acc1: RFC_SECRET,
        acc2: 'bad_secret_0189',
        acc3: ''
      },
      59_000
    )

    expect(batch.acc1?.code).toBe('287082')
    expect(batch.acc2).toBeUndefined()
    expect(batch.acc3).toBeUndefined()
  })
})
