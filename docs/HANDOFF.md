# Current handoff

Smart restock · codex/smart-restock from 6caee9af · local build and staging checks closed. No push, deployment, real sends, purchases or Print runs changes. See docs/SITE.md for account controls, forecast rules and limits. Only accessible template batches have stable reorder identities. Customer retention reports per account page.

Passed node tools/site-check.cjs --require-php including simulated transports. Local synthetic WooCommerce monthly pattern, guest isolation, pending/cancel, schedule, desktop and mobile account controls, reorder quantity, homepage, temporary bot prompt and Customers report navigation passed. Bot setting restored. Production cron, real mail and Telegram delivery untested.

Next action is owner staging review at My Account → My restock reminders before any release. Preserve unrelated duplicate files. Prior #536 merged.
