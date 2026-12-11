import type { ElementHandle, Frame, Page } from 'puppeteer-core'
import { throwIfAborted } from './workflowOrchestrator'

export async function cancellableSleep(ms: number, signal: AbortSignal): Promise<void> {
  throwIfAborted(signal)
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      try {
        throwIfAborted(signal)
      } catch (e) {
        reject(e)
      }
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export function getAllFrames(page: Page): Frame[] {
  const main = page.mainFrame()
  const others = page.frames().filter((f) => f !== main && !f.isDetached())
  return [main, ...others]
}

export async function findVisibleInputAcrossFrames(
  page: Page,
  selectors: string[]
): Promise<{ frame: Frame; handle: ElementHandle<Element> } | null> {
  for (const frame of getAllFrames(page)) {
    for (const sel of selectors) {
      try {
        const handles = await frame.$$(sel)
        for (const handle of handles) {
          const isVisible = await handle.evaluate((el) => {
            const htmlEl = el as HTMLElement
            const inputEl = el as HTMLInputElement
            if (inputEl.disabled || inputEl.readOnly) return false
            const style = window.getComputedStyle(htmlEl)
            if (
              style.display === 'none' ||
              style.visibility === 'hidden' ||
              Number(style.opacity) === 0
            ) {
              return false
            }
            const rect = htmlEl.getBoundingClientRect()
            return rect.width > 8 && rect.height > 8
          })
          if (isVisible) {
            return { frame, handle }
          }
          await handle.dispose()
        }
      } catch {
        // frame navigated mid-query, skip
      }
    }
  }
  return null
}

export async function typeIntoInputCleanly(
  page: Page,
  handle: ElementHandle<Element>,
  text: string
): Promise<void> {
  await handle.evaluate((el) => {
    const input = el as HTMLInputElement
    input.scrollIntoView({ block: 'center', inline: 'center' })
    input.focus()
    input.value = ''
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await handle.click({ clickCount: 3 }).catch(() => {})
  await page.keyboard.press('Backspace').catch(() => {})
  await handle.type(text, { delay: 22 })
}

export async function clickMatchingTextAcrossFrames(
  page: Page,
  patterns: RegExp[],
  options: {
    candidateSelector?: string
    exactMaxLen?: number
  } = {}
): Promise<boolean> {
  const selector =
    options.candidateSelector ??
    'button, [role="button"], [role="link"], [role="option"], [role="menuitem"], a, input[type="submit"], [data-challengetype]'
  const maxLen = options.exactMaxLen ?? 80
  const patternSources = patterns.map((p) => ({ source: p.source, flags: p.flags }))

  for (const frame of getAllFrames(page)) {
    try {
      const clicked = await frame.evaluate(
        (sel, regexDefs, limitLen) => {
          const compiled = regexDefs.map((d) => new RegExp(d.source, d.flags))
          const nodes = Array.from(document.querySelectorAll(sel)) as HTMLElement[]

          for (const el of nodes) {
            if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') {
              continue
            }
            const style = window.getComputedStyle(el)
            if (
              style.display === 'none' ||
              style.visibility === 'hidden' ||
              Number(style.opacity) === 0
            ) {
              continue
            }
            const rect = el.getBoundingClientRect()
            if (rect.width < 6 || rect.height < 6) continue

            const text = (
              el.innerText ||
              el.textContent ||
              el.getAttribute('aria-label') ||
              (el as HTMLInputElement).value ||
              ''
            )
              .replace(/\s+/g, ' ')
              .trim()

            if (!text || text.length > limitLen) continue

            if (compiled.some((re) => re.test(text))) {
              el.scrollIntoView({ block: 'center', inline: 'center' })
              el.click()
              return true
            }
          }
          return false
        },
        selector,
        patternSources,
        maxLen
      )

      if (clicked) {
        return true
      }
    } catch {
      // frame detached mid-eval
    }
  }
  return false
}

export async function collectVisibleTextAcrossFrames(page: Page): Promise<string> {
  const chunks: string[] = []
  for (const frame of getAllFrames(page)) {
    try {
      const txt = await frame.evaluate(() => document.body?.innerText ?? '')
      if (txt) chunks.push(txt)
    } catch {
      // ignore detached frame
    }
  }
  return chunks.join('\n')
}

export async function scrollAllFramesToBottom(page: Page): Promise<void> {
  for (const frame of getAllFrames(page)) {
    try {
      await frame.evaluate(() => {
        window.scrollTo(0, document.body.scrollHeight)
        const scrollables = Array.from(document.querySelectorAll('div, main, section'))
        for (const el of scrollables) {
          if (el.scrollHeight > el.clientHeight + 40) {
            el.scrollTop = el.scrollHeight
          }
        }
      })
    } catch {
      // ignore
    }
  }
}
