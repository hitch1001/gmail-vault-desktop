import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FolderOpen,
  Upload,
  X
} from 'lucide-react'
import type { GroupItem } from '@shared/types/account'
import type {
  ConflictStrategy,
  ImportExecuteResult,
  ImportFieldKey,
  ImportFormat,
  ImportPreviewResult
} from '@shared/types/importExport'
import { IMPORT_FIELD_OPTIONS, extractErrorMessage } from '../utils/format'

interface ImportModalProps {
  open: boolean
  initialRawText?: string
  groups: GroupItem[]
  onClose: () => void
  onImported: () => Promise<void>
  notify: (msg: string) => void
}

export function ImportModal({
  open,
  initialRawText,
  groups,
  onClose,
  onImported,
  notify
}: ImportModalProps) {
  const [sourceMode, setSourceMode] = useState<'paste' | 'file'>('paste')
  const [rawText, setRawText] = useState('')
  const [pickedFile, setPickedFile] = useState<{
    fileName: string
    filePath: string
    format: ImportFormat
  } | null>(null)

  const [delimiterOverride, setDelimiterOverride] = useState<string>('')
  const [hasHeaderOverride, setHasHeaderOverride] = useState<'auto' | 'yes' | 'no'>('auto')
  const [customMapping, setCustomMapping] = useState<ImportFieldKey[] | null>(null)
  const [conflictStrategy, setConflictStrategy] = useState<ConflictStrategy>('skip')
  const [defaultGroupId, setDefaultGroupId] = useState<string>('')

  const [preview, setPreview] = useState<ImportPreviewResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [report, setReport] = useState<ImportExecuteResult | null>(null)

  useEffect(() => {
    if (!open) return
    setSourceMode('paste')
    setRawText(initialRawText ?? '')
    setPickedFile(null)
    setDelimiterOverride('')
    setHasHeaderOverride('auto')
    setCustomMapping(null)
    setConflictStrategy('skip')
    setDefaultGroupId(groups[0]?.id ?? '')
    setPreview(null)
    setError(null)
    setReport(null)
  }, [open, initialRawText, groups])

  useEffect(() => {
    if (!open || report) return
    const hasInput =
      (sourceMode === 'paste' && rawText.trim().length > 0) ||
      (sourceMode === 'file' && pickedFile !== null)

    if (!hasInput) {
      setPreview(null)
      setError(null)
      return
    }

    const opts = {
      delimiter: delimiterOverride || undefined,
      hasHeader:
        hasHeaderOverride === 'auto' ? undefined : hasHeaderOverride === 'yes',
      columnMapping: customMapping ?? undefined
    }

    const promise =
      sourceMode === 'paste'
        ? window.vaultApi.previewImportFromText(rawText, opts)
        : window.vaultApi.previewImportFromFile(pickedFile!.filePath, opts)

    promise
      .then((res) => {
        setPreview(res)
        setError(null)
      })
      .catch((err) => {
        setPreview(null)
        setError(extractErrorMessage(err))
      })
  }, [
    open,
    sourceMode,
    rawText,
    pickedFile,
    delimiterOverride,
    hasHeaderOverride,
    customMapping,
    report
  ])

  if (!open) return null

  const activeMapping = customMapping ?? preview?.inferredMapping ?? []

  const handleChooseFile = async () => {
    const file = await window.vaultApi.pickImportFile()
    if (file) {
      setPickedFile(file)
      setCustomMapping(null)
      setDelimiterOverride('')
      setHasHeaderOverride('auto')
    }
  }

  const handleExecuteImport = async () => {
    setImporting(true)
    setError(null)
    try {
      const execOptions = {
        delimiter: delimiterOverride || undefined,
        hasHeader:
          hasHeaderOverride === 'auto' ? undefined : hasHeaderOverride === 'yes',
        columnMapping: activeMapping.length > 0 ? activeMapping : undefined,
        conflictStrategy,
        defaultGroupId: defaultGroupId || null
      }

      const res =
        sourceMode === 'paste'
          ? await window.vaultApi.executeImportFromText(rawText, execOptions)
          : await window.vaultApi.executeImportFromFile(
              pickedFile!.filePath,
              execOptions
            )

      setReport(res)
      await onImported()
      notify(`导入完成：新增 ${res.inserted} 个，更新 ${res.updated} 个`)
    } catch (err) {
      setError(extractErrorMessage(err))
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-6 backdrop-blur-[1px]">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* 头部 */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Upload className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                批量导入 Gmail 账号台账
              </h2>
              <p className="text-xs text-slate-500">
                支持自动识别「---- / 竖线 / 逗号 / Tab」分隔文本、Excel CSV（兼容 UTF-8 / GBK 中文）与 JSON 备份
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

        {/* 内容区 */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6 text-xs">
          {report ? (
            <div className="space-y-4 py-6 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <h3 className="text-base font-semibold text-slate-900">
                批量导入已完成
              </h3>
              <div className="mx-auto grid max-w-lg grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-lg font-bold text-emerald-600">
                    {report.inserted}
                  </div>
                  <div className="text-[11px] text-slate-500">成功新增</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-lg font-bold text-blue-600">
                    {report.updated}
                  </div>
                  <div className="text-[11px] text-slate-500">合并/更新</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-lg font-bold text-slate-600">
                    {report.skipped}
                  </div>
                  <div className="text-[11px] text-slate-500">重复跳过</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-lg font-bold text-rose-600">
                    {report.failed}
                  </div>
                  <div className="text-[11px] text-slate-500">异常失败</div>
                </div>
              </div>

              {report.errors.length > 0 && (
                <div className="mx-auto max-w-xl rounded-xl border border-rose-200 bg-rose-50 p-3 text-left">
                  <div className="mb-1 font-semibold text-rose-800">
                    异常行明细（前 10 条）：
                  </div>
                  <ul className="space-y-1 text-[11px] text-rose-700">
                    {report.errors.slice(0, 10).map((er, i) => (
                      <li key={i}>
                        第 {er.row} 行 ({er.email})：{er.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* 来源切换 */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('paste')
                    setCustomMapping(null)
                  }}
                  className={`rounded-lg px-3.5 py-1.5 font-medium transition cursor-pointer ${
                    sourceMode === 'paste'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  直接粘贴多行账号文本
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('file')
                    setCustomMapping(null)
                  }}
                  className={`rounded-lg px-3.5 py-1.5 font-medium transition cursor-pointer ${
                    sourceMode === 'file'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  选择本地文件 (.txt / .csv / .json)
                </button>
              </div>

              {sourceMode === 'paste' ? (
                <div>
                  <textarea
                    rows={5}
                    value={rawText}
                    onChange={(e) => {
                      setRawText(e.target.value)
                      setCustomMapping(null)
                    }}
                    placeholder={
                      '在此粘贴账号数据，每行一条，自动识别分隔符，例如：\nexample1@gmail.com----MyPassword123----rec1@outlook.com----JBSWY3DPEHPK3PXP\nexample2@gmail.com----MyPassword456----rec2@yahoo.com----GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 font-mono text-xs outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-4">
                  <div className="flex items-center gap-3">
                    <FileSpreadsheet className="h-6 w-6 text-blue-600" />
                    <div>
                      <div className="font-medium text-slate-800">
                        {pickedFile
                          ? `已选择文件：${pickedFile.fileName}`
                          : '请选择本地 TXT / CSV / JSON 账号文件'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {pickedFile
                          ? pickedFile.filePath
                          : '自动兼容 Excel 导出的 UTF-8 BOM 及 GBK 中文编码'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleChooseFile}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 font-medium text-white hover:bg-blue-500 cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    浏览文件...
                  </button>
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-700">
                  {error}
                </div>
              )}

              {/* 导入参数与预览表 */}
              {preview && (
                <div className="space-y-4">
                  <div className="grid grid-cols-4 gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
                    {preview.format !== 'json' && (
                      <>
                        <div>
                          <label className="mb-1 block font-medium text-slate-600">
                            列分隔符
                          </label>
                          <select
                            value={delimiterOverride}
                            onChange={(e) => {
                              setDelimiterOverride(e.target.value)
                              setCustomMapping(null)
                            }}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 outline-none"
                          >
                            <option value="">
                              自动识别 (当前:{' '}
                              {preview.detectedDelimiter === '\t'
                                ? 'Tab'
                                : preview.detectedDelimiter}
                              )
                            </option>
                            <option value="----">四连横线 (----)</option>
                            <option value="---">三连横线 (---)</option>
                            <option value="--">双连横线 (--)</option>
                            <option value=",">英文逗号 (,)</option>
                            <option value="&#9;">制表符 (Tab)</option>
                            <option value="|">竖线 (|)</option>
                            <option value=";">分号 (;)</option>
                            <option value=":">冒号 (:)</option>
                          </select>
                        </div>

                        <div>
                          <label className="mb-1 block font-medium text-slate-600">
                            首行表头
                          </label>
                          <select
                            value={hasHeaderOverride}
                            onChange={(e) =>
                              setHasHeaderOverride(
                                e.target.value as 'auto' | 'yes' | 'no'
                              )
                            }
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 outline-none"
                          >
                            <option value="auto">
                              自动判断 ({preview.hasHeader ? '有表头' : '无表头'})
                            </option>
                            <option value="yes">首行作为表头</option>
                            <option value="no">首行是账号数据</option>
                          </select>
                        </div>
                      </>
                    )}

                    <div>
                      <label className="mb-1 block font-medium text-slate-600">
                        重复邮箱处理策略
                      </label>
                      <select
                        value={conflictStrategy}
                        onChange={(e) =>
                          setConflictStrategy(e.target.value as ConflictStrategy)
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 outline-none"
                      >
                        <option value="skip">跳过已存在邮箱 (安全默认)</option>
                        <option value="merge">仅补全已有账号的空缺字段</option>
                        <option value="overwrite">用新数据覆盖更新已有账号</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block font-medium text-slate-600">
                        默认归入分组 (无分组列时)
                      </label>
                      <select
                        value={defaultGroupId}
                        onChange={(e) => setDefaultGroupId(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 outline-none"
                      >
                        <option value="">不归入特定分组</option>
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* 解析统计栏 */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-3">
                      <span className="font-medium text-slate-700">
                        识别总行数：<strong>{preview.totalRows}</strong>
                      </span>
                      <span className="text-emerald-700">
                        有效可导入：<strong>{preview.validRowCount}</strong>
                      </span>
                      {preview.duplicateInDbCount > 0 && (
                        <span className="text-amber-700">
                          库内已存在重复：<strong>{preview.duplicateInDbCount}</strong>
                        </span>
                      )}
                      {preview.warningCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-rose-600">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          格式告警：{preview.warningCount} 行
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-400">
                      可在下方表头下拉框手动调整每一列对应的字段
                    </span>
                  </div>

                  {/* 列映射与前 20 行预览表 */}
                  <div className="max-h-64 overflow-auto rounded-xl border border-slate-200">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 bg-slate-100">
                        <tr>
                          <th className="w-14 border-b border-slate-200 px-2.5 py-2 text-slate-500">
                            行号
                          </th>
                          {preview.headers.map((hdr, colIdx) => (
                            <th
                              key={colIdx}
                              className="min-w-36 border-b border-slate-200 px-2.5 py-2"
                            >
                              <div className="mb-1 truncate text-[10px] font-normal text-slate-500">
                                {hdr}
                              </div>
                              {preview.format === 'json' ? (
                                <span className="font-semibold text-slate-800">
                                  {hdr}
                                </span>
                              ) : (
                                <select
                                  value={activeMapping[colIdx] ?? 'ignore'}
                                  onChange={(e) => {
                                    const next = [...activeMapping]
                                    next[colIdx] = e.target.value as ImportFieldKey
                                    setCustomMapping(next)
                                  }}
                                  className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-medium text-slate-800 outline-none focus:border-blue-500"
                                >
                                  {IMPORT_FIELD_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </th>
                          ))}
                          <th className="min-w-36 border-b border-slate-200 px-2.5 py-2 text-slate-500">
                            校验状态
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {preview.sampleRows.map((row) => (
                          <tr key={row.rowIndex} className="hover:bg-slate-50">
                            <td className="px-2.5 py-1.5 font-mono text-slate-400">
                              #{row.rowIndex}
                            </td>
                            {preview.headers.map((_, colIdx) => (
                              <td
                                key={colIdx}
                                className="max-w-44 truncate px-2.5 py-1.5 font-mono text-[11px] text-slate-700"
                                title={row.values[colIdx] ?? ''}
                              >
                                {row.values[colIdx] || (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                            ))}
                            <td className="px-2.5 py-1.5">
                              {row.warnings.length > 0 ? (
                                <span className="text-[11px] font-medium text-rose-600">
                                  {row.warnings.join('；')}
                                </span>
                              ) : row.isDuplicateInDb ? (
                                <span className="text-[11px] font-medium text-amber-600">
                                  库内已存在 ({conflictStrategy})
                                </span>
                              ) : (
                                <span className="text-[11px] font-medium text-emerald-600">
                                  校验通过
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* 底部按钮 */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          {report ? (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-blue-600 px-5 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
            >
              完成并关闭
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={!preview || preview.validRowCount === 0 || importing}
                onClick={handleExecuteImport}
                className="rounded-lg bg-blue-600 px-5 py-2 text-xs font-medium text-white shadow-xs hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
              >
                {importing
                  ? '正在加密写入数据库...'
                  : `确认导入 ${preview?.validRowCount ?? 0} 条记录`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
