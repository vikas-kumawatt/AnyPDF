# @anypdf/ui

The AnyPDF component library v1 (P1-03, [design.md §5](../../design.md#5-components-packagesui)): React components styled only from design tokens ([ADR-0007](../../docs/adr/0007-design-tokens-monochrome-fonts.md)), monochrome, right-to-left ready, with every string from the i18n catalogues.

**Catalogue:** `/dev/ui/` in the app (`pnpm dev`; noindex). `/dev/ui/{locale}/` shows it in every other locale the build renders, including `en-xa` (long text) and `ar-xb` (RTL) when built with `ANYPDF_PSEUDO_LOCALES=1`. A Light/Dark control sets `data-theme` on the page until site-wide theming (P1-02) lands.

## Using it

```tsx
// Astro page
import '@anypdf/ui/ui.css';
<MyIsland client:idle i18n={islandMessages(locale.code, ['ui', 'app'])} />

// The island
import { Button, UiProvider } from '@anypdf/ui';
export default function MyIsland({ i18n }: { i18n: IslandI18n }) {
  return (
    <UiProvider i18n={i18n}>
      <Button variant="primary">{/* t('…') */}</Button>
    </UiProvider>
  );
}
```

- Every component needs a `<UiProvider>` above it with the `ui` namespace in its messages. Components have no built-in English: their own strings (status labels, "Close", "Remove {name}", range errors…) are in `packages/i18n/locales/en/ui.json`, and everything else (labels, titles) is passed in by the caller, already translated.
- `ui.css` puts every rule in `@layer components` and starts with the layer-order statement (see memory.md, "Tailwind layers").
- Never pass a `style` prop: the CSP blocks `style=""` (ADR-0001 §6). Values that change at run time (the BeforeAfter split, the FontPicker preview font) are set from script through the CSSOM after hydration.
- Structured data: `faqJsonLd`, `howToJsonLd` and `breadcrumbJsonLd` build the JSON-LD that matches `Faq`, `HowToSteps` and `Breadcrumbs`. Render it from the Astro page with `jsonLdScript()` in a `<script type="application/ld+json">`, never from an island (Trusted Types).

## Components

| Group | Components |
|---|---|
| Actions | `Button` (primary, secondary, ghost, destructive), `IconButton` |
| Forms | `Field`, `Input`, `NumberInput` (with unit), `Select`, `Combobox`, `Slider`, `Toggle`, `Checkbox`, `RadioGroup`, `SegmentedControl`, `RangeInput` (+ `parsePageRange`) |
| Overlays | `Tooltip`, `Popover`, `Dialog`, `Drawer` (native `<dialog>`), `ToastProvider` + `useToast` (a toast may carry one `action` button), `CommandPalette` (Ctrl/Cmd+K) |
| Feedback | `StatusMessage`, `Progress`, `SizeBadge`, `EmptyState`, `ErrorPanel` (pass `error={describeError(e)}` from `@anypdf/errors` with `onAction`; the island then needs the `errors` namespace too, P1-20), `PackGate`, `PackConsentDialog` (size, source, licences and use restrictions before a pack downloads; progress and cancel; P1-07), `PasswordDialog` (an encrypted file's password: wrong-password message, show password, optional "Keep this password on the result"; the field is uncontrolled and emptied on submit so the password never sits in React state or a DOM attribute; P1-21, used through `usePasswordPrompt` in `@anypdf/tool-kit/react`; not in the `/dev/ui/` catalogue yet, still-open.md) |
| Files and pages | `DropZone`, `FileCard`, `PageThumb`, `PageGrid` (grid pattern, Alt+arrow reordering) |
| Pickers | `ColorPicker` (user content only), `FontPicker`, `PositionPicker`, `BeforeAfter` |
| Navigation | `Tabs`, `Breadcrumbs`, `LanguageSwitcher` |
| Content | `Faq`, `HowToSteps`, `RelatedTools`, `Prose` |
| Shared | `Icon` (our own 24-unit drawings; direction icons mirror in RTL) |

## Monochrome status pattern

Statuses never differ by colour (design.md §2.5). Each has its own icon, a visible label, a border style and width, and a label weight, all from `status.*` tokens:

| Status | Icon | Label | Border | Label weight |
|---|---|---|---|---|
| Success | check | "Success:" | solid, hairline | semibold |
| Warning | triangle | "Warning:" | dashed, thick | semibold |
| Error | octagon × | "Error:" | solid, thick | bold |
| Info | circled i | "Info:" | dotted, hairline | medium |

Selected and active states use weight, fill versus outline, a thick underline or a check mark. Native checkboxes, radios and sliders take `control.accent` (= `color.action`) as their `accent-color`; the progress bar is drawn by hand, because Chromium paints a native `<progress>` value green whatever `accent-color` says.

## Rules for this package

- Token-only: `var(--…)` from component or semantic tokens, never the grey ramp or a literal colour, size, font, weight, radius, shadow, duration or z-index. Structural literals are allowed: `0`, `1fr`, `100%`, `auto`, keywords, `repeat(3, …)`, `rotate(180deg)`, `scaleX(-1)`. Need a value? Add a token in `packages/tokens/src/component.json`.
- Logical properties only. Since P1-28 the token lint enforces both rules on `ui.css` and every `.tsx` here (Stylelint `anypdf/token-only` and `declaration-strict-value`, ESLint `anypdf/no-raw-design-values`, `anypdf/token-only`, `anypdf/no-physical-css`, [packages/lint-rules](../lint-rules/README.md)), allowing exactly the structural literals above; the e2e suite also checks that no rendered colour has a hue. Typography comes from `text.*` roles or component tokens (`font-picker.preview-size`, `prose.*`), never the raw `font.size.*` or `font.line-height.*` scales.
- Every visible string through i18n. ESLint's `no-literal-string` rules cover `packages/ui`.

## Tests

- `src/range.test.ts`, `src/jsonld.test.ts` (Vitest).
- `e2e/ui.spec.ts` (Playwright, P1-03 acceptance): every component is in the catalogue; axe (WCAG 2.2 A/AA + best practice) is clean in light, dark, RTL (`ar-xb`) and pseudo-locale (`en-xa`), also with the tooltip, popover, combobox, dialog, drawer, command palette and toasts open; every rendered colour is a neutral grey; the four statuses differ in icon, label and border while sharing one colour; nothing overflows in `en-xa` at 1280 and 360 px; keyboard paths (page grid, tabs, palette, dialog focus return) follow the reading direction. Every text in the catalogue must render in a bundled font, never a system font (checked with the Chrome DevTools Protocol; `font.code` is the one exception until JetBrains Mono is bundled, still-open.md). Section snapshots in `e2e/ui.spec.ts-snapshots/` are Chromium-only baselines made in the pinned Playwright Docker image that CI uses; after a deliberate visual change, refresh them with `pnpm test:e2e:snapshots` (needs Docker, [e2e/README.md](../../e2e/README.md)) and look at every changed image before committing. Don't regenerate them with a plain `pnpm test:e2e --update-snapshots`: your machine's rendering differs from CI's.
