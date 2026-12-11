import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import initSqlJs, { type Database, type SqlValue } from 'sql.js'
import type { VaultMetaStore } from '@main/services/cryptoVault'

const require = createRequire(import.meta.url)

let sqlJsPromise: ReturnType<typeof initSqlJs> | null = null

function getSqlJs() {
  if (!sqlJsPromise) {
    sqlJsPromise = initSqlJs({
      locateFile: (file: string) => {
        const resolved = require.resolve(`sql.js/dist/${file}`)
        const unpacked = resolved.replace('app.asar', 'app.asar.unpacked')
        return existsSync(unpacked) ? unpacked : resolved
      }
    })
  }
  return sqlJsPromise
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS vault_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#3b82f6',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_enc TEXT NOT NULL DEFAULT '',
  recovery_email TEXT NOT NULL DEFAULT '',
  recovery_phone TEXT NOT NULL DEFAULT '',
  totp_secret_enc TEXT NOT NULL DEFAULT '',
  backup_codes_enc TEXT NOT NULL DEFAULT '',
  auth_type TEXT NOT NULL DEFAULT 'none',
  oauth_client_id TEXT NOT NULL DEFAULT '',
  oauth_client_secret_enc TEXT NOT NULL DEFAULT '',
  oauth_refresh_token_enc TEXT NOT NULL DEFAULT '',
  imap_app_password_enc TEXT NOT NULL DEFAULT '',
  group_id TEXT REFERENCES groups(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT NOT NULL DEFAULT '',
  login_status TEXT NOT NULL DEFAULT 'unknown',
  antigravity_status TEXT NOT NULL DEFAULT 'unknown',
  antigravity_detail TEXT NOT NULL DEFAULT '',
  family_status TEXT NOT NULL DEFAULT 'unknown',
  family_member_count INTEGER NOT NULL DEFAULT 0,
  family_invited_count INTEGER NOT NULL DEFAULT 0,
  family_detail TEXT NOT NULL DEFAULT '',
  last_checked_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#6366f1'
);

CREATE TABLE IF NOT EXISTS account_tags (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (account_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_accounts_group_id ON accounts(group_id);
CREATE INDEX IF NOT EXISTS idx_accounts_status ON accounts(status);
CREATE INDEX IF NOT EXISTS idx_account_tags_tag_id ON account_tags(tag_id);
`

export class VaultDatabase {
  private txDepth = 0
  private closed = false

  private constructor(
    private db: Database,
    public readonly filePath: string
  ) {}

  static async open(filePath: string): Promise<VaultDatabase> {
    const SQL = await getSqlJs()
    const dir = dirname(filePath)
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }

    const fileExisted = existsSync(filePath)
    const db = fileExisted ? new SQL.Database(readFileSync(filePath)) : new SQL.Database()

    const instance = new VaultDatabase(db, filePath)
    instance.exec('PRAGMA foreign_keys = ON;')
    instance.migrate()
    if (!fileExisted) {
      instance.persist()
    }
    return instance
  }

  private migrate(): void {
    this.exec(SCHEMA_SQL)
    const versionRow = this.queryOne<{ value: string }>(
      'SELECT value FROM vault_meta WHERE key = ?',
      ['schema_version']
    )

    if (!versionRow) {
      const now = new Date().toISOString()
      const defaults = [
        { id: 'grp-default', name: '默认分组', color: '#3b82f6', order: 0 },
        { id: 'grp-primary', name: '主力账号', color: '#10b981', order: 1 },
        { id: 'grp-nurture', name: '待养号', color: '#f59e0b', order: 2 }
      ]
      this.transaction(() => {
        for (const g of defaults) {
          this.run(
            'INSERT OR IGNORE INTO groups (id, name, color, sort_order, created_at) VALUES (?, ?, ?, ?, ?)',
            [g.id, g.name, g.color, g.order, now]
          )
        }
        this.run('INSERT OR REPLACE INTO vault_meta (key, value) VALUES (?, ?)', [
          'schema_version',
          '2'
        ])
      })
      return
    }

    // 兼容已有的 v1 数据库平滑无损升级到 v2（保留全部原有账号与密文）
    if (Number(versionRow.value) < 2) {
      const existingCols = new Set(
        this.queryAll<{ name: string }>('PRAGMA table_info(accounts)').map((c) => c.name)
      )
      const v2Columns: Array<[string, string]> = [
        ['login_status', "TEXT NOT NULL DEFAULT 'unknown'"],
        ['antigravity_status', "TEXT NOT NULL DEFAULT 'unknown'"],
        ['antigravity_detail', "TEXT NOT NULL DEFAULT ''"],
        ['family_status', "TEXT NOT NULL DEFAULT 'unknown'"],
        ['family_member_count', 'INTEGER NOT NULL DEFAULT 0'],
        ['family_invited_count', 'INTEGER NOT NULL DEFAULT 0'],
        ['family_detail', "TEXT NOT NULL DEFAULT ''"]
      ]
      this.transaction(() => {
        for (const [colName, colDef] of v2Columns) {
          if (!existingCols.has(colName)) {
            this.exec(`ALTER TABLE accounts ADD COLUMN ${colName} ${colDef};`)
          }
        }
        this.run('INSERT OR REPLACE INTO vault_meta (key, value) VALUES (?, ?)', [
          'schema_version',
          '2'
        ])
      })
    }
  }

  exec(sql: string): void {
    this.db.exec(sql)
  }

  run(sql: string, params: SqlValue[] = []): void {
    this.db.run(sql, params)
    if (this.txDepth === 0) {
      this.persist()
    }
  }

  queryAll<T = Record<string, unknown>>(sql: string, params: SqlValue[] = []): T[] {
    const stmt = this.db.prepare(sql)
    try {
      stmt.bind(params)
      const rows: T[] = []
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T)
      }
      return rows
    } finally {
      stmt.free()
    }
  }

  queryOne<T = Record<string, unknown>>(sql: string, params: SqlValue[] = []): T | null {
    const rows = this.queryAll<T>(sql, params)
    return rows[0] ?? null
  }

  transaction<T>(fn: () => T): T {
    const isOuter = this.txDepth === 0
    if (isOuter) {
      this.db.exec('BEGIN TRANSACTION;')
    }
    this.txDepth++
    try {
      const result = fn()
      this.txDepth--
      if (isOuter) {
        this.db.exec('COMMIT;')
        this.persist()
      }
      return result
    } catch (err) {
      this.txDepth--
      if (isOuter) {
        try {
          this.db.exec('ROLLBACK;')
        } catch {
          // ignore rollback error if already rolled back
        }
      }
      throw err
    }
  }

  persist(): void {
    if (this.closed) {
      return
    }
    const data = this.db.export()
    const tmpPath = `${this.filePath}.sqlite-tmp`
    writeFileSync(tmpPath, Buffer.from(data))
    renameSync(tmpPath, this.filePath)
  }

  createMetaStore(): VaultMetaStore {
    return {
      get: (key: string) => {
        const row = this.queryOne<{ value: string }>('SELECT value FROM vault_meta WHERE key = ?', [
          key
        ])
        return row ? row.value : null
      },
      set: (key: string, value: string) => {
        this.run('INSERT OR REPLACE INTO vault_meta (key, value) VALUES (?, ?)', [key, value])
      },
      delete: (key: string) => {
        this.run('DELETE FROM vault_meta WHERE key = ?', [key])
      }
    }
  }

  async replaceFromExternalFile(sourceSqlitePath: string): Promise<void> {
    const SQL = await getSqlJs()
    const incomingBytes = readFileSync(sourceSqlitePath)
    const candidateDb = new SQL.Database(incomingBytes)

    // 校验是否为合法的 Gmail 管家数据库结构
    try {
      const checkStmt = candidateDb.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('accounts', 'vault_meta')"
      )
      const foundTables: string[] = []
      while (checkStmt.step()) {
        const obj = checkStmt.getAsObject() as { name?: string }
        if (obj.name) foundTables.push(obj.name)
      }
      checkStmt.free()
      if (foundTables.length < 2) {
        candidateDb.close()
        throw new Error('所选文件不是有效的 Gmail 邮箱管家数据库 (.sqlite)')
      }
    } catch (err) {
      try {
        candidateDb.close()
      } catch {
        // ignore
      }
      throw err instanceof Error ? err : new Error('数据库文件校验失败或已损坏')
    }

    if (existsSync(this.filePath)) {
      copyFileSync(this.filePath, `${this.filePath}.bak`)
    }

    const oldDb = this.db
    this.db = candidateDb
    oldDb.close()

    this.exec('PRAGMA foreign_keys = ON;')
    this.migrate()
    this.persist()
  }

  close(): void {
    if (!this.closed) {
      this.persist()
      this.closed = true
      this.db.close()
    }
  }
}
