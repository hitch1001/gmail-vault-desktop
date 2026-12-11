import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  CheckCircle2,
  Chrome,
  Loader2,
  Play,
  Square,
  X
} from 'lucide-react'
import type { AccountListItem } from '@shared/types/account'
import type {
  AutomationProgressEvent,
  HealthCheckBatchResult
} from '@shared/types/automation'
import { extractErrorMessage } from '../utils/format'

interface HealthCheckModalProps {
  open: boolean
  allFilteredAccounts: AccountListItem[]
  preselectedAccounts: AccountListItem[] | null
  onClose: () => void
  onFinished: () => Promise<void>
  notify: (msg: string) => void
}

const STAGE_LABELS: Record<AutomationProgressEvent['stage'], string> = {
  launch_browser: '启动环境',
  google_login: '登录检测',
  close_payments: '支付检测',
  family_invite: '家庭组',
  check_antigravity: 'Antigravity',
  check_family: '家庭组成员',
  done: '检测结果'
}

export function HealthCheckModal({
  open,
  allFilteredAccounts,
  preselectedAccounts,
  onClose,
  onFinished,
  notify
}: HealthCheckModalProps) {
  const [scope, setScope] = useState<'preselected' | 'unchecked' | 'all'>('all')
  const [headless, setHeadless] = useState(false)
  const [autoCloseBrowser, setAutoCloseBrowser] = useState(true)
  const [proxyServer, setProxyServer] = useState(
    () => localStorage.getItem('gmail_vault_proxy') ?? ''
  )

  const [browserDetect, setBrowserDetect] = useState<{
    found: boolean
    browserName?: string
  } | null>(null)

  const [running, setRunning] = useState(false)
  const [logs, setLogs] = useState<AutomationProgressEvent[]>([])
  const [result, setResult] = useState<HealthCheckBatchResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const logEndRef = useRef<HTMLDivElement>(null)

  const uncheckedAccounts = useMemo(
    () => allFilteredAccounts.filter((a) => a.loginStatus === 'unknown'),
    [allFilteredAccounts]
  )

  useEffect(() => {
    if (!open) return
    if (preselectedAccounts && preselectedAccounts.length > 0) {
      setScope('preselected')
    } else if (uncheckedAccounts.length > 0) {
      setScope('unchecked')
    } else {
      setScope('all')
    }
    setLogs([])
    setResult(null)
    setError(null)
    window.vaultApi.detectLocalBrowser().then(setBrowserDetect)
  }, [open, preselectedAccounts, uncheckedAccounts.length])

  useEffect(() => {
    if (!open) return
    const unsub = window.vaultApi.onAutomationProgress((ev) => {
      setLogs((prev) => [...prev, ev])
    })
    return unsub
  }, [open])

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [logs])

  if (!open) return null

  const activeTargets =
    scope === 'preselected' && preselectedAccounts
      ? preselectedAccounts
      : scope === 'unchecked'
        ? uncheckedAccounts
        : allFilteredAccounts

  const handleStart = async () => {
    if (activeTargets.length === 0) {
      setError('当前检测范围内没有可检测的账号')
      return
    }
    localStorage.setItem('gmail_vault_proxy', proxyServer)
    setRunning(true)
    setError(null)
    setResult(null)
    setLogs([])

    try {
      const res = await window.vaultApi.startHealthCheck({
        accountIds: activeTargets.map((a) => a.id),
        proxyServer: proxyServer.trim() || undefined,
        headless,
        autoCloseBrowser
      })
      setResult(res)
      await onFinished()

      const okLogin = res.outcomes.filter((o) => o.loginStatus === 'ok').length
      const okAgy = res.outcomes.filter((o) => o.antigravityStatus === 'eligible').length
      notify(`巡检完成：正常登录 ${okLogin} 个，Antigravity 可用 ${okAgy} 个`)
    } catch (err) {
      setError(extractErrorMessage(err))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-6 backdrop-blur-[1px]">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* 头部 */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Google 账号一键主动检测中心
              </h2>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                <span>自动校验：正常登录 · Antigravity 可用资格 · 家庭组身份及成员数</span>
                {browserDetect && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      browserDetect.found
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    <Chrome className="h-3 w-3" />
                    {browserDetect.found
                      ? browserDetect.browserName
                      : '未检测到浏览器'}
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={running}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 主体 */}
        <div className="flex-1 space-y-4 overflow-y-auto p-6 text-xs">
          {/* 检测范围 */}
          <div>
            <label className="mb-1.5 block font-semibold text-slate-700">
              选择本次一键检测账号范围
            </label>
            <div className="grid grid-cols-3 gap-2">
              {preselectedAccounts && preselectedAccounts.length > 0 && (
                <button
                  type="button"
                  disabled={running}
                  onClick={() => setScope('preselected')}
                  className={`rounded-xl border py-2.5 px-3 text-center font-medium transition cursor-pointer ${
                    scope === 'preselected'
                      ? 'border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-600'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  指定/已勾选账号 ({preselectedAccounts.length})
                </button>
              )}

              <button
                type="button"
                disabled={running}
                onClick={() => setScope('unchecked')}
                className={`rounded-xl border py-2.5 px-3 text-center font-medium transition cursor-pointer ${
                  scope === 'unchecked'
                    ? 'border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-600'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                仅未检测账号 ({uncheckedAccounts.length})
              </button>

              <button
                type="button"
                disabled={running}
                onClick={() => setScope('all')}
                className={`rounded-xl border py-2.5 px-3 text-center font-medium transition cursor-pointer ${
                  scope === 'all'
                    ? 'border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-600'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                当前视图全部账号 ({allFilteredAccounts.length})
              </button>
            </div>
          </div>

          {/* 运行方式与代理设置 */}
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="col-span-2">
              <label className="mb-1 block font-medium text-slate-600">
                浏览器代理服务器 (可选，留空走系统当前网络/全局代理)
              </label>
              <input
                type="text"
                disabled={running}
                value={proxyServer}
                onChange={(e) => setProxyServer(e.target.value)}
                placeholder="如 http://127.0.0.1:7890 或 socks5://..."
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs outline-none focus:border-blue-500"
              />
            </div>

            <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={running}
                checked={autoCloseBrowser}
                onChange={(e) => setAutoCloseBrowser(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
              />
              <span>单号检测完毕自动关闭浏览器窗口 (推荐)</span>
            </label>

            <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={running}
                checked={headless}
                onChange={(e) => setHeadless(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
              />
              <span>后台无头静默运行 (不弹出可见窗口)</span>
            </label>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-medium text-rose-700">
              {error}
            </div>
          )}

          {/* 实时日志 */}
          {(logs.length > 0 || running) && (
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950 text-slate-200">
              <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3.5 py-2 text-[11px]">
                <span className="font-semibold text-slate-300">
                  主动巡检实时进度（每测完一个号列表会自动实时刷新）
                </span>
                {running && (
                  <span className="inline-flex items-center gap-1.5 text-emerald-400">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    巡检进行中...
                  </span>
                )}
              </div>
              <div className="max-h-52 space-y-1.5 overflow-y-auto p-3 font-mono text-[11px]">
                {logs.map((item, idx) => {
                  const timeStr = new Date(item.timestamp).toLocaleTimeString('zh-CN', {
                    hour12: false
                  })
                  const colorClass =
                    item.level === 'error'
                      ? 'text-rose-400'
                      : item.level === 'warning'
                        ? 'text-amber-300'
                        : item.level === 'success'
                          ? 'text-emerald-400'
                          : 'text-slate-300'

                  return (
                    <div key={idx} className={`leading-relaxed ${colorClass}`}>
                      <span className="text-slate-500">[{timeStr}]</span>{' '}
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {STAGE_LABELS[item.stage]}
                      </span>{' '}
                      <span className="text-slate-400">({item.accountEmail})</span>{' '}
                      <span>{item.message}</span>
                    </div>
                  )
                })}
                <div ref={logEndRef} />
              </div>
            </div>
          )}

          {/* 结果统计看板 */}
          {result && !running && (
            <div className="grid grid-cols-4 gap-2.5">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
                <div className="text-lg font-bold text-slate-800">
                  {result.outcomes.length}
                </div>
                <div className="text-[11px] text-slate-500">已检测总数</div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-center">
                <div className="text-lg font-bold text-emerald-700">
                  {result.outcomes.filter((o) => o.loginStatus === 'ok').length}
                </div>
                <div className="text-[11px] text-emerald-700">可正常登录</div>
              </div>
              <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3 text-center">
                <div className="text-lg font-bold text-violet-700">
                  {result.outcomes.filter((o) => o.antigravityStatus === 'eligible').length}
                </div>
                <div className="text-[11px] text-violet-700">Antigravity 可用</div>
              </div>
              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 text-center">
                <div className="text-lg font-bold text-blue-700">
                  {
                    result.outcomes.filter(
                      (o) => o.familyStatus === 'manager' || o.familyStatus === 'member'
                    ).length
                  }
                </div>
                <div className="text-[11px] text-blue-700">已入家庭组</div>
              </div>
            </div>
          )}
        </div>

        {/* 底部操作 */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          {running ? (
            <button
              type="button"
              onClick={() => window.vaultApi.cancelAutomation()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-5 py-2 text-xs font-medium text-white shadow-xs hover:bg-rose-500 cursor-pointer"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              停止巡检
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                关闭
              </button>
              <button
                type="button"
                disabled={browserDetect?.found === false || activeTargets.length === 0}
                onClick={handleStart}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-5 py-2 text-xs font-medium text-white shadow-xs hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
              >
                {result ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    重新检测 ({activeTargets.length} 个账号)
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    开始一键检测 ({activeTargets.length} 个账号)
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
