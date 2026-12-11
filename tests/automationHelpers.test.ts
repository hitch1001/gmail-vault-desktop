import { describe, expect, it } from 'vitest'
import {
  buildAccountProfileDir,
  detectChromiumExecutable,
  parseInviteeEmails
} from '@main/automation/browserLauncher'
import { executeAccountAutomationFlow } from '@main/automation/workflowOrchestrator'

describe('Automation helpers & workflow orchestrator', () => {
  it('parses, normalizes, deduplicates invitee emails and enforces max 5 limit', () => {
    const emails = parseInviteeEmails(
      ' Member1@Gmail.com, member2@outlook.com\nmember1@gmail.com;  member3@yahoo.com '
    )
    expect(emails).toEqual([
      'member1@gmail.com',
      'member2@outlook.com',
      'member3@yahoo.com'
    ])

    expect(() => parseInviteeEmails('')).toThrow(/至少输入一个/)
    expect(() => parseInviteeEmails('not-an-email')).toThrow(/邮箱格式无效/)
    expect(() =>
      parseInviteeEmails('a1@g.com,a2@g.com,a3@g.com,a4@g.com,a5@g.com,a6@g.com')
    ).toThrow(/最多/)
  })

  it('creates filesystem-safe isolated per-account Chrome profile paths on Windows and macOS', () => {
    const dir = buildAccountProfileDir(
      '/tmp/profiles',
      '12345678-abcd-ef00',
      'Alex.Ops+01@Gmail.com'
    )
    expect(dir).toContain('alex.ops_01_gmail.com-12345678')
    expect(dir).not.toMatch(/[:*?"<>|@+]/)
  })

  it('detects Chrome or Edge executable paths on Windows and macOS accurately', () => {
    const winFound = detectChromiumExecutable(
      'win32',
      {
        PROGRAMFILES: 'C:\\Program Files',
        'PROGRAMFILES(X86)': 'C:\\Program Files (x86)',
        LOCALAPPDATA: 'C:\\Users\\Demo\\AppData\\Local'
      },
      (p) => p === 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
    )
    expect(winFound?.browserName).toContain('Edge')
    expect(winFound?.executablePath).toBe(
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
    )

    const macFound = detectChromiumExecutable(
      'darwin',
      {},
      (p) => p === '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    )
    expect(macFound?.browserName).toBe('Google Chrome')
  })

  it('executes login -> close payments profile -> send family invite in strict order', async () => {
    const callOrder: string[] = []
    const events: string[] = []
    const controller = new AbortController()

    const outcome = await executeAccountAutomationFlow({
      runId: 'run-1',
      account: {
        id: 'acc-1',
        email: 'organizer@gmail.com',
        password: 'SecretPassword!1',
        totpSecret: 'JBSWY3DPEHPK3PXP',
        recoveryEmail: 'rec@outlook.com'
      },
      mode: 'family_invite',
      closePaymentsProfile: true,
      inviteeEmails: ['friend1@gmail.com', 'friend2@gmail.com'],
      signal: controller.signal,
      onProgress: (ev) => events.push(`${ev.stage}:${ev.level}`),
      steps: {
        loginGoogle: async () => {
          callOrder.push('login')
        },
        closePayments: async () => {
          callOrder.push('close_payments')
          return { closedCount: 1, hadProfile: true }
        },
        inviteFamilyMembers: async (emails) => {
          callOrder.push(`invite:${emails.join(',')}`)
          return { invited: emails }
        }
      }
    })

    expect(outcome.success).toBe(true)
    expect(outcome.paymentsClosed).toBe(true)
    expect(outcome.invitedEmails).toEqual(['friend1@gmail.com', 'friend2@gmail.com'])
    expect(callOrder).toEqual([
      'login',
      'close_payments',
      'invite:friend1@gmail.com,friend2@gmail.com'
    ])
    expect(events).toContain('done:success')
  })
})
