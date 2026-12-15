# Current handoff

**Closed · 2026-12-14 · Integration review**

- Branch codex/integration-guide based on e35b573. No runtime changes. Read docs/INTEGRATION.md for cross-feature checks.
- Local PHP 8.3.37 and Node passed tools/site-check.cjs --require-php including cart and tracker tests. Public version matched the baseline. No authenticated WordPress, staging checkout or real print test.
- Before changing discounts, confirm whether stickers should continue to count toward label discounts. Current storefront and manual orders include them. Older documentation disagrees.
- Suggested next staging test is a rejected replacement of an edited cart line. Confirm whether the original survives a reload. No fix in progress.
