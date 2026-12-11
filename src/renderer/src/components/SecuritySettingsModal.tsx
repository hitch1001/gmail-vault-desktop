import { useState, type FormEvent } from 'react'
import { Database, Download, FolderOpen, KeyRound, Shield, ShieldOff, Upload, X } from 'lucide-react'
import type { VaultStatus } from '@shared/types/account'
import { extractErrorMessage } from '../utils/format'

interface SecuritySettingsModalProps {
  open: boolean
  vaultStatus: VaultStatus
  onClose: () => void
  onStatusUpdated: (next: VaultStatus) => void
  onDatabaseRestored: (next: VaultStatus) => Promise<void>
  notify: (msg: string) => void
}

export function SecuritySettingsModal({
  open,
  vaultStatus,
  onClose,
  onStatusUpdated,
  onDatabaseRestored,
  notify
}: SecuritySettingsModalProps) {
  const [mode, setMode] = useState<'idle' | 'enable' | 'change' | 'disable'>('idle')
  const [currentPwd, setCurrentPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  if (!open) return null

  const resetForm = () => {
    setMode('idle')
    setCurrentPwd('')
    setNewPwd('')
    setConfirmPwd('')
    setError(null)
  }

  const handlePasswordAction = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)

    if ((mode === 'enable' || mode === 'change') && newPwd !== confirmPwd) {
      setError('两次输入的新主密码不一致')
      return
    }

    setSaving(true)
    try {
      if (mode === 'enable') {
        const next = await window.vaultApi.enableMasterPassword(newPwd)
        onStatusUpdated(next)
        notify('已开启主密码本地加密锁')
      } else if (mode === 'change') {
        await window.vaultApi.changeMasterPassword(currentPwd, newPwd)
        const next = await window.vaultApi.getVaultStatus()
        onStatusUpdated(next)
        notify('主密码已更新')
      } else if (mode === 'disable') {
        const next = await window.vaultApi.disableMasterPassword(currentPwd)
        onStatusUpdated(next)
        notify('已关闭主密码锁，恢复启动直进模式')
      }
      resetForm()
    } catch (err) {
      setError(extractErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-6 backdrop-blur-[1px]">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Shield className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                本地数据安全与主密码设置
              </h2>
              <p className="text-xs text-slate-500">
                管理 AES-256-GCM 主密码锁、自动锁定与剪贴板清理策略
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

        <div className="space-y-5 p-6 text-xs">
          {/* 主密码状态卡片 */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-slate-900">
                  {vaultStatus.masterPasswordEnabled
                    ? '状态：已启用主密码加密锁'
                    : '状态：未设主密码（开箱即用模式）'}
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {vaultStatus.masterPasswordEnabled
                    ? '每次启动客户端或锁屏后，必须输入主密码才能解密查看账号密码与 2FA 动态码。'
                    : '敏感数据已加密存储于本地 SQLite，但启动软件无需输入主密码。'}
                </p>
              </div>
            </div>

            {mode === 'idle' && (
              <div className="mt-3 flex items-center gap-2">
                {!vaultStatus.masterPasswordEnabled ? (
                  <button
                    type="button"
                    onClick={() => setMode('enable')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 font-medium text-white hover:bg-blue-500 cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    设置并开启主密码锁
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setMode('change')}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      修改主密码
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('disable')}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      <ShieldOff className="h-3.5 w-3.5" />
                      停用主密码锁
                    </button>
                  </>
                )}
              </div>
            )}

            {mode !== 'idle' && (
              <form
                onSubmit={handlePasswordAction}
                className="mt-4 space-y-3 border-t border-slate-200 pt-3"
              >
                {error && (
                  <p className="font-medium text-rose-600">{error}</p>
                )}

                {(mode === 'change' || mode === 'disable') && (
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      当前主密码
                    </label>
                    <input
                      type="password"
                      required
                      autoFocus
                      value={currentPwd}
                      onChange={(e) => setCurrentPwd(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 outline-none focus:border-blue-500"
                    />
                  </div>
                )}

                {(mode === 'enable' || mode === 'change') && (
                  <>
                    <div>
                      <label className="mb-1 block font-medium text-slate-700">
                        新主密码（至少 4 位）
                      </label>
                      <input
                        type="password"
                        required
                        autoFocus={mode === 'enable'}
                        value={newPwd}
                        onChange={(e) => setNewPwd(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-slate-700">
                        确认新主密码
                      </label>
                      <input
                        type="password"
                        required
                        value={confirmPwd}
                        onChange={(e) => setConfirmPwd(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 outline-none focus:border-blue-500"
                      />
                    </div>
                  </>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-blue-600 px-4 py-1.5 font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
                  >
                    {saving ? '处理中...' : '确认保存'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* 自动锁定与剪贴板策略 */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                空闲自动锁屏 (开启主密码时生效)
              </label>
              <select
                value={vaultStatus.autoLockMinutes}
                onChange={async (e) => {
                  const next = await window.vaultApi.updateSecuritySettings({
                    autoLockMinutes: Number(e.target.value)
                  })
                  onStatusUpdated(next)
                  notify('自动锁屏策略已更新')
                }}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 outline-none"
              >
                <option value={0}>从不自动锁定</option>
                <option value={5}>空闲 5 分钟后锁定</option>
                <option value={15}>空闲 15 分钟后锁定</option>
                <option value={30}>空闲 30 分钟后锁定</option>
                <option value={60}>空闲 60 分钟后锁定</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                复制密码/Token 后自动清空剪贴板
              </label>
              <select
                value={vaultStatus.clearClipboardSeconds}
                onChange={async (e) => {
                  const next = await window.vaultApi.updateSecuritySettings({
                    clearClipboardSeconds: Number(e.target.value)
                  })
                  onStatusUpdated(next)
                  notify('剪贴板保护策略已更新')
                }}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 outline-none"
              >
                <option value={0}>不自动清空</option>
                <option value={15}>15 秒后清空</option>
                <option value={30}>30 秒后清空 (推荐)</option>
                <option value={60}>60 秒后清空</option>
              </select>
            </div>
          </div>

          {/* 数据库路径信息与跨机整库备份恢复 */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                  <Database className="h-3.5 w-3.5 text-blue-600" />
                  本地 SQLite 加密库文件与跨电脑迁移
                </div>
                <div
                  className="mt-0.5 truncate font-mono text-[11px] text-slate-500 select-text"
                  title={vaultStatus.dbFilePath}
                >
                  {vaultStatus.dbFilePath}
                </div>
              </div>
              <button
                type="button"
                onClick={() => window.vaultApi.revealDbInFolder()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                打开所在目录
              </button>
            </div>

            <div className="flex items-center gap-2 border-t border-slate-200/80 pt-2.5">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await window.vaultApi.backupDatabaseFile()
                    if (res.saved) {
                      notify(`整库已备份至：${res.filePath}`)
                    }
                  } catch (err) {
                    notify(extractErrorMessage(err))
                  }
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white py-1.5 font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-blue-600" />
                打包导出整库 (.sqlite)
              </button>

              <button
                type="button"
                onClick={async () => {
                  if (
                    !confirm(
                      '导入新的 .sqlite 整库文件将替换当前库（原库会自动留存 .bak 备份），确定继续吗？'
                    )
                  ) {
                    return
                  }
                  try {
                    const res = await window.vaultApi.restoreDatabaseFile()
                    if (res.restored && res.status) {
                      await onDatabaseRestored(res.status)
                      notify('整库数据已恢复并生效')
                      onClose()
                    }
                  } catch (err) {
                    notify(extractErrorMessage(err))
                  }
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 py-1.5 font-medium text-blue-700 hover:bg-blue-100 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-blue-600" />
                从 .sqlite 恢复整库
              </button>
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-6 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-700 cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}
