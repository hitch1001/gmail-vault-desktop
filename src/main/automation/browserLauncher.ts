import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import puppeteer, { type Browser, type Page } from 'puppeteer-core'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface DetectedBrowserInfo {
  executablePath: string
  browserName: string
}

export interface BrowserSessionHandle {
  browser: Browser
  page: Page
  reusedExisting: boolean
  finish: (shouldClose: boolean) => Promise<void>
}

export function parseInviteeEmails(rawInput: string): string[] {
  const parts = (rawInput ?? '')
    .split(/[\s,;，；、]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)

  if (parts.length === 0) {
    throw new Error('请至少输入一个受邀成员的邮箱地址')
  }

  const unique: string[] = []
  const seen = new Set<string>()
  for (const email of parts) {
    if (!EMAIL_REGEX.test(email)) {
      throw new Error(`受邀成员邮箱格式无效: "${email}"`)
    }
    if (!seen.has(email)) {
      seen.add(email)
      unique.push(email)
    }
  }

  if (unique.length > 5) {
    throw new Error('Google 家庭组除管理员外最多邀请 5 名成员，请精简受邀邮箱数量')
  }

  return unique
}

export function buildAccountProfileDir(
  baseProfilesDir: string,
  accountId: string,
  email: string
): string {
  const safeEmail = email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '_')
  const shortId = accountId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'acc'
  return join(baseProfilesDir, `${safeEmail}-${shortId}`)
}

export function detectChromiumExecutable(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  existsFn: (p: string) => boolean = existsSync,
  customPath?: string
): DetectedBrowserInfo | null {
  if (customPath?.trim()) {
    const trimmed = customPath.trim()
    if (existsFn(trimmed)) {
      return { executablePath: trimmed, browserName: '自定义浏览器' }
    }
    throw new Error(`指定的自定义浏览器路径不存在: ${trimmed}`)
  }

  const candidates: DetectedBrowserInfo[] = []

  if (platform === 'darwin') {
    candidates.push(
      {
        executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        browserName: 'Google Chrome'
      },
      {
        executablePath: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        browserName: 'Microsoft Edge'
      },
      {
        executablePath: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
        browserName: 'Brave Browser'
      },
      {
        executablePath: '/Applications/Chromium.app/Contents/MacOS/Chromium',
        browserName: 'Chromium'
      }
    )
  } else if (platform === 'win32') {
    const progFiles = env['PROGRAMFILES'] || 'C:\\Program Files'
    const progFilesX86 = env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)'
    const localAppData = env['LOCALAPPDATA'] || ''

    candidates.push(
      {
        executablePath: `${progFiles}\\Google\\Chrome\\Application\\chrome.exe`,
        browserName: 'Google Chrome'
      },
      {
        executablePath: `${progFilesX86}\\Google\\Chrome\\Application\\chrome.exe`,
        browserName: 'Google Chrome'
      },
      ...(localAppData
        ? [
            {
              executablePath: `${localAppData}\\Google\\Chrome\\Application\\chrome.exe`,
              browserName: 'Google Chrome'
            }
          ]
        : []),
      {
        executablePath: `${progFilesX86}\\Microsoft\\Edge\\Application\\msedge.exe`,
        browserName: 'Microsoft Edge'
      },
      {
        executablePath: `${progFiles}\\Microsoft\\Edge\\Application\\msedge.exe`,
        browserName: 'Microsoft Edge'
      },
      ...(localAppData
        ? [
            {
              executablePath: `${localAppData}\\Microsoft\\Edge\\Application\\msedge.exe`,
              browserName: 'Microsoft Edge'
            }
          ]
        : [])
    )
  } else {
    candidates.push(
      { executablePath: '/usr/bin/google-chrome', browserName: 'Google Chrome' },
      { executablePath: '/usr/bin/google-chrome-stable', browserName: 'Google Chrome' },
      { executablePath: '/usr/bin/microsoft-edge', browserName: 'Microsoft Edge' },
      { executablePath: '/usr/bin/chromium-browser', browserName: 'Chromium' },
      { executablePath: '/usr/bin/chromium', browserName: 'Chromium' }
    )
  }

  for (const item of candidates) {
    if (existsFn(item.executablePath)) {
      return item
    }
  }

  return null
}

async function tryReconnectExistingProfile(profileDir: string): Promise<Browser | null> {
  const activePortFile = join(profileDir, 'DevToolsActivePort')
  if (!existsSync(activePortFile)) {
    return null
  }

  try {
    const lines = readFileSync(activePortFile, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    if (lines.length < 2) return null

    const port = Number(lines[0])
    const wsPath = lines[1]
    if (!port || !wsPath.startsWith('/')) return null

    const wsEndpoint = `ws://127.0.0.1:${port}${wsPath}`
    const browser = await Promise.race([
      puppeteer.connect({ browserWSEndpoint: wsEndpoint, defaultViewport: null }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('reconnect timeout')), 1800)
      )
    ])
    return browser
  } catch {
    try {
      rmSync(activePortFile, { force: true })
    } catch {
      // ignore
    }
    return null
  }
}

function spawnDetachedChromeAndGetWs(
  executablePath: string,
  profileDir: string,
  proxyServer?: string,
  headless?: boolean
): Promise<string> {
  return new Promise((resolve, reject) => {
    mkdirSync(profileDir, { recursive: true })

    const args = [
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-blink-features=AutomationControlled',
      '--window-size=1280,860',
      '--lang=zh-CN'
    ]
    if (headless) {
      args.unshift('--headless=new')
    }
    if (proxyServer?.trim()) {
      args.push(`--proxy-server=${proxyServer.trim()}`)
    }
    args.push('about:blank')

    const child = spawn(executablePath, args, {
      detached: true,
      stdio: ['ignore', 'ignore', 'pipe']
    })

    let stderrBuf = ''
    let settled = false

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true
        child.stderr?.destroy()
        reject(new Error('等待浏览器远程调试端口启动超时 (15s)'))
      }
    }, 15_000)

    child.once('error', (err) => {
      if (!settled) {
        settled = true
        clearTimeout(timeout)
        reject(new Error(`启动浏览器失败: ${err.message}`))
      }
    })

    child.once('exit', (code) => {
      if (!settled) {
        settled = true
        clearTimeout(timeout)
        reject(
          new Error(
            `浏览器进程提前退出 (code=${code})，若该账号浏览器窗口已手动打开请先关闭后再试`
          )
        )
      }
    })

    child.stderr?.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString('utf8')
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s\r\n]+)/)
      if (match && !settled) {
        settled = true
        clearTimeout(timeout)
        child.stderr?.removeAllListeners('data')
        child.stderr?.destroy()
        child.unref()
        resolve(match[1])
      }
    })
  })
}

export async function openAccountBrowserSession(options: {
  executablePath: string
  profileDir: string
  proxyServer?: string
  headless?: boolean
}): Promise<BrowserSessionHandle> {
  let browser = await tryReconnectExistingProfile(options.profileDir)
  let reusedExisting = false

  if (browser) {
    reusedExisting = true
  } else {
    const wsEndpoint = await spawnDetachedChromeAndGetWs(
      options.executablePath,
      options.profileDir,
      options.proxyServer,
      options.headless
    )
    browser = await puppeteer.connect({
      browserWSEndpoint: wsEndpoint,
      defaultViewport: null
    })
  }

  const pages = await browser.pages()
  const page =
    pages.find((p) => p.url() === 'about:blank' || p.url().startsWith('chrome://newtab')) ??
    (await browser.newPage())

  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, 'webdriver', {
      get: () => undefined
    })
  })
  await page.bringToFront()

  return {
    browser,
    page,
    reusedExisting,
    finish: async (shouldClose: boolean) => {
      try {
        if (shouldClose) {
          await browser!.close()
        } else {
          browser!.disconnect()
        }
      } catch {
        // ignore disconnect errors
      }
    }
  }
}
