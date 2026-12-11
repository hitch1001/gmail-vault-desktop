import { describe, expect, it } from 'vitest'
import { parseCopiedAccountText } from '@main/services/accountParser'

describe('accountParser - smart copied account recognition', () => {
  it('parses --- delimiter with null placeholder and trailing -- in 2FA secret', () => {
    const raw =
      'demo.sample01@gmail.com---DemoPass2721---null---JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP--'

    const res = parseCopiedAccountText(raw)
    expect(res.recognized).toBe(true)
    expect(res.accounts).toHaveLength(1)
    expect(res.accounts[0]).toMatchObject({
      email: 'demo.sample01@gmail.com',
      password: 'DemoPass2721',
      recoveryEmail: '',
      totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
    })
  })

  it('parses ----, |, :, space, and 3-column email+password+totp strings', () => {
    const threeCol = 'demo.user@gmail.com---Pass9988---JBSWY3DPEHPK3PXP'
    const r1 = parseCopiedAccountText(threeCol)
    expect(r1.recognized).toBe(true)
    expect(r1.accounts[0]).toMatchObject({
      email: 'demo.user@gmail.com',
      password: 'Pass9988',
      recoveryEmail: '',
      totpSecret: 'JBSWY3DPEHPK3PXP'
    })

    const withOauth =
      'oauth.acc@gmail.com----Pwd12345----aux@outlook.com----12345.apps.googleusercontent.com----1//0gRefreshTokenVal'
    const r2 = parseCopiedAccountText(withOauth)
    expect(r2.recognized).toBe(true)
    expect(r2.accounts[0]).toMatchObject({
      email: 'oauth.acc@gmail.com',
      password: 'Pwd12345',
      recoveryEmail: 'aux@outlook.com',
      oauthClientId: '12345.apps.googleusercontent.com',
      oauthRefreshToken: '1//0gRefreshTokenVal'
    })
  })

  it('parses multi-line key-value labeled account text copied from chat', () => {
    const chatBlock = `
      邮箱：demo.sample01@gmail.com
      密码: DemoPass2721
      辅助邮箱：null
      2FA密钥：JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP--
    `
    const res = parseCopiedAccountText(chatBlock)
    expect(res.recognized).toBe(true)
    expect(res.accounts).toHaveLength(1)
    expect(res.accounts[0]).toMatchObject({
      email: 'demo.sample01@gmail.com',
      password: 'DemoPass2721',
      recoveryEmail: '',
      totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
    })
  })

  it('parses multiple copied account lines in batch and ignores unrelated clipboard text', () => {
    const multi = [
      'demo.sample01@gmail.com---DemoPass2721---null---JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP--',
      'second.acc@gmail.com---secPass88---rec2@hotmail.com---JBSWY3DPEHPK3PXP'
    ].join('\n')

    const res = parseCopiedAccountText(multi)
    expect(res.recognized).toBe(true)
    expect(res.accounts).toHaveLength(2)
    expect(res.accounts[1].recoveryEmail).toBe('rec2@hotmail.com')

    const unrelated = parseCopiedAccountText('just some random text without any email address')
    expect(unrelated.recognized).toBe(false)
    expect(unrelated.accounts).toHaveLength(0)
  })
})
