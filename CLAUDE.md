# AnyPDF: instructions for Claude sessions

## Context
- AnyPDF is a **personal project** of the repository owner (github.com/vikas-kumawatt/AnyPDF). It is **not a Neolytix product**, and no Neolytix team page applies to it.
- The Neolytix knowledge base (`company-at-a-glance.md`, team pages, the `Agam\Inbox` observations folder) has been searched for through the Microsoft 365 connector and is **not reachable** from these sessions (checked 2026-12-07 and 2026-12-09). Don't search for it again or report that it's missing. Record learnings in `memory.md` instead.

## Before you start a ticket
1. Read `memory.md` and `still-open.md`, then the parts of `Development.md` your ticket touches. The other planning docs are `PRD.md`, `architecture.md`, `design.md`, `phase.md`, `tasks.md` and `docs/adr/`.
2. Work on **one ticket** (a task ID from `tasks.md`) per session.
3. Set a repo-local git identity in every fresh clone. **Never commit with a `@neolytix.com` address**:
   ```bash
   git config --local user.name "Claude"
   git config --local user.email "noreply@anthropic.com"
   ```

## While working
- Follow the ground rules in `Development.md` §1:
  - No network calls in product code.
  - No hard-coded visual values (design tokens only).
  - No hard-coded user-visible strings (i18n).
  - No code copied from AGPL or GPL projects such as PDFCraft (ADR-0003).
  - No real personal data in fixtures.
- Branch `<type>/<TASK-ID>-<short-name>`, with a Conventional Commit containing `[TASK-ID]`.
- Run `pnpm check` and `pnpm format:check` before pushing.
- Other sessions often edit `tasks.md`, `memory.md` and `still-open.md` at the same time. Fetch `origin/main` and rebase before pushing, keeping both sides' `memory.md` entries, every `still-open.md` removal and addition, and each ticket's own `tasks.md` status.
- Push your branch. Don't open a pull request unless the owner asks.

## When you finish
- If your work finishes any item in `still-open.md`, delete that item from the list in the same commit. If your work leaves something unfinished, found or deferred that no `tasks.md` row covers, add it to `still-open.md` with its source.
- Update `README.md` in the same commit whenever your work changes what it describes: project status or phase, setup and quick-start steps, `pnpm` scripts and commands, requirements (Node, pnpm, Docker), the list of documents, the repo layout, the licence, or deploy steps. Keep it accurate for someone arriving from GitHub. If nothing it covers changed, leave it alone.
- Mark your ticket in `tasks.md` and add any learnings to `memory.md` (template at the top of that file).
