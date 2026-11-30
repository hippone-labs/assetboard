[简体中文](CONTRIBUTING.zh-CN.md)

# Contributing to Assetboard

Thank you for helping improve Assetboard! Assetboard is open source under **GPL-3.0**, and both issues and Pull Requests are very welcome.

## Ways to Help

| What you want to do | Which form to use | Notes |
| --- | --- | --- |
| Report a bug | **问题反馈** (Bug Report) | What went wrong, how to reproduce it, and what you expected |
| Add a provider rule | **服务商规则** (Provider Rule) | e.g., how many days after expiry a cloud server is released, a registrar's grace/redemption period, or a carrier's SIM keep-alive window. **This is what we need most.** |
| Suggest an improvement | **功能建议** (Feature Request) | Sharing the real scenario you ran into is much more helpful than describing a feature in isolation |

Accepted provider rules and suggestions are credited in the release notes (let us know in the form if you prefer not to be named).

## Why Provider Rules Require Official Sources

Assetboard uses these rules to warn users how many days remain before data, servers, or domains are lost. An inaccurate rule can cause someone to miss a renewal. Please make sure to:

- Attach a link to official documentation or announcements for every rule (forum posts and personal experience can be included as supporting context).
- Specify the exact scope: which product, billing model, TLD/extension, or region applies.
- Quote ambiguous wording verbatim (e.g., whether "within 15 days" is inclusive); after verification we err on the safer, more conservative day.

## Protect Your Privacy

- Never post tokens, API keys, full bank card numbers, full phone numbers, or original billing statements.
- Use **demo mode** for screenshots (Mac app: `open /Applications/Assetboard.app --args --demo`; browser UI: append `?demo`), or turn on **Privacy mode** (eye icon in the top bar).
- Replace any real names, domains, and dates with fictional examples before sharing data.

## Security Issues

If you discover a security vulnerability (such as token exposure or a Privacy mode bypass), please **do not open a public issue**. Report it privately via **[Security → Report a vulnerability](https://github.com/hippone-labs/assetboard/security/advisories/new)**. See [SECURITY.md](SECURITY.md) for details.

## Submitting Code

- Open an issue first to discuss what you plan to change, especially for larger features or refactors, so effort isn't wasted.
- Branch from `main` using a clear prefix such as `feat/`, `fix/`, `docs/`, or `chore/`, and submit your changes via Pull Request. Merged head branches are automatically deleted.
- See [Build from Source](README.md#build-from-source) in `README.md` for build steps and layout. Before opening a PR:
  - Run `node --test` (pure-JS unit tests).
  - Run relevant `tests/*.playwright.js` (or `node tools/browser-tests.js`) if you changed the UI.
  - Run `./desktop/build.sh` on macOS (builds the app and runs native self-tests) if you changed Swift or desktop files.
- Never include real personal info, domains, emails, IPs, or tokens in code, tests, screenshots, or commit messages. Use only `example.*` and reserved IP ranges (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`, `2001:db8::/32`).
- Contributions are licensed under **GPL-3.0**, matching this repository. Opening a Pull Request certifies that the code is your own work or that you have the right to submit it under GPL-3.0 ([Developer Certificate of Origin](https://developercertificate.org/)). Official releases are built directly from this source.
