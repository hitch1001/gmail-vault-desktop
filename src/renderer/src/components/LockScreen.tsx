import { useState, type FormEvent } from 'react'
import { KeyRound, Lock, ShieldCheck } from 'lucide-react'
import { extractErrorMessage } from '../utils/format'

interface LockScreenProps {
  onUnlock: (masterPassword: string) => Promise<void>
}

export function LockScreen({ onUnlock }: LockScreenProps) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!password.trim()) {
      setError('请输入主密码')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await onUnlock(password)
      setPassword('')
    } catch (err) {
      setError(extractErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex h-screen w-screen flex-col bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white">
      <div className="app-drag-region h-12 w-full shrink-0" />
      <div className="flex flex-1 items-center justify-center px-4 pb-12">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white/5 p-8 shadow-2xl backdrop-blur-xl">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-500/20 text-blue-400 ring-1 ring-blue-400/30">
            <Lock className="h-7 w-7" />
          </div>

          <h1 className="text-center text-xl font-semibold tracking-tight">
            Gmail 邮箱管家已锁定
          </h1>
          <p className="mt-2 text-center text-sm text-slate-400">
            本地数据库受 AES-256-GCM 主密码保护，请输入主密码解锁账号台账与 2FA 密钥。
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="输入主密码解锁..."
                  className="w-full rounded-xl border border-white/15 bg-slate-950/60 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-500/30"
                />
              </div>
              {error && (
                <p className="mt-2 text-xs font-medium text-rose-400">{error}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-medium text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? '正在验证密钥...' : '解锁进入工作台'}
            </button>
          </form>

          <div className="mt-6 flex items-center justify-center gap-1.5 text-xs text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            <span>纯本地离线加密存储 · 零云端上传</span>
          </div>
        </div>
      </div>
    </div>
  )
}
