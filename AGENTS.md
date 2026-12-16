# Working on YeffoDesign

Codex and Claude Code share this file, docs/SITE.md and docs/HANDOFF.md.
Keep common instructions here. The owner may switch assistants mid-task.

## Start or resume

1. Run `sh tools/resume.sh` from the checkout root. Read docs/SITE.md and the current request. If the script is unavailable, read docs/HANDOFF.md and check git status, log and both diffs manually.
2. Match the branch and goal to the handoff. Inspect `git diff`, `git diff --cached` and relevant untracked files before editing. Preserve unrelated work. If notes lag, use the actual files and latest user instructions. Never discard edits to make them match.
3. When the user says “continue”, resume the first unfinished step. If no task is active, report that. If another checkout lacks the expected work, locate the shared branch before starting over.

## Keep the next session ready

- Before a multi-step edit, replace the current entry in docs/HANDOFF.md with the goal, constraints, branch, starting commit and first step. Update it after each meaningful milestone, before long checks, and when stopping. Keep one short current entry. Include relevant paths, decisions and reasons, checks run and skipped, blockers, and one precise next action. Mark completed work closed.
- Record durable site changes in docs/SITE.md or link the relevant section of docs/ARCHITECTURE.md. Never put credentials, customer details, private conversations, order data or health records in notes. This repository is public.
- Use one writer per checkout. Same-folder switches can see uncommitted files. For separate machines or cloud sessions, include the handoff with the work in a commit on a shared feature branch and push when authorized. Give the owner the branch and commit. A local commit alone stays local.
- Treat Prod as live. Use a feature branch. Do not deploy, merge to Prod, or trigger real payments, customer messages or print jobs without explicit authorization.

## Dashboard features

Build all new staff-facing features directly inside the custom YeffoDesign dashboard. Use its navigation, views, styling and permission-checked REST endpoints. Do not add WordPress menu or submenu pages.

## Before changing site behavior

Read the relevant section of docs/INTEGRATION.md. Trace both writers and readers, including historical orders and the staff interface. Run `node tools/site-check.cjs --require-php` and the relevant staging scenarios. State what was skipped. Never assume an installed PHP CLI includes a WordPress test site.
