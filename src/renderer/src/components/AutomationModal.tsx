import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Chrome,
  Loader2,
  Play,
  Square,
  Users,
  X
} from 'lucide-react'
import type { AccountListItem } from '@shared/types/account'
import type {
  AutomationMode,
  AutomationProgressEvent,
  FamilyAutomationResult
} from '@shared/types/automation'
import { extractErrorMessage } from '../utils/format'

interface AutomationModalProps {
  open: boolean
  initialMode: AutomationMode
  targetAccounts: AccountListItem[]
  onClose: () => void
  notify: (msg: string) => void
}

const STAGE_LABELS: Record<AutomationProgressEvent['stage'], string> = {
  launch_browser: '启动环境',
  google_login: '密码+2FA登录',
  close_payments: '关闭支付资料',
  family_invite: '家庭组邀请',
  check_antigravity: 'AGY资格检测',
  check_family: '家庭组检测',
  done: '任务状态'
}

export function AutomationModal({
  open,
  initialMode,
  targetAccounts,
  onClose,
  notify
}: AutomationModalProps) {
  const [mode, setMode] = useState<AutomationMode>(initialMode)
  const [closePaymentsProfile, setClosePaymentsProfile] = useState(true)
  const [inviteeEmailsRaw, setInviteeEmailsRaw] = useState(
    () => localStorage.getItem('gmail_vault_last_invitees') ?? ''
  )
  const [proxyServer, setProxyServer] = useState(
    () => localStorage.getItem('gmail_vault_proxy') ?? ''
  )
  const [autoCloseBrowser, setAutoCloseBrowser] = useState(false)

  const [browserDetect, setBrowserDetect] = useState<{
    found: boolean
    browserName?: string
    executablePath?: string
  } | null>(null)

  const [running, setRunning] = useState(false)
  const [logs, setLogs] = useState<AutomationProgressEvent[]>([])
  const [result, setResult] = useState<FamilyAutomationResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const logEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    setMode(initialMode)
    setClosePaymentsProfile(true)
    setLogs([])
    setResult(null)
    setError(null)
    window.vaultApi.detectLocalBrowser().then(setBrowserDetect)
  }, [open, initialMode])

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

  const missingPwdAccounts = targetAccounts.filter((a) => !a.hasPassword)

  const handleStart = async () => {
    if (mode === 'family_invite' && !inviteeEmailsRaw.trim()) {
      setError('请输入要邀请加入家庭组的成员邮箱地址')
      return
    }

    localStorage.setItem('gmail_vault_last_invitees', inviteeEmailsRaw)
    localStorage.setItem('gmail_vault_proxy', proxyServer)

    setRunning(true)
    setError(null)
    setResult(null)
    setLogs([])

    try {
      const res = await window.vaultApi.startAutomation({
        accountIds: targetAccounts.map((a) => a.id),
        mode,
        closePaymentsProfile,
        inviteeEmailsRaw,
        proxyServer: proxyServer.trim() || undefined,
        autoCloseBrowser
      })
      setResult(res)
      const okCount = res.outcomes.filter((o) => o.success).length
      if (res.cancelled) {
        notify('自动化任务已停止')
      } else if (okCount === res.outcomes.length) {
        notify(
          mode === 'login_only'
            ? `已完成 ${okCount} 个账号的一键登录`
            : `已完成 ${okCount} 个账号的家庭组邀请流程`
        )
      } else {
        notify(`执行完毕：成功 ${okCount} 个，异常 ${res.outcomes.length - okCount} 个`)
      }
    } catch (err) {
      setError(extractErrorMessage(err))
    } finally {
      setRunning(false)
    }
  }

  const handleStop = async () => {
    await window.vaultApi.cancelAutomation()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-6 backdrop-blur-[1px]">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* 头部 */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                一键登录与家庭组自动邀请工作台
              </h2>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                <span>每个账号采用独立隔离的浏览器缓存目录</span>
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
                      ? `已就绪: ${browserDetect.browserName}`
                      : '未检测到 Chrome / Edge'}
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

        {/* 主体配置与实时控制台 */}
        <div className="flex-1 space-y-4 overflow-y-auto p-6 text-xs">
          {/* 当前执行管理员账号展示 */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
            <div className="mb-1.5 font-semibold text-slate-700">
              当前执行账号 ({targetAccounts.length} 个)：
            </div>
            <div className="flex max-h-20 flex-wrap gap-1.5 overflow-y-auto">
              {targetAccounts.map((acc) => (
                <span
                  key={acc.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] text-slate-800"
                >
                  <span>{acc.email}</span>
                  {acc.hasTotp ? (
                    <span className="rounded bg-blue-50 px-1 text-[10px] font-sans font-semibold text-blue-600">
                      2FA
                    </span>
                  ) : (
                    <span className="rounded bg-amber-50 px-1 text-[10px] font-sans text-amber-600">
                      无2FA
                    </span>
                  )}
                </span>
              ))}
            </div>
            {missingPwdAccounts.length > 0 && (
              <p className="mt-2 flex items-center gap-1 text-[11px] font-medium text-amber-700">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                注意：其中 {missingPwdAccounts.length} 个账号未保存密码，若未登录过将无法自动填写密码。
              </p>
            )}
          </div>

          {/* 执行模式选择 */}
          <div>
            <label className="mb-1.5 block font-semibold text-slate-700">
              选择自动化任务模式
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={running}
                onClick={() => setMode('family_invite')}
                className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                  mode === 'family_invite'
                    ? 'border-blue-600 bg-blue-50/70 text-blue-900 ring-1 ring-blue-600'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="font-semibold">登录 + 关支付资料 + 家庭组邀请</div>
                <div className="mt-0.5 text-[11px] opacity-75">
                  密码与 2FA 登录 → 关闭付款资料 → 发送家庭组邀请
                </div>
              </button>

              <button
                type="button"
                disabled={running}
                onClick={() => setMode('login_only')}
                className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                  mode === 'login_only'
                    ? 'border-blue-600 bg-blue-50/70 text-blue-900 ring-1 ring-blue-600'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="font-semibold">仅一键自动登录账号</div>
                <div className="mt-0.5 text-[11px] opacity-75">
                  自动填密码与 6 位 2FA 登录并保持独立浏览器打开
                </div>
              </button>
            </div>
          </div>

          {mode === 'family_invite' && (
            <div className="space-y-3 rounded-xl border border-blue-200/70 bg-blue-50/25 p-4">
              <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={running}
                  checked={closePaymentsProfile}
                  onChange={(e) => setClosePaymentsProfile(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span>
                  步骤 2：登录后先自动检查并关闭现有支付资料 (payments.google.com)
                </span>
              </label>

              <div>
                <label className="mb-1 block font-semibold text-slate-800">
                  步骤 3：要邀请加入家庭组的成员邮箱 <span className="text-rose-500">*</span>
                  <span className="ml-2 font-normal text-slate-500">
                    (支持输入 1~5 个邮箱，用回车或逗号分隔)
                  </span>
                </label>
                <textarea
                  rows={2}
                  disabled={running}
                  value={inviteeEmailsRaw}
                  onChange={(e) => setInviteeEmailsRaw(e.target.value)}
                  placeholder="输入受邀成员邮箱，例如：member1@gmail.com, member2@gmail.com"
                  className="w-full rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-xs outline-none focus:border-blue-500"
                />
              </div>
            </div>
          )}

          {/* 网络代理与窗口选项 */}
          <div className="grid grid-cols-2 items-end gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">
                浏览器代理服务器 (可选，留空走系统网络)
              </label>
              <input
                type="text"
                disabled={running}
                value={proxyServer}
                onChange={(e) => setProxyServer(e.target.value)}
                placeholder="如 http://127.0.0.1:7890 或 socks5://..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 font-mono text-xs outline-none focus:border-blue-500 focus:bg-white"
              />
            </div>

            {mode === 'family_invite' && (
              <label className="flex items-center gap-2 pb-1.5 text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={running}
                  checked={autoCloseBrowser}
                  onChange={(e) => setAutoCloseBrowser(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                />
                <span>邀请发送成功后自动关闭浏览器窗口</span>
              </label>
            )}
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-medium text-rose-700">
              {error}
            </div>
          )}

          {/* 实时执行进度控制台 */}
          {(logs.length > 0 || running) && (
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950 text-slate-200">
              <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3.5 py-2 text-[11px]">
                <span className="font-semibold text-slate-300">
                  自动化实时执行日志
                </span>
                {running && (
                  <span className="inline-flex items-center gap-1.5 text-blue-400">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    正在驱动浏览器执行...
                  </span>
                )}
              </div>
              <div className="max-h-48 space-y-1.5 overflow-y-auto p-3 font-mono text-[11px]">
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

          {/* 最终结果汇总 */}
          {result && !running && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
              <div className="font-semibold text-slate-800">本次执行结果汇总：</div>
              {result.outcomes.map((o) => (
                <div
                  key={o.accountId}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="font-mono text-slate-700">{o.email}</span>
                  {o.success ? (
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-600">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {o.invitedEmails && o.invitedEmails.length > 0
                        ? `已发送邀请 (${o.invitedEmails.join(', ')})`
                        : '自动登录完成'}
                    </span>
                  ) : (
                    <span className="max-w-xs truncate font-medium text-rose-600" title={o.errorMessage}>
                      失败：{o.errorMessage}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 底部操作按钮 */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          {running ? (
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-5 py-2 text-xs font-medium text-white shadow-xs hover:bg-rose-500 cursor-pointer"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              停止执行
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                关闭窗口
              </button>
              <button
                type="button"
                disabled={browserDetect?.found === false}
                onClick={handleStart}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-5 py-2 text-xs font-medium text-white shadow-xs hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                {mode === 'login_only' ? '立即启动一键登录' : '开始执行自动登录并邀请'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
