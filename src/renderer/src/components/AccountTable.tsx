import { useEffect, useRef } from 'react'
import {
  Activity,
  ClipboardPaste,
  Copy,
  Download,
  Edit3,
  KeyRound,
  Loader2,
  LogIn,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X
} from 'lucide-react'
import type {
  AccountFilter,
  AccountListItem,
  AccountStatus,
  BatchAccountAction,
  ClipboardParseResult,
  CredentialFilter,
  GroupItem,
  TagItem,
  TotpTokenResult
} from '@shared/types/account'
import { STATUS_META } from '../utils/format'
import { TotpBadge } from './TotpBadge'

interface AccountTableProps {
  accounts: AccountListItem[]
  groups: GroupItem[]
  tags: TagItem[]
  filter: AccountFilter
  selectedIds: Set<string>
  totpMap: Record<string, TotpTokenResult>
  remainingSeconds: number
  detectedClipboard: ClipboardParseResult | null
  onFilterChange: (patch: Partial<AccountFilter>) => void
  onToggleSelect: (id: string) => void
  onToggleSelectAll: () => void
  onClearSelection: () => void
  onCopyField: (
    accountId: string,
    field: 'email' | 'password' | 'recoveryEmail' | 'totpCode'
  ) => Promise<void>
  onSmartClipboardPaste: () => Promise<void>
  onQuickSaveDetected: () => Promise<void>
  onReviewDetected: () => void
  onDismissDetected: () => void
  onOpenCreate: () => void
  onOpenEdit: (accountId: string) => void
  onQuickLogin: (account: AccountListItem) => Promise<void>
  onOpenFamilyInvite: (accounts: AccountListItem[]) => void
  onQuickCheckOne: (account: AccountListItem) => Promise<void>
  onOpenBatchHealthCheck: (preselected: AccountListItem[] | null) => void
  quickLoggingInId: string | null
  quickCheckingId: string | null
  onOpenImport: () => void
  onOpenExport: () => void
  onBatchAction: (action: BatchAccountAction) => Promise<void>
}

export function AccountTable({
  accounts,
  groups,
  tags,
  filter,
  selectedIds,
  totpMap,
  remainingSeconds,
  detectedClipboard,
  onFilterChange,
  onToggleSelect,
  onToggleSelectAll,
  onClearSelection,
  onCopyField,
  onSmartClipboardPaste,
  onQuickSaveDetected,
  onReviewDetected,
  onDismissDetected,
  onOpenCreate,
  onOpenEdit,
  onQuickLogin,
  onOpenFamilyInvite,
  onQuickCheckOne,
  onOpenBatchHealthCheck,
  quickLoggingInId,
  quickCheckingId,
  onOpenImport,
  onOpenExport,
  onBatchAction
}: AccountTableProps) {
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const allSelected =
    accounts.length > 0 && accounts.every((a) => selectedIds.has(a.id))

  const selectedArray = Array.from(selectedIds)

  return (
    <main className="flex h-full min-w-0 flex-1 flex-col bg-white">
      {/* 顶部工具栏 (支持窗口拖拽，控件区 no-drag) */}
      <header className="app-drag-region flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 bg-white px-5">
        <div className="app-no-drag flex flex-1 items-center gap-2.5">
          <div className="relative w-72 max-w-full">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchRef}
              type="text"
              value={filter.keyword ?? ''}
              onChange={(e) => onFilterChange({ keyword: e.target.value })}
              placeholder="搜索邮箱、辅助邮箱、备注 (⌘F)..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50/80 py-1.5 pl-8 pr-7 text-xs text-slate-800 placeholder-slate-400 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
            />
            {filter.keyword && (
              <button
                type="button"
                onClick={() => onFilterChange({ keyword: '' })}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={filter.credentialFilter ?? 'all'}
            onChange={(e) =>
              onFilterChange({
                credentialFilter: e.target.value as CredentialFilter
              })
            }
            className="rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="all">全部凭证与业务状态</option>
            <option value="agy_eligible">Antigravity 可用</option>
            <option value="agy_ineligible">Antigravity 受限/不可用</option>
            <option value="in_family">已加入/已建家庭组</option>
            <option value="no_family">未加入家庭组</option>
            <option value="unchecked">尚未主动检测的账号</option>
            <option value="has_totp">已配置 2FA 密钥</option>
            <option value="missing_totp">未配置 2FA 密钥</option>
            <option value="has_oauth2">已保存 OAuth2 Token</option>
            <option value="has_imap">已保存 IMAP 应用密码</option>
          </select>

          <span className="text-xs text-slate-400">
            共 <strong className="font-semibold text-slate-700">{accounts.length}</strong> 个账号
          </span>
        </div>

        <div className="app-no-drag flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenBatchHealthCheck(null)}
            title="一键主动检测账号正常登录、Antigravity 可用资格及家庭组成员数"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-1.5 text-xs font-medium text-emerald-700 shadow-2xs transition hover:bg-emerald-100 cursor-pointer"
          >
            <Activity className="h-3.5 w-3.5 text-emerald-600" />
            一键检测账号
          </button>

          <button
            type="button"
            onClick={onSmartClipboardPaste}
            title="读取系统剪贴板并自动识别账号串 (直接按 ⌘V 也可触发)"
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-xs font-medium text-indigo-700 shadow-2xs transition hover:bg-indigo-100/80 cursor-pointer"
          >
            <ClipboardPaste className="h-3.5 w-3.5 text-indigo-600" />
            粘贴识别
          </button>

          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5 text-slate-500" />
            批量导入
          </button>

          <button
            type="button"
            onClick={onOpenExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-slate-500" />
            导出备份
          </button>

          <button
            type="button"
            onClick={onOpenCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-blue-500 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            新建账号
          </button>
        </div>
      </header>

      {/* 剪贴板自动识别提示条 */}
      {detectedClipboard && detectedClipboard.newCount > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-indigo-200 bg-gradient-to-r from-indigo-50/95 via-blue-50/90 to-indigo-50/95 px-5 py-2.5 text-xs">
          <div className="flex min-w-0 items-center gap-2 text-indigo-950">
            <Sparkles className="h-4 w-4 shrink-0 text-indigo-600" />
            {detectedClipboard.accounts.length === 1 ? (
              <div className="truncate">
                <span>自动识别到复制的账号：</span>
                <strong className="font-mono font-semibold text-indigo-700">
                  {detectedClipboard.accounts[0].email}
                </strong>
                <span className="ml-2 text-[11px] text-slate-600">
                  (已提取
                  {[
                    detectedClipboard.accounts[0].password ? '密码' : '',
                    detectedClipboard.accounts[0].recoveryEmail ? '辅助邮箱' : '',
                    detectedClipboard.accounts[0].totpSecret ? '2FA 密钥' : '',
                    detectedClipboard.accounts[0].oauthRefreshToken ? 'OAuth2 Token' : ''
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  )
                </span>
              </div>
            ) : (
              <div className="truncate">
                自动识别到剪贴板中的批量账号数据：共{' '}
                <strong className="font-semibold text-indigo-700">
                  {detectedClipboard.accounts.length}
                </strong>{' '}
                条（其中 {detectedClipboard.newCount} 条尚未入库）
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onQuickSaveDetected}
              className="rounded-lg bg-indigo-600 px-3 py-1 font-medium text-white shadow-2xs hover:bg-indigo-500 cursor-pointer"
            >
              {detectedClipboard.accounts.length === 1 ? '一键直接入库' : `一键导入 ${detectedClipboard.newCount} 条`}
            </button>
            <button
              type="button"
              onClick={onReviewDetected}
              className="rounded-lg border border-indigo-200 bg-white px-3 py-1 font-medium text-indigo-700 hover:bg-indigo-50 cursor-pointer"
            >
              {detectedClipboard.accounts.length === 1 ? '填入表单核对' : '打开导入预览'}
            </button>
            <button
              type="button"
              onClick={onDismissDetected}
              className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-200/60 hover:text-slate-700 cursor-pointer"
            >
              忽略
            </button>
          </div>
        </div>
      )}

      {/* 多选批量操作条 */}
      {selectedIds.size > 0 && (
        <div className="flex shrink-0 items-center justify-between border-b border-blue-200 bg-blue-50/90 px-5 py-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-blue-800">
              已勾选 {selectedIds.size} 个账号
            </span>
            <button
              type="button"
              onClick={onClearSelection}
              className="text-blue-600 hover:underline cursor-pointer"
            >
              取消选择
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select
              defaultValue=""
              onChange={async (e) => {
                const val = e.target.value
                if (!val) return
                e.target.value = ''
                await onBatchAction({
                  type: 'moveGroup',
                  accountIds: selectedArray,
                  groupId: val === '__none__' ? null : val
                })
              }}
              className="rounded-md border border-blue-200 bg-white px-2.5 py-1 text-xs text-slate-700 outline-none cursor-pointer"
            >
              <option value="" disabled>
                批量移动分组...
              </option>
              <option value="__none__">设为未分组</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  移至：{g.name}
                </option>
              ))}
            </select>

            {tags.length > 0 && (
              <select
                defaultValue=""
                onChange={async (e) => {
                  const val = e.target.value
                  if (!val) return
                  e.target.value = ''
                  await onBatchAction({
                    type: 'addTags',
                    accountIds: selectedArray,
                    tagIds: [val]
                  })
                }}
                className="rounded-md border border-blue-200 bg-white px-2.5 py-1 text-xs text-slate-700 outline-none cursor-pointer"
              >
                <option value="" disabled>
                  批量添加标签...
                </option>
                {tags.map((t) => (
                  <option key={t.id} value={t.id}>
                    + {t.name}
                  </option>
                ))}
              </select>
            )}

            <select
              defaultValue=""
              onChange={async (e) => {
                const val = e.target.value as AccountStatus
                if (!val) return
                e.target.value = ''
                await onBatchAction({
                  type: 'updateStatus',
                  accountIds: selectedArray,
                  status: val
                })
              }}
              className="rounded-md border border-blue-200 bg-white px-2.5 py-1 text-xs text-slate-700 outline-none cursor-pointer"
            >
              <option value="" disabled>
                批量修改状态...
              </option>
              {(Object.keys(STATUS_META) as AccountStatus[]).map((st) => (
                <option key={st} value={st}>
                  设为：{STATUS_META[st].label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                const chosen = accounts.filter((a) => selectedIds.has(a.id))
                if (chosen.length > 0) onOpenBatchHealthCheck(chosen)
              }}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 font-medium text-white hover:bg-emerald-500 cursor-pointer"
            >
              <Activity className="h-3 w-3" />
              批量检测选中
            </button>

            <button
              type="button"
              onClick={() => {
                const chosen = accounts.filter((a) => selectedIds.has(a.id))
                if (chosen.length > 0) onOpenFamilyInvite(chosen)
              }}
              className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 font-medium text-white hover:bg-blue-500 cursor-pointer"
            >
              <Users className="h-3 w-3" />
              批量家庭组邀请 / 登录
            </button>

            <button
              type="button"
              onClick={onOpenExport}
              className="rounded-md border border-blue-200 bg-white px-2.5 py-1 font-medium text-blue-700 hover:bg-blue-100/50 cursor-pointer"
            >
              导出选中
            </button>

            <button
              type="button"
              onClick={async () => {
                if (
                  confirm(
                    `确定永久删除选中的 ${selectedIds.size} 个 Gmail 账号记录吗？此操作不可撤销。`
                  )
                ) {
                  await onBatchAction({
                    type: 'delete',
                    accountIds: selectedArray
                  })
                }
              }}
              className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 font-medium text-white hover:bg-rose-500 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              批量删除
            </button>
          </div>
        </div>
      )}

      {/* 主表格区 */}
      <div className="flex-1 overflow-auto">
        {accounts.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <KeyRound className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-800">
              当前视图暂无 Gmail 账号
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              你可以手动录入单个 Gmail 账号与 2FA 密钥，或一键粘贴「邮箱----密码----辅助邮箱----2FA密钥」批量导入。
            </p>
            <div className="mt-4 flex items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenImport}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                批量导入 TXT / CSV
              </button>
              <button
                type="button"
                onClick={onOpenCreate}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                新建第一个账号
              </button>
            </div>
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 text-[11px] font-semibold uppercase tracking-wider text-slate-500 backdrop-blur-xs">
              <tr>
                <th className="w-10 py-2.5 pl-5 pr-2">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={onToggleSelectAll}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                  />
                </th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">Gmail 邮箱 / 辅助邮箱</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">密码与凭证</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">2FA 动态码</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">
                  账号信息 (登录 / AGY / 家庭组)
                </th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">分组与标签</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">状态</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">备注</th>
                <th className="sticky right-0 z-20 bg-slate-50/95 py-2.5 pl-3 pr-5 text-right whitespace-nowrap shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.06)]">
                  快捷操作
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {accounts.map((acc) => {
                const isSelected = selectedIds.has(acc.id)
                const stMeta = STATUS_META[acc.status]
                const totpInfo = totpMap[acc.id]

                return (
                  <tr
                    key={acc.id}
                    className={`group transition-colors ${
                      isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="py-3 pl-5 pr-2 align-middle">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelect(acc.id)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                      />
                    </td>

                    <td className="py-3 px-3 align-middle">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-[13px] text-slate-900 select-text">
                          {acc.email}
                        </span>
                        <button
                          type="button"
                          onClick={() => onCopyField(acc.id, 'email')}
                          title="复制邮箱地址"
                          className="rounded p-1 text-slate-400 opacity-0 group-hover:opacity-100 hover:bg-slate-200/70 hover:text-slate-700 transition cursor-pointer"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>
                      {acc.recoveryEmail && (
                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                          <span>辅：{acc.recoveryEmail}</span>
                          <button
                            type="button"
                            onClick={() => onCopyField(acc.id, 'recoveryEmail')}
                            title="复制辅助邮箱"
                            className="rounded p-0.5 text-slate-400 opacity-0 group-hover:opacity-100 hover:text-slate-700 cursor-pointer"
                          >
                            <Copy className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 align-middle">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {acc.hasPassword ? (
                          <button
                            type="button"
                            onClick={() => onCopyField(acc.id, 'password')}
                            className="inline-flex whitespace-nowrap items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 shadow-2xs hover:border-slate-300 hover:bg-slate-50 cursor-pointer"
                          >
                            <KeyRound className="h-3 w-3 shrink-0 text-slate-500" />
                            复制密码
                          </button>
                        ) : (
                          <span className="whitespace-nowrap text-[11px] text-slate-400">未存密码</span>
                        )}

                        {acc.hasOauthRefreshToken && (
                          <span
                            title="已保存 Google OAuth2 Refresh Token（二期可直接收信）"
                            className="rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 ring-1 ring-inset ring-violet-600/20"
                          >
                            OAuth2
                          </span>
                        )}

                        {acc.hasImapAppPassword && (
                          <span
                            title="已保存 IMAP 应用专用密码（二期可直接收信）"
                            className="rounded bg-cyan-50 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-700 ring-1 ring-inset ring-cyan-600/20"
                          >
                            IMAP
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-3 align-middle">
                      {acc.hasTotp ? (
                        <TotpBadge
                          code={totpInfo?.code}
                          remainingSeconds={totpInfo?.remainingSeconds ?? remainingSeconds}
                          period={totpInfo?.period ?? 30}
                          onCopy={() => onCopyField(acc.id, 'totpCode')}
                        />
                      ) : (
                        <span className="text-[11px] text-slate-400">未设 2FA</span>
                      )}
                    </td>

                    {/* 功能 2：Google 账号三项核心巡检信息直观展示 */}
                    <td
                      className="py-3 px-3 align-middle"
                      title={
                        acc.lastCheckedAt
                          ? `上次检测: ${new Date(acc.lastCheckedAt).toLocaleString('zh-CN')}${
                              acc.lastError ? `\n异常信息: ${acc.lastError}` : ''
                            }`
                          : '尚未执行主动检测，点击右侧「检测」或顶部「一键检测账号」获取最新状态'
                      }
                    >
                      <div className="flex flex-wrap items-center gap-1">
                        {/* 1. 是否能正常登录 */}
                        {acc.loginStatus === 'ok' ? (
                          <span className="whitespace-nowrap rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                            登录正常
                          </span>
                        ) : acc.loginStatus === 'wrong_password' ? (
                          <span className="whitespace-nowrap rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-inset ring-rose-600/20">
                            密码错误
                          </span>
                        ) : acc.loginStatus === 'risk_challenge' ? (
                          <span className="whitespace-nowrap rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20">
                            需验证/风控
                          </span>
                        ) : acc.loginStatus === 'disabled' ? (
                          <span className="whitespace-nowrap rounded-md bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-800 ring-1 ring-inset ring-rose-600/30">
                            已封禁停用
                          </span>
                        ) : acc.loginStatus === 'error' ? (
                          <span className="whitespace-nowrap rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-600 ring-1 ring-inset ring-rose-500/20">
                            检测失败
                          </span>
                        ) : (
                          <span className="whitespace-nowrap rounded-md border border-dashed border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-400">
                            登录未测
                          </span>
                        )}

                        {/* 2. 是否能使用 Antigravity */}
                        {acc.antigravityStatus === 'eligible' ? (
                          <span className="whitespace-nowrap rounded-md bg-violet-50 px-1.5 py-0.5 text-[11px] font-medium text-violet-700 ring-1 ring-inset ring-violet-600/20">
                            AGY: {acc.antigravityDetail || '可用'}
                          </span>
                        ) : acc.antigravityStatus === 'ineligible' ? (
                          <span className="whitespace-nowrap rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-inset ring-rose-600/20">
                            AGY: {acc.antigravityDetail || '不可用'}
                          </span>
                        ) : (
                          <span className="whitespace-nowrap rounded-md border border-dashed border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-400">
                            AGY未测
                          </span>
                        )}

                        {/* 3. 是否加入家庭组及家庭组成员人数 */}
                        {acc.familyStatus === 'manager' || acc.familyStatus === 'member' ? (
                          <span className="whitespace-nowrap rounded-md bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700 ring-1 ring-inset ring-blue-600/20">
                            家庭组:{' '}
                            {acc.familyDetail ||
                              `${acc.familyStatus === 'manager' ? '管理员' : '成员'} ${acc.familyMemberCount}/6人`}
                          </span>
                        ) : acc.familyStatus === 'none' ? (
                          <span className="whitespace-nowrap rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                            未入家庭组 (0人)
                          </span>
                        ) : (
                          <span className="whitespace-nowrap rounded-md border border-dashed border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-400">
                            家庭组未测
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-3 align-middle">
                      <div className="flex flex-wrap items-center gap-1">
                        {acc.groupName && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: acc.groupColor ?? '#3b82f6' }}
                            />
                            {acc.groupName}
                          </span>
                        )}
                        {acc.tags.map((t) => (
                          <span
                            key={t.id}
                            className="rounded-full px-2 py-0.5 text-[10px] font-medium text-white"
                            style={{ backgroundColor: t.color }}
                          >
                            {t.name}
                          </span>
                        ))}
                        {!acc.groupName && acc.tags.length === 0 && (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-3 align-middle whitespace-nowrap">
                      <span
                        className={`inline-flex whitespace-nowrap items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${stMeta.badgeClass}`}
                      >
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${stMeta.dotClass}`} />
                        {stMeta.label}
                      </span>
                    </td>

                    <td className="max-w-48 py-3 px-3 align-middle">
                      <p
                        className="truncate text-xs text-slate-600 select-text"
                        title={acc.notes}
                      >
                        {acc.notes || <span className="text-slate-300">—</span>}
                      </p>
                    </td>

                    <td
                      className={`sticky right-0 py-3 pl-3 pr-5 text-right align-middle whitespace-nowrap shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.06)] transition-colors ${
                        isSelected ? 'bg-blue-50/95' : 'bg-white group-hover:bg-slate-50'
                      }`}
                    >
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={quickCheckingId !== null || quickLoggingInId !== null}
                          onClick={() => onQuickCheckOne(acc)}
                          title="主动检测该账号：登录状态 + Antigravity 可用性 + 家庭组成员人数"
                          className="inline-flex whitespace-nowrap items-center gap-1 rounded-lg border border-violet-200 bg-violet-50/70 px-2 py-1 text-xs font-medium text-violet-700 hover:bg-violet-100 disabled:opacity-50 cursor-pointer"
                        >
                          {quickCheckingId === acc.id ? (
                            <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                          ) : (
                            <Activity className="h-3 w-3 shrink-0" />
                          )}
                          检测
                        </button>

                        <button
                          type="button"
                          disabled={quickLoggingInId !== null || quickCheckingId !== null}
                          onClick={() => onQuickLogin(acc)}
                          title="打开独立浏览器并自动填密码 + 2FA 登录此账号"
                          className="inline-flex whitespace-nowrap items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/80 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                        >
                          {quickLoggingInId === acc.id ? (
                            <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                          ) : (
                            <LogIn className="h-3 w-3 shrink-0" />
                          )}
                          登录
                        </button>

                        <button
                          type="button"
                          onClick={() => onOpenFamilyInvite([acc])}
                          title="自动登录 → 关闭支付资料 → 发送家庭组邀请"
                          className="inline-flex whitespace-nowrap items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/80 px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100 cursor-pointer"
                        >
                          <Users className="h-3 w-3 shrink-0" />
                          家庭组
                        </button>

                        <button
                          type="button"
                          onClick={() => onOpenEdit(acc.id)}
                          className="inline-flex whitespace-nowrap items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Edit3 className="h-3 w-3 shrink-0" />
                          详情
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </main>
  )
}
