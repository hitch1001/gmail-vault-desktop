const { execFileSync } = require('node:child_process')
const { copyFileSync, existsSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')

module.exports = async function afterPack(context) {
  const localDbPath = process.env.BUNDLE_LOCAL_DB_PATH

  if (context.electronPlatformName === 'win32' && localDbPath && existsSync(localDbPath)) {
    const portableDataDir = join(context.appOutDir, 'data')
    mkdirSync(portableDataDir, { recursive: true })
    copyFileSync(localDbPath, join(portableDataDir, 'gmail-vault.sqlite'))
  }

  if (context.electronPlatformName === 'darwin') {
    const appName = context.packager.appInfo.productFilename
    const appPath = join(context.appOutDir, `${appName}.app`)

    if (localDbPath && existsSync(localDbPath)) {
      const seedDir = join(appPath, 'Contents', 'Resources', 'seed-data')
      mkdirSync(seedDir, { recursive: true })
      copyFileSync(localDbPath, join(seedDir, 'gmail-vault.sqlite'))
    }

    execFileSync('xattr', ['-cr', appPath])
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath])
  }
}
