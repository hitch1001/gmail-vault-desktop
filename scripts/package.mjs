import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(__dirname, '..')
const releaseDir = join(projectRoot, 'release')
const stageDir = join(tmpdir(), 'gmail-vault-builder-stage')

const args = process.argv.slice(2)
const withLocalData = args.includes('--with-local-data')
const platformFlags = args.filter((a) => a === '--mac' || a === '--win')
const buildMac = platformFlags.includes('--mac') || platformFlags.length === 0
const buildWin = platformFlags.includes('--win') || platformFlags.length === 0

function detectLocalMacDb() {
  const candidates = [
    join(homedir(), 'Library', 'Application Support', 'gmail-vault-desktop', 'gmail-vault.sqlite'),
    join(homedir(), 'Library', 'Application Support', 'Gmail 邮箱管家', 'gmail-vault.sqlite')
  ]
  let best = null
  let bestMtime = 0
  for (const p of candidates) {
    if (existsSync(p)) {
      const st = statSync(p)
      if (st.size > 0 && st.mtimeMs >= bestMtime) {
        best = p
        bestMtime = st.mtimeMs
      }
    }
  }
  return best
}

const env = {
  ...process.env,
  ELECTRON_MIRROR: process.env.ELECTRON_MIRROR || 'https://npmmirror.com/mirrors/electron/'
}
delete env.ELECTRON_RUN_AS_NODE

if (withLocalData) {
  const localDb = detectLocalMacDb()
  if (!localDb) {
    throw new Error('未在本机找到 gmail-vault.sqlite 数据文件')
  }
  env.BUNDLE_LOCAL_DB_PATH = localDb
  console.log(`==> Detected local database to bundle: ${localDb}`)

  // 同时导出一份独立的轻量级跨电脑数据备份包到 release/本机数据备份/
  const backupDir = join(releaseDir, '本机数据备份')
  mkdirSync(backupDir, { recursive: true })
  const destSqlite = join(backupDir, 'gmail-vault.sqlite')
  copyFileSync(localDb, destSqlite)
  const guide = [
    'Gmail 邮箱管家 — 本机加密数据跨电脑迁移说明',
    '================================================',
    '',
    '一、如果你使用本次打包的 release/GmailVault-1.0.0-win-x64.zip 或 mac.dmg：',
    '   【无需任何导入操作】！你的本机数据库已经直接内置在安装包中：',
    '   - Windows：解压 GmailVault-1.0.0-win-x64.zip 后（数据已位于解压目录的 data/gmail-vault.sqlite），直接双击 GmailVault.exe 打开即有全部账号和 2FA 动态码；后续把整个文件夹拷到 U 盘或别的电脑也能接着用。',
    '   - macOS：在另一台 Mac 安装 GmailVault-1.0.0-mac-arm64.dmg 后首次打开，会自动载入内置的全部账号数据。',
    '',
    '二、如果你以后在某台电脑新增了账号，想只传数据文件（不到 100KB）同步到另一台已装好软件的电脑：',
    '   1. 在旧电脑打开软件左下角「安全设置」-> 点击「打包导出整库 (.sqlite)」。',
    '   2. 把导出的 .sqlite 文件（或本目录下的 gmail-vault.sqlite）发到新电脑：',
    '      - 方法 A（界面一键恢复）：在新电脑打开软件左下角「安全设置」-> 点击「从 .sqlite 恢复整库」，选中该文件即可立即生效。',
    '      - 方法 B（直接放入便携目录）：Windows 下直接覆盖放到 GmailVault.exe 同级的 data\\gmail-vault.sqlite 即可。',
    ''
  ].join('\r\n')
  writeFileSync(join(backupDir, '数据迁移使用说明.txt'), '\uFEFF' + guide, 'utf8')
}

console.log('==> [1/3] Compiling Electron bundles (Main + Preload + Renderer)...')
execFileSync('npm', ['run', 'build'], {
  cwd: projectRoot,
  stdio: 'inherit',
  env
})

rmSync(stageDir, { recursive: true, force: true })
mkdirSync(stageDir, { recursive: true })
mkdirSync(releaseDir, { recursive: true })

const builderBin = join(projectRoot, 'node_modules', '.bin', 'electron-builder')
const builderArgs = [`--config.directories.output=${stageDir}`]
if (buildMac) builderArgs.push('--mac')
if (buildWin) builderArgs.push('--win')

console.log(`==> [2/3] Packaging targets (${builderArgs.slice(1).join(' ')}) in APFS stage...`)
execFileSync(builderBin, builderArgs, {
  cwd: projectRoot,
  stdio: 'inherit',
  env
})

console.log('==> [3/3] Copying release artifacts to project release/ folder...')
const copied = []
for (const name of readdirSync(stageDir)) {
  if (name.endsWith('.dmg') || name.endsWith('.zip') || name.endsWith('.exe')) {
    if (name.endsWith('.blockmap')) continue
    const src = join(stageDir, name)
    if (!statSync(src).isFile()) continue
    const dest = join(releaseDir, name)
    copyFileSync(src, dest)
    const sizeMb = (statSync(dest).size / (1024 * 1024)).toFixed(1)
    copied.push(`${name} (${sizeMb} MB)`)
  }
}

console.log('==> Done! Artifacts in release/:')
for (const item of copied) {
  console.log(`   - ${item}`)
}
