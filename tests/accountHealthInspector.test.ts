import { describe, expect, it } from 'vitest'
import {
  evaluateAntigravityEligibility,
  parseFamilyPageSnapshot,
  parseGoogleTosCountry
} from '@main/automation/accountHealthInspector'

describe('accountHealthInspector - pure parsers for Antigravity & Family Group', () => {
  it('extracts Google Terms of Service country association in Chinese and English', () => {
    expect(
      parseGoogleTosCountry('Google 服务条款\n生效日期：2024年5月22日\n国家/地区版本：美国\n本服务条款反映...')
    ).toBe('美国')

    expect(
      parseGoogleTosCountry('Google Terms of Service\nCountry version: United States\nWelcome...')
    ).toBe('United States')

    expect(
      parseGoogleTosCountry('服務條款\n國家/地區版本：香港\n歡迎使用...')
    ).toBe('香港')
  })

  it('evaluates Antigravity eligibility accurately from ToS country, age check, and AI access signals', () => {
    const usOk = evaluateAntigravityEligibility({
      tosCountry: '美国',
      geminiUrl: 'https://gemini.google.com/app',
      geminiBodyText: '你好，我是 Gemini，有什么可以帮你的？',
      hasAgePrompt: false
    })
    expect(usOk.status).toBe('eligible')
    expect(usOk.detail).toContain('美国')

    const hkBlocked = evaluateAntigravityEligibility({
      tosCountry: '中国香港',
      geminiUrl: 'https://gemini.google.com/app',
      geminiBodyText: '目前不支持你所在的地区',
      hasAgePrompt: false
    })
    expect(hkBlocked.status).toBe('ineligible')
    expect(hkBlocked.detail).toContain('地区受限')

    const ageBlocked = evaluateAntigravityEligibility({
      tosCountry: 'United States',
      geminiUrl: 'https://myaccount.google.com/age-verification',
      geminiBodyText: 'Verify your age to access this feature',
      hasAgePrompt: true
    })
    expect(ageBlocked.status).toBe('ineligible')
    expect(ageBlocked.detail).toContain('年龄')
  })

  it('parses Google Family Group status, role, and member counts accurately', () => {
    // 1. 未加入家庭组
    const noFamily = parseFamilyPageSnapshot({
      url: 'https://myaccount.google.com/family/create?hl=zh-CN',
      bodyText: '创建家庭群组\n最多可与 5 位亲友共享 Google 服务\n创建家庭群组',
      memberLinkCount: 0,
      pendingInviteLinkCount: 0
    })
    expect(noFamily.familyStatus).toBe('none')
    expect(noFamily.memberCount).toBe(0)

    // 2. 家庭群组管理员 (已加入 3 人 + 1 个待接受邀请)
    const managerSnap = parseFamilyPageSnapshot({
      url: 'https://myaccount.google.com/family/details?hl=zh-CN',
      bodyText:
        '您的家庭群组\nAlex (您)\n家庭群组管理员\nBob\n成员\nCarol\n成员\ndave@gmail.com\n已发送邀请\n邀请家庭成员\n还可以邀请 2 人\n删除家庭群组',
      memberLinkCount: 2, // 除自己外的 2 个成员详情链接
      pendingInviteLinkCount: 1
    })
    expect(managerSnap.familyStatus).toBe('manager')
    expect(managerSnap.memberCount).toBe(3)
    expect(managerSnap.invitedCount).toBe(1)

    // 3. 普通家庭成员
    const memberSnap = parseFamilyPageSnapshot({
      url: 'https://myaccount.google.com/family/details?hl=zh-CN',
      bodyText: '您的家庭群组\nBoss\n家庭群组管理员\nMe (您)\n成员\n退出家庭群组',
      memberLinkCount: 1,
      pendingInviteLinkCount: 0
    })
    expect(memberSnap.familyStatus).toBe('member')
    expect(memberSnap.memberCount).toBe(2)
  })
})
