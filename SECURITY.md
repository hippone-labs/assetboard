# Security Policy

## Supported Versions

Security fixes are provided for the latest release built from `main`. Please upgrade to the [latest release](https://github.com/hippone-labs/assetboard/releases/latest) before reporting an issue.

| Version | Supported |
| --- | --- |
| Latest release (`v2026.11.x`) | Yes |
| Older releases | No |

## Reporting a Vulnerability

**Please do not open a public GitHub issue or discussion for security vulnerabilities.**

Report vulnerabilities privately through GitHub Private Vulnerability Reporting:

- **[Security → Report a vulnerability](https://github.com/hippone-labs/assetboard/security/advisories/new)**
- Fallback contact (if you cannot use GitHub Advisories): `lihaosong1109@gmail.com`

We aim to send an initial response within **72 hours** and work with you on coordinated disclosure before publishing details or fixes.

## What to Include

To help us reproduce and assess the report quickly, please include:

- A clear description of the vulnerability and its potential impact
- Step-by-step reproduction instructions or a minimal proof of concept
- The affected Assetboard version and macOS version
- Only sanitized or demo-mode evidence (`open /Applications/Assetboard.app --args --demo` or `?demo`) — never attach real API keys, tokens, full bank card numbers, full phone numbers, or personal billing documents

## Scope Highlights

We are especially interested in reports affecting Assetboard's core local-first and privacy guarantees:

- **macOS Keychain & Secret Storage**: Token, API key, or credential leakage in logs, exports, or disk files
- **WebView CSP Isolation**: Bypassing Content Security Policy or triggering unintended network requests from the UI layer
- **Privacy Mode**: Bypassing name, account, IP, or sensitive field masking
- **MCP Server & CLI**: Permission boundary bypasses or destructive actions (such as deletions) running without in-app confirmation
- **Mac-to-Mac P2P Sync**: Pairing, authentication, or transport security issues over LAN or Tailscale
- **Local Data Parsing**: Safety issues when parsing SQLite, `board.json`, `.eml`, CSV/TSV, or Inbox JSON files

---

## 安全漏洞报告（中文说明）

如发现安全漏洞（例如钥匙串令牌泄露、绕过 WebView CSP 隔离或隐私模式、MCP 越权操作、P2P 同步安全问题等），请**不要发布公开 issue**，请通过 **[Security → Report a vulnerability](https://github.com/hippone-labs/assetboard/security/advisories/new)** 私下提交（如无法使用 GitHub 通道，可发送邮件至 `lihaosong1109@gmail.com`）。提交时请勿附带真实令牌、密钥、完整卡号或手机号。
