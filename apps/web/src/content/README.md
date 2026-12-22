# Content collections (P1-31)

Page copy for the public site, one folder per collection, one subfolder per locale code from
`packages/i18n/locales.json` (`en`, `es`, `pt-BR`, `zh-Hans`…), one file per page:

| Folder | Pages | File |
|---|---|---|
| `tools/{locale}/{TOOL-ID}.yaml` | Tool page `/{locale}/{tool-slug}/` | name, title, description, lead, 3 steps, features, tips, 4–6 FAQs, related tools, privacy note |
| `formats/{locale}/{from}-to-{to}.yaml` | Format page `/{locale}/convert/{from}-to-{to}/` | opens its tool with the format chosen |
| `guides/{locale}/{slug}.md` | Guide `/{locale}/guides/{slug}/` | Markdown, frontmatter lists the tools it covers |
| `faq/{locale}/site.yaml` | `/{locale}/faq/` | grouped questions and answers |
| `comparisons/{locale}/{slug}.md` | `/{locale}/compare/{slug}/` | only with a recorded legal review (PRD §6.7) |

- Schemas: `apps/web/src/site/content-schema.ts`. A missing or malformed field fails the build.
- English is the source and decides which pages exist. A locale marked `complete` in `locales.json`
  must have every English entry, and each tool page needs ≥ 300 words, or the build fails; a
  `pending` locale falls back to English with a warning (`apps/web/src/site/content.ts`).
- Every tool with a slug in `packages/i18n/slugs/en.json` needs an English tool entry, and the other
  way round.
- `draft: true` in an English tool entry (written by `pnpm new:tool`, P1-24, with placeholder copy)
  keeps the tool off the site: no page in any locale, no link from home, the footer, related tools or
  "Continue with…", and no word count. A published page, guide or format page can't link to a draft.
  Delete the line when the copy is written.
- Write each locale's copy for its own search terms (ADR-0008 §3 point 8); don't translate word for
  word. Privacy wording must stay accurate and provable (design.md §7).
