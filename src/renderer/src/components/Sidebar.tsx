import { useState } from 'react'
import {
  Folder,
  FolderPlus,
  Inbox,
  Lock,
  Mail,
  Plus,
  Settings,
  Shield,
  ShieldAlert,
  Tag,
  Trash2,
  X
} from 'lucide-react'
import type {
  AccountFilter,
  AccountStats,
  AccountStatus,
  GroupItem,
  TagItem,
  VaultStatus
} from '@shared/types/account'
import { PRESET_COLORS, STATUS_META } from '../utils/format'

interface SidebarProps {
  stats: AccountStats
  groups: GroupItem[]
  tags: TagItem[]
  filter: AccountFilter
  vaultStatus: VaultStatus
  onFilterChange: (patch: Partial<AccountFilter>) => void
  onCreateGroup: (name: string, color: string) => Promise<void>
  onDeleteGroup: (id: string) => Promise<void>
  onCreateTag: (name: string, color: string) => Promise<void>
  onDeleteTag: (id: string) => Promise<void>
  onLockNow: () => Promise<void>
  onOpenSecuritySettings: () => void
}

export function Sidebar({
  stats,
  groups,
  tags,
  filter,
  vaultStatus,
  onFilterChange,
  onCreateGroup,
  onDeleteGroup,
  onCreateTag,
  onDeleteTag,
  onLockNow,
  onOpenSecuritySettings
}: SidebarProps) {
  const [addingGroup, setAddingGroup] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupColor, setNewGroupColor] = useState(PRESET_COLORS[0])

  const [addingTag, setAddingTag] = useState(false)
  const [newTagName, setNewTagName] = useState('')
  const [newTagColor, setNewTagColor] = useState(PRESET_COLORS[2])

  const activeGroupId = filter.groupId ?? 'all'
  const activeStatus = filter.status ?? 'all'
  const selectedTagIds = filter.tagIds ?? []

  const submitNewGroup = async () => {
    if (!newGroupName.trim()) return
    await onCreateGroup(newGroupName.trim(), newGroupColor)
    setNewGroupName('')
    setAddingGroup(false)
  }

  const submitNewTag = async () => {
    if (!newTagName.trim()) return
    await onCreateTag(newTagName.trim(), newTagColor)
    setNewTagName('')
    setAddingTag(false)
  }

  const toggleTagFilter = (tagId: string) => {
    const exists = selectedTagIds.includes(tagId)
    const next = exists
      ? selectedTagIds.filter((id) => id !== tagId)
      : [...selectedTagIds, tagId]
    onFilterChange({ tagIds: next })
  }

  const isMac = window.vaultApi.platform === 'darwin' || (!window.vaultApi.platform && navigator.userAgent.includes('Mac'))

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-slate-200/80 bg-slate-100/75">
      {/* 顶部窗口控制留白与拖拽标题区（macOS 留出红黄绿按钮空间，Windows 顶格对齐） */}
      <div className="app-drag-region flex h-13 items-end justify-between px-4 pb-2.5 pt-3">
        <div className={`flex items-center gap-2 ${isMac ? 'pl-16' : 'pl-1'}`}>
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-blue-600 text-white shadow-xs">
            <Mail className="h-3.5 w-3.5" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-slate-800">
            Gmail 管家
          </span>
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
        {/* 概览视图 */}
        <div>
          <div className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            账号视图
          </div>
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => onFilterChange({ groupId: 'all', status: 'all' })}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                activeGroupId === 'all' && activeStatus === 'all'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-slate-200/70'
              }`}
            >
              <span className="flex items-center gap-2">
                <Inbox className="h-3.5 w-3.5" />
                全部账号
              </span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                  activeGroupId === 'all' && activeStatus === 'all'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200/80 text-slate-600'
                }`}
              >
                {stats.total}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onFilterChange({ groupId: 'ungrouped', status: 'all' })}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                activeGroupId === 'ungrouped'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-slate-200/70'
              }`}
            >
              <span className="flex items-center gap-2">
                <Folder className="h-3.5 w-3.5 opacity-70" />
                未分组账号
              </span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                  activeGroupId === 'ungrouped'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200/80 text-slate-600'
                }`}
              >
                {stats.ungrouped}
              </span>
            </button>
          </div>

          {/* Antigravity 与家庭组快捷统计入口 */}
          <div className="mt-2 grid grid-cols-2 gap-1.5 px-0.5">
            <button
              type="button"
              onClick={() =>
                onFilterChange({
                  credentialFilter:
                    filter.credentialFilter === 'agy_eligible' ? 'all' : 'agy_eligible'
                })
              }
              className={`rounded-lg border px-2 py-1.5 text-left transition cursor-pointer ${
                filter.credentialFilter === 'agy_eligible'
                  ? 'border-violet-500 bg-violet-50 text-violet-800'
                  : 'border-slate-200/80 bg-white/80 text-slate-700 hover:bg-white'
              }`}
            >
              <div className="text-[10px] text-slate-500">Antigravity 可用</div>
              <div className="mt-0.5 font-mono text-xs font-bold text-violet-700">
                {stats.agyEligible} <span className="font-normal text-slate-400">/ {stats.total}</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                onFilterChange({
                  credentialFilter:
                    filter.credentialFilter === 'in_family' ? 'all' : 'in_family'
                })
              }
              className={`rounded-lg border px-2 py-1.5 text-left transition cursor-pointer ${
                filter.credentialFilter === 'in_family'
                  ? 'border-blue-500 bg-blue-50 text-blue-800'
                  : 'border-slate-200/80 bg-white/80 text-slate-700 hover:bg-white'
              }`}
            >
              <div className="text-[10px] text-slate-500">已加入家庭组</div>
              <div className="mt-0.5 font-mono text-xs font-bold text-blue-700">
                {stats.inFamily} <span className="font-normal text-slate-400">/ {stats.total}</span>
              </div>
            </button>
          </div>
        </div>

        {/* 按状态快捷过滤 */}
        <div>
          <div className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            状态筛选
          </div>
          <div className="grid grid-cols-2 gap-1">
            {(Object.keys(STATUS_META) as AccountStatus[]).map((st) => {
              const meta = STATUS_META[st]
              const selected = activeStatus === st
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() =>
                    onFilterChange({ status: selected ? 'all' : st })
                  }
                  className={`flex items-center justify-between rounded-lg border px-2 py-1.5 text-xs transition cursor-pointer ${
                    selected
                      ? 'border-blue-500 bg-blue-50 font-semibold text-blue-700'
                      : 'border-transparent bg-white/70 text-slate-600 hover:bg-white'
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                    {meta.label}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    {stats.byStatus[st] ?? 0}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* 分组列表 */}
        <div>
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              账号分组
            </span>
            <button
              type="button"
              onClick={() => setAddingGroup((v) => !v)}
              title="新建分组"
              className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>

          {addingGroup && (
            <div className="mb-2 rounded-xl border border-slate-200 bg-white p-2.5 shadow-xs space-y-2">
              <input
                type="text"
                autoFocus
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submitNewGroup()}
                placeholder="输入新分组名称..."
                className="w-full rounded-md border border-slate-200 px-2 py-1 text-xs outline-none focus:border-blue-500"
              />
              <div className="flex items-center justify-between">
                <div className="flex gap-1">
                  {PRESET_COLORS.slice(0, 6).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewGroupColor(c)}
                      className={`h-4 w-4 rounded-full cursor-pointer ${
                        newGroupColor === c ? 'ring-2 ring-offset-1 ring-slate-700' : ''
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setAddingGroup(false)}
                    className="rounded px-2 py-0.5 text-xs text-slate-500 hover:bg-slate-100 cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={submitNewGroup}
                    className="rounded bg-blue-600 px-2 py-0.5 text-xs text-white hover:bg-blue-500 cursor-pointer"
                  >
                    添加
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-0.5">
            {groups.map((grp) => {
              const isSelected = activeGroupId === grp.id
              return (
                <div
                  key={grp.id}
                  className={`group flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    isSelected
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      onFilterChange({ groupId: isSelected ? 'all' : grp.id })
                    }
                    className="flex flex-1 items-center gap-2 text-left truncate cursor-pointer"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: grp.color }}
                    />
                    <span className="truncate">{grp.name}</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                        isSelected
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-200/80 text-slate-600'
                      }`}
                    >
                      {grp.accountCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          confirm(
                            `确定删除分组「${grp.name}」吗？（组内账号不会被删除，仅变为未分组）`
                          )
                        ) {
                          onDeleteGroup(grp.id)
                        }
                      }}
                      title="删除此分组"
                      className={`hidden group-hover:inline-flex rounded p-0.5 cursor-pointer ${
                        isSelected
                          ? 'text-white/80 hover:bg-white/20'
                          : 'text-slate-400 hover:bg-slate-300/60 hover:text-rose-600'
                      }`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* 标签池 */}
        <div>
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              多维标签
            </span>
            <button
              type="button"
              onClick={() => setAddingTag((v) => !v)}
              title="新建标签"
              className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          {addingTag && (
            <div className="mb-2 rounded-xl border border-slate-200 bg-white p-2.5 shadow-xs space-y-2">
              <input
                type="text"
                autoFocus
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submitNewTag()}
                placeholder="标签名，如：美区 / 已绑卡"
                className="w-full rounded-md border border-slate-200 px-2 py-1 text-xs outline-none focus:border-blue-500"
              />
              <div className="flex items-center justify-between">
                <div className="flex gap-1">
                  {PRESET_COLORS.slice(0, 6).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewTagColor(c)}
                      className={`h-4 w-4 rounded-full cursor-pointer ${
                        newTagColor === c ? 'ring-2 ring-offset-1 ring-slate-700' : ''
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setAddingTag(false)}
                    className="rounded px-2 py-0.5 text-xs text-slate-500 hover:bg-slate-100 cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={submitNewTag}
                    className="rounded bg-blue-600 px-2 py-0.5 text-xs text-white hover:bg-blue-500 cursor-pointer"
                  >
                    添加
                  </button>
                </div>
              </div>
            </div>
          )}

          {tags.length === 0 ? (
            <p className="px-2 text-xs text-slate-400">暂无标签，点击右上角 + 创建</p>
          ) : (
            <div className="flex flex-wrap gap-1.5 px-1">
              {tags.map((t) => {
                const active = selectedTagIds.includes(t.id)
                return (
                  <span
                    key={t.id}
                    className={`group inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${
                      active
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleTagFilter(t.id)}
                      className="inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Tag className="h-2.5 w-2.5" style={{ color: active ? '#fff' : t.color }} />
                      <span>{t.name}</span>
                      {t.accountCount !== undefined && (
                        <span className="opacity-65">({t.accountCount})</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`确定删除标签「${t.name}」吗？`)) {
                          onDeleteTag(t.id)
                        }
                      }}
                      className="hidden group-hover:inline-flex opacity-60 hover:opacity-100 cursor-pointer"
                      title="删除标签"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* 底部安全锁状态栏 */}
      <div className="border-t border-slate-200/80 bg-white/70 p-2.5">
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={onOpenSecuritySettings}
            className="flex flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-700 transition hover:bg-slate-200/60 cursor-pointer"
          >
            {vaultStatus.masterPasswordEnabled ? (
              <Shield className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-500" />
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">
                {vaultStatus.masterPasswordEnabled ? '主密码锁已启用' : '安全设置 (未设锁)'}
              </div>
              <div className="truncate text-[10px] text-slate-400">
                AES-256 本地密文存储
              </div>
            </div>
            <Settings className="h-3.5 w-3.5 text-slate-400" />
          </button>

          {vaultStatus.masterPasswordEnabled && (
            <button
              type="button"
              onClick={onLockNow}
              title="立即锁屏"
              className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5 text-slate-600" />
              <span>锁定</span>
            </button>
          )}
        </div>
      </div>
    </aside>
  )
}
