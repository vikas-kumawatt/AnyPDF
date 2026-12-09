# Contributing to AnyPDF

The full guide is [Development.md](Development.md). This page summarises the rules that matter most. If the two disagree, Development.md wins.

1. **Read [memory.md](memory.md) first**, and add an entry when you learn something ([Development.md §9](Development.md#9-memorymd-protocol)). Never put secrets, personal data or file contents in it.
2. **Every change links to a task ID** from [tasks.md](tasks.md), such as `P2-05`:
   - Branch: `feat/P2-05-split-by-size`, `fix/<task>-<short>`, `chore/<task>-<short>`.
   - Commit: Conventional Commits with the ID, e.g. `feat(split): add split by file size [P2-05]`.
   - PR title includes the ID. One task per PR where possible. Update the task's status in tasks.md in the same PR.
3. **Token-only styling.** Colours, fonts, sizes, spacing and every other visual value come from `packages/tokens`. The UI is monochrome. Missing a value? Add a token; never write a literal ([§4.1](Development.md#41-design-tokens-how-to-style-anything)).
4. **No literal strings.** All user-visible text goes through i18n, and CSS uses logical properties only ([§4.2](Development.md#42-i18n-rules)).
5. **No network calls in product code.** Files never leave the device. `fetch` is banned by lint outside the pack loader ([§1](Development.md#1-ground-rules)).
6. **No copied AGPL or GPL code** (PDFCraft is AGPL-3.0). New dependencies must pass the licence policy ([§6](Development.md#6-dependency-and-licence-policy)).
7. **No real user data** in the repo, tests, fixtures, logs or screenshots. Use public-domain or synthetic files only.
8. **Definition of Done** ([§7](Development.md#7-definition-of-done-per-tool-or-feature)): the PR template carries the checklist.
9. **Git identity: repo-local, never a work address.** Before your first commit in a clone:

   ```bash
   git config --local user.name  "<your name>"
   git config --local user.email "<id>+<username>@users.noreply.github.com"
   ```

   Check it with `git config --local user.email`. See [§13](Development.md#13-git-identity).

Before opening a PR, run:

```bash
pnpm check && pnpm format:check
```

Security issues: follow [SECURITY.md](SECURITY.md), not the public issue tracker.

## Licence of contributions

AnyPDF is licensed under [Apache-2.0](LICENSE). Under section 5 of that licence, any contribution you submit is licensed under the same terms ("inbound = outbound"). No CLA is required. Please add a DCO sign-off to your commits (`git commit -s`), which certifies that you have the right to submit the work under this licence ([developercertificate.org](https://developercertificate.org/)).

Never copy code from AGPL or GPL projects, including PDFCraft. See [ADR-0003 §5](docs/adr/0003-licence-and-engine-policy.md#5-constraint-we-must-not-copy-pdfcraft).
