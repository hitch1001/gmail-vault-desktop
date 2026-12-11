import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import type {
  AccountFilter,
  AccountListItem,
  AccountStats,
  BatchAccountAction,
  ClipboardParseResult,
  GroupItem,
  ParsedAccountItem,
  TagItem,
  TotpTokenResult,
  VaultStatus
} from '@shared/types/account'
import { extractErrorMessage } from './utils/format'
import { LockScreen } from './components/LockScreen'
import { Sidebar } from './components/Sidebar'
import { AccountTable } from './components/AccountTable'
import { AccountDrawer } from './components/AccountDrawer'
import { ImportModal } from './components/ImportModal'
import { ExportModal } from './components/ExportModal'
import { SecuritySettingsModal } from './components/SecuritySettingsModal'
import { AutomationModal } from './components/AutomationModal'
import { HealthCheckModal } from './components/HealthCheckModal'
import type { AutomationMode } from '@shared/types/automation'

const EMPTY_STATS: AccountStats = {
  total: 0,
  byStatus: { active: 0, unverified: 0, locked: 0, disabled: 0, archived: 0 },
  withTotp: 0,
  withOauth: 0,
  withImap: 0,
  ungrouped: 0,
  checkedCount: 0,
  agyEligible: 0,
  inFamily: 0
}

export function App() {
  const [vaultStatus, setVaultStatus] = useState<VaultStatus | null>(null)
  const [accounts, setAccounts] = useState<AccountListItem[]>([])
  const [stats, setStats] = useState<AccountStats>(EMPTY_STATS)
  const [groups, setGroups] = useState<GroupItem[]>([])
  const [tags, setTags] = useState<TagItem[]>([])

  const [filter, setFilter] = useState<AccountFilter>({
    keyword: '',
    groupId: 'all',
    status: 'all',
    credentialFilter: 'all',
    tagIds: []
  })

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  // 实时 2FA 动态码状态
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000))
  const [totpMap, setTotpMap] = useState<Record<string, TotpTokenResult>>({})

  // 弹窗与抽屉状态
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null)
  const [initialDrawerParsed, setInitialDrawerParsed] = useState<ParsedAccountItem | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [initialImportText, setInitialImportText] = useState<string>('')
  const [exportOpen, setExportOpen] = useState(false)
  const [securityOpen, setSecurityOpen] = useState(false)
  const [automationOpen, setAutomationOpen] = useState(false)
  const [automationMode, setAutomationMode] = useState<AutomationMode>('family_invite')
  const [automationAccounts, setAutomationAccounts] = useState<AccountListItem[]>([])
  const [quickLoggingInId, setQuickLoggingInId] = useState<string | null>(null)
  const [healthModalOpen, setHealthModalOpen] = useState(false)
  const [healthPreselected, setHealthPreselected] = useState<AccountListItem[] | null>(null)
  const [quickCheckingId, setQuickCheckingId] = useState<string | null>(null)

  // 剪贴板自动识别状态
  const [detectedClipboard, setDetectedClipboard] = useState<ClipboardParseResult | null>(null)
  const dismissedClipTextRef = useRef<string>('')

  // 全局轻提示
  const [toast, setToast] = useState<string | null>(null)

  const notify = useCallback((msg: string) => {
    setToast(msg)
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 2600)
    return () => clearTimeout(timer)
  }, [toast])

  // 每秒更新一次本地时钟，用于驱动 30s 倒计时动画和跨周期刷新动态码
  useEffect(() => {
    const timer = setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000))
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  const remainingSeconds = 30 - (nowSec % 30)
  const totpWindowIndex = Math.floor(nowSec / 30)

  const reloadWorkspaceData = useCallback(
    async (activeFilter: AccountFilter = filter) => {
      const [accList, accStats, grpList, tagList] = await Promise.all([
        window.vaultApi.listAccounts(activeFilter),
        window.vaultApi.getAccountStats(),
        window.vaultApi.listGroups(),
        window.vaultApi.listTags()
      ])
      setAccounts(accList)
      setStats(accStats)
      setGroups(grpList)
      setTags(tagList)
    },
    [filter]
  )

  // 初始化读取锁状态 + 监听自动锁屏事件
  useEffect(() => {
    window.vaultApi.getVaultStatus().then((st) => {
      setVaultStatus(st)
      if (st.unlocked) {
        reloadWorkspaceData()
      }
    })

    const unsubscribeLock = window.vaultApi.onAutoLocked(() => {
      window.vaultApi.getVaultStatus().then(setVaultStatus)
      setAccounts([])
      setTotpMap({})
      notify('因长时间未操作，保险库已自动锁定')
    })

    const unsubscribeHealth = window.vaultApi.onAccountHealthUpdated(() => {
      reloadWorkspaceData()
    })

    return () => {
      unsubscribeLock()
      unsubscribeHealth()
    }
  }, [notify, reloadWorkspaceData])

  // 自动检测剪贴板中的复制账号串（解锁后及每次切回桌面窗口时自动扫描）
  const scanClipboardSilently = useCallback(async () => {
    if (!vaultStatus?.unlocked) return
    try {
      const res = await window.vaultApi.parseClipboardText()
      if (
        res.recognized &&
        res.newCount > 0 &&
        res.rawText !== dismissedClipTextRef.current
      ) {
        setDetectedClipboard(res)
      } else {
        setDetectedClipboard(null)
      }
    } catch {
      // ignore silent clipboard check failure
    }
  }, [vaultStatus?.unlocked])

  useEffect(() => {
    if (!vaultStatus?.unlocked) return
    scanClipboardSilently()
    const onFocus = () => {
      scanClipboardSilently()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [vaultStatus?.unlocked, scanClipboardSilently])

  // 主工作台直接按 ⌘V / Ctrl+V 时（无输入框聚焦且无弹窗打开），自动识别粘贴内容
  useEffect(() => {
    if (!vaultStatus?.unlocked) return
    const onGlobalPaste = async (e: ClipboardEvent) => {
      if (
        drawerOpen ||
        importOpen ||
        exportOpen ||
        securityOpen ||
        automationOpen ||
        healthModalOpen
      ) {
        return
      }
      const active = document.activeElement
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT')
      ) {
        return
      }
      const text = e.clipboardData?.getData('text') ?? ''
      if (!text.trim()) return
      const res = await window.vaultApi.parseAccountText(text)
      if (!res.recognized || res.accounts.length === 0) return

      e.preventDefault()
      dismissedClipTextRef.current = res.rawText
      setDetectedClipboard(null)

      if (res.accounts.length === 1) {
        setEditingAccountId(null)
        setInitialDrawerParsed(res.accounts[0])
        setDrawerOpen(true)
        notify(`已自动识别账号：${res.accounts[0].email}`)
      } else {
        setInitialImportText(res.rawText)
        setImportOpen(true)
        notify(`已识别 ${res.accounts.length} 条账号，请确认导入`)
      }
    }
    window.addEventListener('paste', onGlobalPaste)
    return () => window.removeEventListener('paste', onGlobalPaste)
  }, [
    vaultStatus?.unlocked,
    drawerOpen,
    importOpen,
    exportOpen,
    securityOpen,
    automationOpen,
    healthModalOpen,
    notify
  ])

  // 当筛选条件变化时重新拉取列表
  useEffect(() => {
    if (!vaultStatus?.unlocked) return
    window.vaultApi.listAccounts(filter).then(setAccounts)
  }, [filter, vaultStatus?.unlocked])

  // 计算列表内配置了 2FA 的账号 ID 集合，每进入新的 30 秒时间窗口自动向主进程刷新一次验证码
  const totpAccountIdsKey = useMemo(
    () =>
      accounts
        .filter((a) => a.hasTotp)
        .map((a) => a.id)
        .join(','),
    [accounts]
  )

  useEffect(() => {
    if (!vaultStatus?.unlocked || !totpAccountIdsKey) {
      setTotpMap({})
      return
    }
    const ids = totpAccountIdsKey.split(',').filter(Boolean)
    window.vaultApi.getBatchTotpCodes(ids).then(setTotpMap)
  }, [vaultStatus?.unlocked, totpAccountIdsKey, totpWindowIndex])

  // 根据最新的倒计时同步每个动态码的 remainingSeconds
  const liveTotpMap = useMemo(() => {
    const next: Record<string, TotpTokenResult> = {}
    for (const [id, token] of Object.entries(totpMap)) {
      const rem = token.period - (nowSec % token.period)
      next[id] = { ...token, remainingSeconds: rem }
    }
    return next
  }, [totpMap, nowSec])

  if (!vaultStatus) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-50 text-xs text-slate-400">
        正在初始化本地安全存储...
      </div>
    )
  }

  if (!vaultStatus.unlocked) {
    return (
      <LockScreen
        onUnlock={async (pwd) => {
          const st = await window.vaultApi.unlockVault(pwd)
          setVaultStatus(st)
          await reloadWorkspaceData()
          notify('解锁成功')
        }}
      />
    )
  }

  const handleFilterChange = (patch: Partial<AccountFilter>) => {
    setFilter((prev) => ({ ...prev, ...patch }))
    setSelectedIds(new Set())
  }

  const handleCopyField = async (
    accountId: string,
    field: 'email' | 'password' | 'recoveryEmail' | 'totpCode'
  ) => {
    try {
      const res = await window.vaultApi.copyAccountField(accountId, field)
      notify(`已复制：${res.copiedValuePreview}`)
    } catch (err) {
      notify(extractErrorMessage(err))
    }
  }

  const handleBatchAction = async (action: BatchAccountAction) => {
    try {
      const res = await window.vaultApi.batchAction(action)
      setSelectedIds(new Set())
      await reloadWorkspaceData()
      notify(`批量操作成功，影响 ${res.affected} 个账号`)
    } catch (err) {
      notify(extractErrorMessage(err))
    }
  }

  const handleSmartClipboardPaste = async () => {
    try {
      const res = await window.vaultApi.parseClipboardText()
      if (!res.recognized || res.accounts.length === 0) {
        notify('剪贴板未识别到账号串（支持如 邮箱---密码---辅助邮箱---2FA密钥）')
        return
      }
      dismissedClipTextRef.current = res.rawText
      setDetectedClipboard(null)

      if (res.accounts.length === 1) {
        setEditingAccountId(null)
        setInitialDrawerParsed(res.accounts[0])
        setDrawerOpen(true)
        notify(`已识别并填入：${res.accounts[0].email}`)
      } else {
        setInitialImportText(res.rawText)
        setImportOpen(true)
        notify(`已识别 ${res.accounts.length} 条账号数据`)
      }
    } catch (err) {
      notify(extractErrorMessage(err))
    }
  }

  const handleQuickSaveDetected = async () => {
    if (!detectedClipboard) return
    try {
      const defaultGroupId = groups[0]?.id ?? null
      const newAccounts = detectedClipboard.accounts.filter((a) => !a.alreadyExists)
      let added = 0
      for (const acc of newAccounts) {
        await window.vaultApi.upsertAccount({
          email: acc.email,
          password: acc.password,
          recoveryEmail: acc.recoveryEmail,
          recoveryPhone: acc.recoveryPhone,
          totpSecret: acc.totpSecret,
          oauthClientId: acc.oauthClientId,
          oauthRefreshToken: acc.oauthRefreshToken,
          imapAppPassword: acc.imapAppPassword,
          notes: acc.notes,
          groupId: defaultGroupId,
          status: 'active'
        })
        added++
      }
      dismissedClipTextRef.current = detectedClipboard.rawText
      setDetectedClipboard(null)
      await reloadWorkspaceData()
      notify(`已自动入库 ${added} 个 Gmail 账号`)
    } catch (err) {
      notify(extractErrorMessage(err))
    }
  }

  const handleReviewDetected = () => {
    if (!detectedClipboard) return
    const snapshot = detectedClipboard
    dismissedClipTextRef.current = snapshot.rawText
    setDetectedClipboard(null)

    if (snapshot.accounts.length === 1) {
      setEditingAccountId(null)
      setInitialDrawerParsed(snapshot.accounts[0])
      setDrawerOpen(true)
    } else {
      setInitialImportText(snapshot.rawText)
      setImportOpen(true)
    }
  }

  const handleDismissDetected = () => {
    if (detectedClipboard) {
      dismissedClipTextRef.current = detectedClipboard.rawText
    }
    setDetectedClipboard(null)
  }

  const handleQuickLogin = async (acc: AccountListItem) => {
    setQuickLoggingInId(acc.id)
    notify(`正在启动独立 Chrome 并自动登录 ${acc.email}...`)
    try {
      const savedProxy = localStorage.getItem('gmail_vault_proxy') ?? ''
      const res = await window.vaultApi.startAutomation({
        accountIds: [acc.id],
        mode: 'login_only',
        closePaymentsProfile: false,
        inviteeEmailsRaw: '',
        proxyServer: savedProxy.trim() || undefined,
        autoCloseBrowser: false
      })
      const outcome = res.outcomes[0]
      if (outcome?.success) {
        notify(`${acc.email} 一键自动登录完成！`)
      } else if (outcome?.errorMessage) {
        notify(`登录中断：${outcome.errorMessage}`)
      }
    } catch (err) {
      notify(extractErrorMessage(err))
    } finally {
      setQuickLoggingInId(null)
    }
  }

  const handleQuickCheckOne = async (acc: AccountListItem) => {
    setQuickCheckingId(acc.id)
    notify(`正在主动巡检 ${acc.email} (登录 / Antigravity / 家庭组)...`)
    try {
      const savedProxy = localStorage.getItem('gmail_vault_proxy') ?? ''
      const res = await window.vaultApi.startHealthCheck({
        accountIds: [acc.id],
        proxyServer: savedProxy.trim() || undefined,
        headless: false,
        autoCloseBrowser: true
      })
      await reloadWorkspaceData()
      const o = res.outcomes[0]
      if (o?.loginStatus === 'ok') {
        notify(
          `${acc.email} 检测通过 | AGY: ${o.antigravityDetail} | 家庭组: ${o.familyDetail}`
        )
      } else {
        notify(`${acc.email} 检测未通过：${o?.errorMessage || o?.loginStatus}`)
      }
    } catch (err) {
      notify(extractErrorMessage(err))
    } finally {
      setQuickCheckingId(null)
    }
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-white">
      <Sidebar
        stats={stats}
        groups={groups}
        tags={tags}
        filter={filter}
        vaultStatus={vaultStatus}
        onFilterChange={handleFilterChange}
        onCreateGroup={async (name, color) => {
          await window.vaultApi.upsertGroup({ name, color })
          await reloadWorkspaceData()
          notify(`已创建分组「${name}」`)
        }}
        onDeleteGroup={async (id) => {
          await window.vaultApi.deleteGroup(id)
          if (filter.groupId === id) {
            setFilter((prev) => ({ ...prev, groupId: 'all' }))
          }
          await reloadWorkspaceData()
          notify('分组已删除')
        }}
        onCreateTag={async (name, color) => {
          await window.vaultApi.upsertTag({ name, color })
          await reloadWorkspaceData()
          notify(`已创建标签「${name}」`)
        }}
        onDeleteTag={async (id) => {
          await window.vaultApi.deleteTag(id)
          setFilter((prev) => ({
            ...prev,
            tagIds: (prev.tagIds ?? []).filter((t) => t !== id)
          }))
          await reloadWorkspaceData()
          notify('标签已删除')
        }}
        onLockNow={async () => {
          const st = await window.vaultApi.lockVault()
          setVaultStatus(st)
          setAccounts([])
          setTotpMap({})
          setDrawerOpen(false)
        }}
        onOpenSecuritySettings={() => setSecurityOpen(true)}
      />

      <AccountTable
        accounts={accounts}
        groups={groups}
        tags={tags}
        filter={filter}
        selectedIds={selectedIds}
        totpMap={liveTotpMap}
        remainingSeconds={remainingSeconds}
        detectedClipboard={detectedClipboard}
        onFilterChange={handleFilterChange}
        onToggleSelect={(id) => {
          setSelectedIds((prev) => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
          })
        }}
        onToggleSelectAll={() => {
          const allSelected =
            accounts.length > 0 && accounts.every((a) => selectedIds.has(a.id))
          if (allSelected) {
            setSelectedIds(new Set())
          } else {
            setSelectedIds(new Set(accounts.map((a) => a.id)))
          }
        }}
        onClearSelection={() => setSelectedIds(new Set())}
        onCopyField={handleCopyField}
        onSmartClipboardPaste={handleSmartClipboardPaste}
        onQuickSaveDetected={handleQuickSaveDetected}
        onReviewDetected={handleReviewDetected}
        onDismissDetected={handleDismissDetected}
        onOpenCreate={() => {
          setEditingAccountId(null)
          setInitialDrawerParsed(null)
          setDrawerOpen(true)
        }}
        onOpenEdit={(id) => {
          setEditingAccountId(id)
          setInitialDrawerParsed(null)
          setDrawerOpen(true)
        }}
        onQuickLogin={handleQuickLogin}
        onOpenFamilyInvite={(targets) => {
          setAutomationAccounts(targets)
          setAutomationMode('family_invite')
          setAutomationOpen(true)
        }}
        onQuickCheckOne={handleQuickCheckOne}
        onOpenBatchHealthCheck={(preselected) => {
          setHealthPreselected(preselected)
          setHealthModalOpen(true)
        }}
        quickLoggingInId={quickLoggingInId}
        quickCheckingId={quickCheckingId}
        onOpenImport={() => {
          setInitialImportText('')
          setImportOpen(true)
        }}
        onOpenExport={() => setExportOpen(true)}
        onBatchAction={handleBatchAction}
      />

      <AccountDrawer
        open={drawerOpen}
        editingAccountId={editingAccountId}
        initialParsed={initialDrawerParsed}
        groups={groups}
        tags={tags}
        onClose={() => {
          setDrawerOpen(false)
          setInitialDrawerParsed(null)
        }}
        onSaved={async () => {
          await reloadWorkspaceData()
          scanClipboardSilently()
        }}
        onDelete={async (id) => {
          await window.vaultApi.batchAction({ type: 'delete', accountIds: [id] })
          await reloadWorkspaceData()
          notify('账号已删除')
        }}
        onCreateTagInline={async (name) => {
          const tag = await window.vaultApi.upsertTag({ name })
          const tagList = await window.vaultApi.listTags()
          setTags(tagList)
          return tag
        }}
        notify={notify}
      />

      <ImportModal
        open={importOpen}
        initialRawText={initialImportText}
        groups={groups}
        onClose={() => {
          setImportOpen(false)
          setInitialImportText('')
        }}
        onImported={async () => {
          await reloadWorkspaceData()
          scanClipboardSilently()
        }}
        notify={notify}
      />

      <ExportModal
        open={exportOpen}
        totalFilteredCount={accounts.length}
        selectedIds={Array.from(selectedIds)}
        filteredIds={accounts.map((a) => a.id)}
        onClose={() => setExportOpen(false)}
        notify={notify}
      />

      <SecuritySettingsModal
        open={securityOpen}
        vaultStatus={vaultStatus}
        onClose={() => setSecurityOpen(false)}
        onStatusUpdated={(next) => setVaultStatus(next)}
        onDatabaseRestored={async (next) => {
          setVaultStatus(next)
          if (next.unlocked) {
            await reloadWorkspaceData()
          } else {
            setAccounts([])
            setTotpMap({})
          }
        }}
        notify={notify}
      />

      <AutomationModal
        open={automationOpen}
        initialMode={automationMode}
        targetAccounts={automationAccounts}
        onClose={() => setAutomationOpen(false)}
        notify={notify}
      />

      <HealthCheckModal
        open={healthModalOpen}
        allFilteredAccounts={accounts}
        preselectedAccounts={healthPreselected}
        onClose={() => setHealthModalOpen(false)}
        onFinished={() => reloadWorkspaceData()}
        notify={notify}
      />

      {/* 右下角轻提示 Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-xl">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  )
}
