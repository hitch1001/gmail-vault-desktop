import { Copy, Check } from 'lucide-react'
import { useState } from 'react'

interface TotpBadgeProps {
  code?: string
  remainingSeconds: number
  period?: number
  onCopy: () => Promise<void>
}

export function TotpBadge({
  code,
  remainingSeconds,
  period = 30,
  onCopy
}: TotpBadgeProps) {
  const [justCopied, setJustCopied] = useState(false)

  if (!code) {
    return <span className="text-xs text-slate-400">—</span>
  }

  const formatted =
    code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code
  const isExpiring = remainingSeconds <= 5
  const radius = 7
  const circumference = 2 * Math.PI * radius
  const ratio = Math.max(0, Math.min(1, remainingSeconds / period))
  const dashOffset = circumference * (1 - ratio)

  const handleClick = async () => {
    await onCopy()
    setJustCopied(true)
    setTimeout(() => setJustCopied(false), 1400)
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      title="点击一键复制 6 位 2FA 动态验证码"
      className={`group inline-flex whitespace-nowrap items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-medium transition-all cursor-pointer select-text ${
        isExpiring
          ? 'border-amber-300 bg-amber-50/90 text-amber-800 hover:bg-amber-100'
          : 'border-blue-200/80 bg-blue-50/60 text-blue-900 hover:border-blue-300 hover:bg-blue-100/70'
      }`}
    >
      <span className="whitespace-nowrap font-mono text-[13px] font-semibold tracking-wider">
        {formatted}
      </span>

      <span className="inline-flex items-center gap-1 text-[11px] opacity-80">
        <svg className="h-4 w-4 -rotate-90" viewBox="0 0 18 18">
          <circle
            cx="9"
            cy="9"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.2"
            strokeWidth="2.2"
          />
          <circle
            cx="9"
            cy="9"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            className="transition-all duration-500"
          />
        </svg>
        <span className="w-5 font-mono text-right">{remainingSeconds}s</span>
      </span>

      {justCopied ? (
        <Check className="h-3.5 w-3.5 text-emerald-600" />
      ) : (
        <Copy className="h-3.5 w-3.5 opacity-40 group-hover:opacity-100 transition-opacity" />
      )}
    </button>
  )
}
