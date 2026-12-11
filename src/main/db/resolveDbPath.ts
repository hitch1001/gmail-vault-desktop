import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

export interface ResolveDbPathEnv {
  isPackaged: boolean
  platform: NodeJS.Platform
  exePath: string
  resourcesPath: string
  userDataDir: string
  appDataDir: string
}

const DB_FILENAME = 'gmail-vault.sqlite'

export function resolveDbFilePath(env: ResolveDbPathEnv): string {
  const seedDbPath = join(env.resourcesPath, 'seed-data', DB_FILENAME)

  // 1. Windows 打包绿色版优先支持同级便携目录 ./data/gmail-vault.sqlite（拷走整个文件夹即带走全部数据）
  if (env.isPackaged && env.platform === 'win32') {
    const exeDir = dirname(env.exePath)
    const portableDataDir = join(exeDir, 'data')
    const portableDbPath = join(portableDataDir, DB_FILENAME)

    if (existsSync(portableDbPath)) {
      return portableDbPath
    }
    if (existsSync(portableDataDir)) {
      if (existsSync(seedDbPath)) {
        copyFileSync(seedDbPath, portableDbPath)
      }
      return portableDbPath
    }
  }

  // 2. 标准 userData 路径，首次启动自动继承开发态旧库或打包内置的种子库
  const targetDbPath = join(env.userDataDir, DB_FILENAME)
  if (existsSync(targetDbPath)) {
    return targetDbPath
  }

  mkdirSync(env.userDataDir, { recursive: true })

  const legacyDevDbPath = join(env.appDataDir, 'gmail-vault-desktop', DB_FILENAME)
  if (legacyDevDbPath !== targetDbPath && existsSync(legacyDevDbPath)) {
    copyFileSync(legacyDevDbPath, targetDbPath)
    return targetDbPath
  }

  if (existsSync(seedDbPath)) {
    copyFileSync(seedDbPath, targetDbPath)
    return targetDbPath
  }

  return targetDbPath
}
