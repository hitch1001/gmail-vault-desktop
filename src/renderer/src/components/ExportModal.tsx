import { useState } from 'react'
import { Download, ShieldAlert, X } from 'lucide-react'
import type { ExportFieldKey, ExportFormat } from '@shared/types/importExport'
import { extractErrorMessage } from '../utils/format'

interface ExportModalProps {
  open: boolean
  totalFilteredCount: number
  selectedIds: string[]
  filteredIds: string[]
  onClose: () => void
  notify: (msg: string) => void
}

const ALL_TXT_CSV_FIELDS: Array<{ key: ExportFieldKey; label: string; secret?: boolean }> = [
  { key: 'email', label: '邮箱地址' },
  { key: 'password', label: '登录密码', secret: true },
  { key: 'recoveryEmail', label: '辅助邮箱' },
  { key: 'recoveryPhone', label: '辅助手机号' },
  { key: 'totpSecret', label: '2FA 密钥', secret: true },
  { key: 'oauthRefreshToken', label: 'OAuth2 Refresh Token', secret: true },
  { key: 'imapAppPassword', label: 'IMAP 应用专用密码', secret: true },
  { key: 'groupName', label: '所属分组' },
  { key: 'tagNames', label: '标签' },
  { key: 'status', label: '账号状态' },
  { key: 'notes', label: '备注' }
]

export function ExportModal({
  open,
  totalFilteredCount,
  selectedIds,
  filteredIds,
  onClose,
  notify
}: ExportModalProps) {
  const [scope, setScope] = useState<'selected' | 'filtered' | 'all'>(
    selectedIds.length > 0 ? 'selected' : 'filtered'
  )
  const [format, setFormat] = useState<ExportFormat>('csv')
  const [txtDelimiter, setTxtDelimiter] = useState('----')
  const [includeSecrets, setIncludeSecrets] = useState(true)
  const [selectedFields, setSelectedFields] = useState<ExportFieldKey[]>([
    'email',
    'password',
    'recoveryEmail',
    'totpSecret',
    'groupName',
    'tagNames',
    'notes'
  ])
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!open) return null

  const toggleField = (key: ExportFieldKey) => {
    if (key === 'email') return
    setSelectedFields((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    )
  }

  const handleExport = async () => {
    setExporting(true)
    setError(null)
    try {
      const accountIds =
        scope === 'selected'
          ? selectedIds
          : scope === 'filtered'
            ? filteredIds
            : undefined

      const res = await window.vaultApi.exportAccountsToFile({
        format,
        accountIds,
        includeSecrets,
        txtDelimiter,
        fields: format === 'json' ? undefined : selectedFields
      })

      if (res.saved) {
        notify(`成功导出 ${res.count} 个账号至 ${res.filePath}`)
        onClose()
      }
    } catch (err) {
      setError(extractErrorMessage(err))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-6 backdrop-blur-[1px]">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Download className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                导出账号与备份数据
              </h2>
              <p className="text-xs text-slate-500">
                支持导出 Excel CSV、自定义分隔符 TXT 或完整 JSON 备份
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-6 text-xs">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-700">
              {error}
            </div>
          )}

          {/* 导出范围 */}
          <div>
            <label className="mb-1.5 block font-semibold text-slate-700">
              导出账号范围
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={() => setScope('selected')}
                className={`rounded-lg border py-2 text-center font-medium transition cursor-pointer disabled:opacity-40 ${
                  scope === 'selected'
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                当前已勾选 ({selectedIds.length})
              </button>
              <button
                type="button"
                onClick={() => setScope('filtered')}
                className={`rounded-lg border py-2 text-center font-medium transition cursor-pointer ${
                  scope === 'filtered'
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                当前筛选列表 ({totalFilteredCount})
              </button>
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`rounded-lg border py-2 text-center font-medium transition cursor-pointer ${
                  scope === 'all'
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                库内全部账号
              </button>
            </div>
          </div>

          {/* 导出格式 */}
          <div>
            <label className="mb-1.5 block font-semibold text-slate-700">
              导出文件格式
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'csv', title: 'CSV 表格', desc: 'Excel 双击直开' },
                  { id: 'txt', title: 'TXT 文本', desc: '支持 ---- 分隔符' },
                  { id: 'json', title: 'JSON 备份', desc: '全字段无损备份' }
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFormat(item.id)}
                  className={`rounded-lg border p-2.5 text-left transition cursor-pointer ${
                    format === item.id
                      ? 'border-blue-600 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-semibold">{item.title}</div>
                  <div className="mt-0.5 text-[10px] opacity-75">{item.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {format === 'txt' && (
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                TXT 字段分隔符
              </label>
              <select
                value={txtDelimiter}
                onChange={(e) => setTxtDelimiter(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 outline-none"
              >
                <option value="----">四连横线 (----)</option>
                <option value="|">竖线 (|)</option>
                <option value="&#9;">制表符 (Tab)</option>
                <option value=",">英文逗号 (,)</option>
                <option value=":">冒号 (:)</option>
              </select>
            </div>
          )}

          {/* 敏感密钥开关 */}
          <label className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={includeSecrets}
              onChange={(e) => setIncludeSecrets(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-amber-300 text-blue-600"
            />
            <div className="flex-1">
              <div className="flex items-center gap-1 font-semibold text-amber-900">
                <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
                包含明文密码、2FA 密钥与 Token
              </div>
              <div className="mt-0.5 text-[11px] text-amber-800/80">
                导出后的文件将包含解密后的明文密钥，请妥善保管导出文件；取消勾选则仅导出脱敏邮箱台账。
              </div>
            </div>
          </label>

          {/* 字段勾选 (CSV / TXT) */}
          {format !== 'json' && (
            <div>
              <label className="mb-1.5 block font-semibold text-slate-700">
                选择要导出的列
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_TXT_CSV_FIELDS.filter(
                  (f) => includeSecrets || !f.secret
                ).map((f) => {
                  const active = selectedFields.includes(f.key)
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => toggleField(f.key)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                        active
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {f.label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleExport}
            className="rounded-lg bg-blue-600 px-5 py-2 text-xs font-medium text-white shadow-xs hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            {exporting ? '正在生成文件...' : '选择路径并导出'}
          </button>
        </div>
      </div>
    </div>
  )
}
