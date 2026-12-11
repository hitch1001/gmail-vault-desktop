import { useEffect, useState, type ClipboardEvent, type FormEvent } from 'react'
import {
  ClipboardPaste,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import type {
  AccountDetail,
  AccountStatus,
  AccountUpsertInput,
  AuthProtocol,
  GroupItem,
  ParsedAccountItem,
  TagItem,
  TotpTokenResult
} from '@shared/types/account'
import {
  AUTH_PROTOCOL_LABELS,
  STATUS_META,
  extractErrorMessage,
  generateRandomPassword
} from '../utils/format'

interface AccountDrawerProps {
  open: boolean
  editingAccountId: string | null
  initialParsed?: ParsedAccountItem | null
  groups: GroupItem[]
  tags: TagItem[]
  onClose: () => void
  onSaved: () => Promise<void>
  onDelete: (id: string) => Promise<void>
  onCreateTagInline: (name: string) => Promise<TagItem>
  notify: (msg: string) => void
}

export function AccountDrawer({
  open,
  editingAccountId,
  initialParsed,
  groups,
  tags,
  onClose,
  onSaved,
  onDelete,
  onCreateTagInline,
  notify
}: AccountDrawerProps) {
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [recoveryEmail, setRecoveryEmail] = useState('')
  const [recoveryPhone, setRecoveryPhone] = useState('')
  const [groupId, setGroupId] = useState<string>('')
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([])
  const [status, setStatus] = useState<AccountStatus>('active')
  const [notes, setNotes] = useState('')

  const [totpSecret, setTotpSecret] = useState('')
  const [totpPreview, setTotpPreview] = useState<TotpTokenResult | null>(null)
  const [totpError, setTotpError] = useState<string | null>(null)
  const [backupCodes, setBackupCodes] = useState('')

  const [authType, setAuthType] = useState<AuthProtocol>('none')
  const [oauthClientId, setOauthClientId] = useState('')
  const [oauthClientSecret, setOauthClientSecret] = useState('')
  const [oauthRefreshToken, setOauthRefreshToken] = useState('')
  const [imapAppPassword, setImapAppPassword] = useState('')
  const [showTokens, setShowTokens] = useState(false)

  const [inlineTagName, setInlineTagName] = useState('')
  const [quickPasteInput, setQuickPasteInput] = useState('')
  const [loadedHealthSnapshot, setLoadedHealthSnapshot] = useState<Pick<
    AccountDetail,
    | 'loginStatus'
    | 'antigravityStatus'
    | 'antigravityDetail'
    | 'familyStatus'
    | 'familyMemberCount'
    | 'familyDetail'
    | 'lastCheckedAt'
    | 'lastError'
  > | null>(null)

  const applyParsedItem = (parsed: ParsedAccountItem) => {
    setEmail(parsed.email)
    if (parsed.password) setPassword(parsed.password)
    setRecoveryEmail(parsed.recoveryEmail || '')
    if (parsed.recoveryPhone) setRecoveryPhone(parsed.recoveryPhone)
    if (parsed.totpSecret) setTotpSecret(parsed.totpSecret)
    if (parsed.oauthClientId) setOauthClientId(parsed.oauthClientId)
    if (parsed.oauthRefreshToken) {
      setOauthRefreshToken(parsed.oauthRefreshToken)
      setAuthType('oauth2')
    }
    if (parsed.imapAppPassword) {
      setImapAppPassword(parsed.imapAppPassword)
      if (!parsed.oauthRefreshToken) setAuthType('imap')
    }
    if (parsed.notes) setNotes(parsed.notes)
  }

  useEffect(() => {
    if (!open) return
    setError(null)
    setShowPassword(false)
    setShowTokens(false)
    setQuickPasteInput('')

    if (!editingAccountId) {
      setLoadedHealthSnapshot(null)
      setEmail(initialParsed?.email ?? '')
      setPassword(initialParsed?.password ?? '')
      setRecoveryEmail(initialParsed?.recoveryEmail ?? '')
      setRecoveryPhone(initialParsed?.recoveryPhone ?? '')
      setGroupId(groups[0]?.id ?? '')
      setSelectedTagIds([])
      setStatus('active')
      setNotes(initialParsed?.notes ?? '')
      setTotpSecret(initialParsed?.totpSecret ?? '')
      setTotpPreview(null)
      setTotpError(null)
      setBackupCodes('')
      setAuthType(
        initialParsed?.oauthRefreshToken
          ? 'oauth2'
          : initialParsed?.imapAppPassword
            ? 'imap'
            : 'none'
      )
      setOauthClientId(initialParsed?.oauthClientId ?? '')
      setOauthClientSecret('')
      setOauthRefreshToken(initialParsed?.oauthRefreshToken ?? '')
      setImapAppPassword(initialParsed?.imapAppPassword ?? '')
      return
    }

    setLoading(true)
    window.vaultApi
      .getAccountDetail(editingAccountId)
      .then((detail) => {
        setEmail(detail.email)
        setPassword(detail.password)
        setRecoveryEmail(detail.recoveryEmail)
        setRecoveryPhone(detail.recoveryPhone)
        setGroupId(detail.groupId ?? '')
        setSelectedTagIds(detail.tags.map((t) => t.id))
        setStatus(detail.status)
        setNotes(detail.notes)
        setTotpSecret(detail.totpSecret)
        setBackupCodes(detail.backupCodes)
        setAuthType(detail.authType)
        setOauthClientId(detail.oauthClientId)
        setOauthClientSecret(detail.oauthClientSecret)
        setOauthRefreshToken(detail.oauthRefreshToken)
        setImapAppPassword(detail.imapAppPassword)
        setLoadedHealthSnapshot({
          loginStatus: detail.loginStatus,
          antigravityStatus: detail.antigravityStatus,
          antigravityDetail: detail.antigravityDetail,
          familyStatus: detail.familyStatus,
          familyMemberCount: detail.familyMemberCount,
          familyDetail: detail.familyDetail,
          lastCheckedAt: detail.lastCheckedAt,
          lastError: detail.lastError
        })
      })
      .catch((err) => setError(extractErrorMessage(err)))
      .finally(() => setLoading(false))
  }, [open, editingAccountId, initialParsed, groups])

  // 实时预览正在输入的 2FA 密钥
  useEffect(() => {
    if (!open || !totpSecret.trim()) {
      setTotpPreview(null)
      setTotpError(null)
      return
    }

    let cancelled = false
    const refresh = () => {
      window.vaultApi
        .previewTotpSecret(totpSecret)
        .then((res) => {
          if (!cancelled) {
            setTotpPreview(res)
            setTotpError(null)
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setTotpPreview(null)
            setTotpError(extractErrorMessage(err))
          }
        })
    }

    refresh()
    const timer = setInterval(refresh, 1000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [open, totpSecret])

  if (!open) return null

  const toggleTag = (tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    )
  }

  const handleAddInlineTag = async () => {
    if (!inlineTagName.trim()) return
    const created = await onCreateTagInline(inlineTagName.trim())
    setSelectedTagIds((prev) =>
      prev.includes(created.id) ? prev : [...prev, created.id]
    )
    setInlineTagName('')
  }

  const handleSmartRecognizeText = async (raw: string): Promise<boolean> => {
    const res = await window.vaultApi.parseAccountText(raw)
    if (res.recognized && res.accounts.length > 0) {
      applyParsedItem(res.accounts[0])
      notify(`已自动识别拆分账号：${res.accounts[0].email}`)
      return true
    }
    return false
  }

  const handleReadClipboardAndFill = async () => {
    const res = await window.vaultApi.parseClipboardText()
    if (!res.recognized || res.accounts.length === 0) {
      setError('剪贴板中未检测到可识别的账号串（支持如 邮箱---密码---辅助邮箱---2FA密钥）')
      return
    }
    setError(null)
    setQuickPasteInput(res.rawText.split(/\r?\n/)[0] ?? '')
    applyParsedItem(res.accounts[0])
    notify(`已从剪贴板识别填入：${res.accounts[0].email}`)
  }

  const handleEmailPaste = async (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text')
    if (!text || (!text.includes('-') && !text.includes('|') && !text.includes('\t') && !text.includes(':') && !text.includes(' '))) {
      return
    }
    const res = await window.vaultApi.parseAccountText(text)
    if (res.recognized && res.accounts.length > 0) {
      e.preventDefault()
      applyParsedItem(res.accounts[0])
      notify(`已自动拆分填充邮箱、密码与 2FA 密钥`)
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const payload: AccountUpsertInput = {
        id: editingAccountId ?? undefined,
        email,
        password,
        recoveryEmail,
        recoveryPhone,
        totpSecret,
        backupCodes,
        authType,
        oauthClientId,
        oauthClientSecret,
        oauthRefreshToken,
        imapAppPassword,
        groupId: groupId || null,
        tagIds: selectedTagIds,
        status,
        notes
      }
      await window.vaultApi.upsertAccount(payload)
      await onSaved()
      notify(editingAccountId ? '账号信息已更新' : '新 Gmail 账号已保存')
      onClose()
    } catch (err) {
      setError(extractErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/35 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
        {/* 抽屉头部 */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {editingAccountId ? '编辑 Gmail 账号资产' : '新建 Gmail 账号资产'}
            </h2>
            <p className="text-xs text-slate-500">
              密码、2FA 密钥与连接令牌均经 AES-256-GCM 加密后存储于本地
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading ? (
          <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
            正在读取并解密账号详情...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5 text-xs">
              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  {error}
                </div>
              )}

              {/* 编辑态展示最近一次 Google 账号巡检状态详情卡片 */}
              {editingAccountId && loadedHealthSnapshot && (
                <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/90 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">
                      Google 账号信息巡检报告
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {loadedHealthSnapshot.lastCheckedAt
                        ? `检测于 ${new Date(loadedHealthSnapshot.lastCheckedAt).toLocaleString('zh-CN')}`
                        : '尚未执行主动检测'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-0.5">
                    <div className="rounded-lg border border-slate-200/80 bg-white p-2.5">
                      <div className="text-[10px] text-slate-400">正常登录状态</div>
                      <div className="mt-0.5 font-semibold text-slate-800">
                        {loadedHealthSnapshot.loginStatus === 'ok'
                          ? '可正常登录'
                          : loadedHealthSnapshot.loginStatus === 'wrong_password'
                            ? '密码错误'
                            : loadedHealthSnapshot.loginStatus === 'risk_challenge'
                              ? '触发验证/风控'
                              : loadedHealthSnapshot.loginStatus === 'disabled'
                                ? '账号已封禁停用'
                                : loadedHealthSnapshot.loginStatus === 'error'
                                  ? '检测异常'
                                  : '未检测'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-white p-2.5">
                      <div className="text-[10px] text-slate-400">Antigravity 可用性</div>
                      <div className="mt-0.5 font-semibold text-slate-800">
                        {loadedHealthSnapshot.antigravityStatus === 'eligible'
                          ? loadedHealthSnapshot.antigravityDetail || '可用'
                          : loadedHealthSnapshot.antigravityStatus === 'ineligible'
                            ? loadedHealthSnapshot.antigravityDetail || '不可用'
                            : '未检测'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-white p-2.5">
                      <div className="text-[10px] text-slate-400">家庭组与成员人数</div>
                      <div className="mt-0.5 font-semibold text-slate-800">
                        {loadedHealthSnapshot.familyStatus === 'manager' ||
                        loadedHealthSnapshot.familyStatus === 'member'
                          ? loadedHealthSnapshot.familyDetail ||
                            `${loadedHealthSnapshot.familyMemberCount}/6人`
                          : loadedHealthSnapshot.familyStatus === 'none'
                            ? '未加入 (0人)'
                            : '未检测'}
                      </div>
                    </div>
                  </div>
                  {loadedHealthSnapshot.lastError && (
                    <div className="text-[11px] text-rose-600">
                      异常详情：{loadedHealthSnapshot.lastError}
                    </div>
                  )}
                </section>
              )}

              {/* 智能粘贴自动识别卡片 */}
              {!editingAccountId && (
                <section className="space-y-2.5 rounded-xl border border-indigo-200/80 bg-indigo-50/45 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-semibold text-indigo-950">
                      <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                      复制整串账号自动识别
                    </span>
                    <button
                      type="button"
                      onClick={handleReadClipboardAndFill}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white shadow-2xs hover:bg-indigo-500 cursor-pointer"
                    >
                      <ClipboardPaste className="h-3 w-3" />
                      一键读取剪贴板填入
                    </button>
                  </div>
                  <input
                    type="text"
                    value={quickPasteInput}
                    onChange={async (e) => {
                      const val = e.target.value
                      setQuickPasteInput(val)
                      if (val.trim()) {
                        await handleSmartRecognizeText(val)
                      }
                    }}
                    placeholder="粘贴如：example@gmail.com---密码---null---JBSWY3DPEHPK3PXP... 自动拆分各字段"
                    className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-800 placeholder-slate-400 outline-none focus:border-indigo-500"
                  />
                </section>
              )}

              {/* 分区 1: 基础台账 */}
              <section className="space-y-3.5 rounded-xl border border-slate-200/90 bg-slate-50/50 p-4">
                <h3 className="font-semibold text-slate-800">1. 基础账号台账</h3>

                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <label className="mb-1 block font-medium text-slate-700">
                      Gmail 邮箱地址 <span className="text-rose-500">*</span>
                      <span className="ml-2 text-[11px] font-normal text-slate-400">
                        (支持直接在此粘贴整串账号自动拆分)
                      </span>
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onPaste={handleEmailPaste}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="example@gmail.com"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="col-span-2">
                    <div className="mb-1 flex items-center justify-between">
                      <label className="font-medium text-slate-700">登录密码</label>
                      <button
                        type="button"
                        onClick={() => {
                          setPassword(generateRandomPassword(16))
                          setShowPassword(true)
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
                      >
                        <RefreshCw className="h-3 w-3" />
                        随机生成强密码
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="输入或粘贴账号密码..."
                        className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-3 pr-9 font-mono text-xs outline-none focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      辅助邮箱
                    </label>
                    <input
                      type="text"
                      value={recoveryEmail}
                      onChange={(e) => setRecoveryEmail(e.target.value)}
                      placeholder="recovery@outlook.com"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      辅助手机号
                    </label>
                    <input
                      type="text"
                      value={recoveryPhone}
                      onChange={(e) => setRecoveryPhone(e.target.value)}
                      placeholder="+1 202..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      所属分组
                    </label>
                    <select
                      value={groupId}
                      onChange={(e) => setGroupId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500"
                    >
                      <option value="">未分组</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      账号状态
                    </label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as AccountStatus)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500"
                    >
                      {(Object.keys(STATUS_META) as AccountStatus[]).map((st) => (
                        <option key={st} value={st}>
                          {STATUS_META[st].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-2">
                    <label className="mb-1.5 block font-medium text-slate-700">
                      多维标签
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {tags.map((t) => {
                        const checked = selectedTagIds.includes(t.id)
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => toggleTag(t.id)}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                              checked
                                ? 'text-white shadow-2xs'
                                : 'border border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                            }`}
                            style={checked ? { backgroundColor: t.color } : undefined}
                          >
                            {t.name}
                          </button>
                        )
                      })}

                      <div className="inline-flex items-center gap-1">
                        <input
                          type="text"
                          value={inlineTagName}
                          onChange={(e) => setInlineTagName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              handleAddInlineTag()
                            }
                          }}
                          placeholder="+ 新标签"
                          className="w-20 rounded-full border border-dashed border-slate-300 bg-white px-2.5 py-0.5 text-[11px] outline-none focus:border-blue-500"
                        />
                        {inlineTagName.trim() && (
                          <button
                            type="button"
                            onClick={handleAddInlineTag}
                            className="rounded-full bg-blue-600 p-1 text-white cursor-pointer"
                          >
                            <Plus className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="col-span-2">
                    <label className="mb-1 block font-medium text-slate-700">
                      状态备注
                    </label>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="记录注册地区、绑卡信息、用途说明等..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              </section>

              {/* 分区 2: 内置 2FA 两步验证 */}
              <section className="space-y-3.5 rounded-xl border border-blue-200/70 bg-blue-50/30 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <ShieldCheck className="h-4 w-4 text-blue-600" />
                    2. 内置 2FA 动态验证码 (TOTP)
                  </h3>
                  {totpPreview && (
                    <span className="rounded-lg bg-blue-600 px-2.5 py-1 font-mono text-xs font-bold tracking-widest text-white shadow-2xs">
                      {totpPreview.code.slice(0, 3)} {totpPreview.code.slice(3)} (
                      {totpPreview.remainingSeconds}s)
                    </span>
                  )}
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    2FA 密钥 (Base32 字符串或 otpauth:// 链接)
                  </label>
                  <input
                    type="text"
                    value={totpSecret}
                    onChange={(e) => setTotpSecret(e.target.value)}
                    placeholder="如：JBSWY3DPEHPK3PXP 或 otpauth://totp/..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-blue-500"
                  />
                  {totpError && (
                    <p className="mt-1 text-[11px] text-rose-600">{totpError}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    Google 8 位备用验证码 (可选)
                  </label>
                  <textarea
                    rows={2}
                    value={backupCodes}
                    onChange={(e) => setBackupCodes(e.target.value)}
                    placeholder="每行或空格分隔保存一次性 8 位备用码..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-blue-500"
                  />
                </div>
              </section>

              {/* 分区 3: 多协议收信凭证保存（面向二期无缝启用） */}
              <section className="space-y-3.5 rounded-xl border border-slate-200/90 bg-slate-50/50 p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="flex items-center gap-1.5 font-semibold text-slate-800">
                      <KeyRound className="h-4 w-4 text-violet-600" />
                      3. 收信连接凭证 (OAuth2 / IMAP)
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      首期安全加密保存凭证字段，二期升级收信模块后可直接拉取验证码与检测状态
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTokens((v) => !v)}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showTokens ? '隐藏密钥' : '显示密钥'}
                  </button>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    首选连接协议
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['none', 'oauth2', 'imap'] as AuthProtocol[]).map((proto) => (
                      <button
                        key={proto}
                        type="button"
                        onClick={() => setAuthType(proto)}
                        className={`rounded-lg border py-1.5 text-center text-xs font-medium transition cursor-pointer ${
                          authType === proto
                            ? 'border-blue-600 bg-blue-50 text-blue-700'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {AUTH_PROTOCOL_LABELS[proto]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <label className="mb-1 block font-medium text-slate-700">
                      OAuth2 Refresh Token
                    </label>
                    <input
                      type={showTokens ? 'text' : 'password'}
                      value={oauthRefreshToken}
                      onChange={(e) => setOauthRefreshToken(e.target.value)}
                      placeholder="1//0g..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-blue-500"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      OAuth2 Client ID
                    </label>
                    <input
                      type="text"
                      value={oauthClientId}
                      onChange={(e) => setOauthClientId(e.target.value)}
                      placeholder="xxx.apps.googleusercontent.com"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-blue-500"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      OAuth2 Client Secret
                    </label>
                    <input
                      type={showTokens ? 'text' : 'password'}
                      value={oauthClientSecret}
                      onChange={(e) => setOauthClientSecret(e.target.value)}
                      placeholder="GOCSPX-..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="col-span-2">
                    <label className="mb-1 block font-medium text-slate-700">
                      Google IMAP 16 位应用专用密码 (App Password)
                    </label>
                    <input
                      type={showTokens ? 'text' : 'password'}
                      value={imapAppPassword}
                      onChange={(e) => setImapAppPassword(e.target.value)}
                      placeholder="xxxx xxxx xxxx xxxx"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              </section>
            </div>

            {/* 底部操作栏 */}
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3.5">
              <div>
                {editingAccountId && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (confirm(`确定删除账号 ${email} 吗？`)) {
                        await onDelete(editingAccountId)
                        onClose()
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除此账号
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving || Boolean(totpError)}
                  className="rounded-lg bg-blue-600 px-5 py-2 text-xs font-medium text-white shadow-xs hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? '保存中...' : '加密保存账号'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
