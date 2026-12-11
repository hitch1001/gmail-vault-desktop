# Gmail 邮箱管家 (Gmail Vault Desktop)

面向多账号资产管理的本地优先跨平台桌面客户端（基于 `Electron + React + TypeScript + SQLite (sql.js) + AES-256-GCM` 构建）。

## 核心功能（一期 MVP）

- **全字段账号台账管理**：管理 Gmail 邮箱、登录密码、辅助邮箱、辅助手机号、分组、多维彩色标签、状态与备注，支持关键词搜索（`Cmd/Ctrl + F`）、凭证完整度筛选与多选批量操作。
- **内置 2FA 动态验证码（RFC 6238）**：兼容粘贴原始 Base32 密钥（自动忽略空格与连字符）或 `otpauth://` 链接，列表实时渲染 6 位动态验证码与 30 秒倒计时圆环，支持一键复制。
- **多协议凭证安全存储（二期无缝扩展）**：内置加密保存 Google OAuth2（Client ID / Secret / Refresh Token）与 16 位 IMAP 应用专用密码，为二期在线收信与连通性检测预留完整数据模型与 `IMailGateway` 接口。
- **智能批量导入与导出**：
  - 导入：支持直接粘贴多行文本（自动识别 `----`、`|`、`Tab`、`,` 等分隔符并自动推断邮箱/密码/辅助邮箱/2FA 列）、本地 `.txt` / `.csv`（自动兼容 UTF-8 BOM 与 GBK 中文编码）及 `.json`，支持 `跳过 / 补全空字段 / 覆盖` 三种冲突策略。
  - 导出：支持按勾选/筛选/全库导出为 Excel 兼容 `CSV`、自定义分隔符 `TXT` 或无损 `JSON` 备份，支持一键切换是否包含明文密钥。
- **可选「主密码本地加密锁」**：默认开箱即用无需输密码，所有敏感列在底层 SQLite 中始终以 `AES-256-GCM` 密文落盘；开启主密码后采用 `scrypt` 密钥派生信封加密保护，支持一键锁屏、空闲自动锁定与复制密码后剪贴板自动清理。

## 常用命令

```bash
# 启动桌面客户端开发模式（支持热更新）
npm run dev

# 运行自动化单元测试
npm test

# 运行全工程 TypeScript 类型检查
npm run typecheck

# 构建生产包产物（输出至 out/）
npm run build

# 同时打包 macOS (.dmg) 与 Windows 64位免安装绿色版 (.zip)，输出至 release/（纯净空库分发版）
npm run package:all

# 连同本机已保存的账号数据库一并打入双端便携包，并导出独立备份到 release/本机数据备份/
npm run package:with-data

# 仅打包 Windows 10/11 (x64) 免安装版
npm run package:win

# 仅打包 macOS (Apple Silicon) 安装镜像
npm run package:mac
```
