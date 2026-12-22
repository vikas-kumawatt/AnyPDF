import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { settle } from './lib/settle.ts';

/**
 * P1-03 acceptance: the @anypdf/ui catalogue at /dev/ui/ is axe clean, has light, dark, RTL and
 * pseudo-locale snapshots, stays monochrome, and its statuses differ without colour (design.md §2.5,
 * §5). Runs against the built site with the pseudo-locales (playwright.config.ts) and the production
 * headers, so the CSP applies.
 *
 * Dark mode: P1-02 (themes) hasn't landed, so the tests apply the dark token theme directly
 * (`data-theme="dark"` on <html>, the selector tokens.css uses), as the catalogue's own theme control does.
 */

const SECTIONS = [
  'actions',
  'forms',
  'overlays',
  'feedback',
  'files',
  'pickers',
  'navigation',
  'content',
] as const;

interface Variant {
  name: string;
  path: string;
  dark: boolean;
  dir: 'ltr' | 'rtl';
}

const VARIANTS: Variant[] = [
  { name: 'light', path: '/dev/ui/', dark: false, dir: 'ltr' },
  { name: 'dark', path: '/dev/ui/', dark: true, dir: 'ltr' },
  { name: 'rtl', path: '/dev/ui/ar-xb/', dark: false, dir: 'rtl' },
  { name: 'pseudo', path: '/dev/ui/en-xa/', dark: false, dir: 'ltr' },
];

/** WCAG 2.2 A/AA plus axe's best practices. */
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** Records CSP and Trusted Types violations, console errors and uncaught errors. */
async function watchForProblems(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });
  await page.exposeFunction('__reportViolation', (v: string) => problems.push(`csp: ${v}`));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      const report = (window as unknown as { __reportViolation: (v: string) => void })
        .__reportViolation;
      report(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  return problems;
}

async function open(page: Page, v: Variant): Promise<void> {
  await page.goto(v.path);
  await expect(page.locator('.dev-ui')).toHaveAttribute('data-state', 'ready');
  if (v.dark) {
    await page.evaluate(() => {
      document.documentElement.dataset['theme'] = 'dark';
    });
    // Let colour transitions finish, so axe and snapshots see the settled theme (see packs.spec.ts).
    await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
  }
  await expect(page.locator('html')).toHaveAttribute('dir', v.dir);
  // Tests open variant after variant: the next navigation must not start mid-load (e2e/lib/settle.ts).
  await settle(page);
}

/**
 * Computed colours under `root` that aren't a neutral grey (design.md §2.5). User content is the one
 * exception: the colour picker, rendered pages and image previews (`canvas`, `img`,
 * `[data-user-content]`) are skipped.
 */
async function nonGreyColours(page: Page, root: string): Promise<string[]> {
  return page.locator(root).evaluate((rootEl) => {
    const props = [
      'color',
      'background-color',
      'border-top-color',
      'border-right-color',
      'border-bottom-color',
      'border-left-color',
      'outline-color',
      'fill',
      'stroke',
      'accent-color',
    ];
    const bad: string[] = [];
    for (const el of [rootEl, ...rootEl.querySelectorAll('*')]) {
      if (
        el.matches('input[type="color"], canvas, img, [data-user-content], [data-user-content] *')
      )
        continue;
      const cs = getComputedStyle(el);
      for (const p of props) {
        const value = cs.getPropertyValue(p);
        const m = /rgba?\((\d+), (\d+), (\d+)/.exec(value);
        if (m && !(m[1] === m[2] && m[2] === m[3]))
          bad.push(`${el.getAttribute('class') ?? el.tagName} ${p}: ${value}`);
      }
    }
    return bad;
  });
}

async function axe(page: Page, include?: string): Promise<string[]> {
  let builder = new AxeBuilder({ page }).withTags(AXE_TAGS);
  if (include) builder = builder.include(include);
  const { violations } = await builder.analyze();
  return violations.map(
    (v) => `${v.id} (${v.impact ?? ''}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
}

test.describe('/dev/ui/ component catalogue', () => {
  test('is noindex, lists every design.md §5 component and runs under the CSP', async ({
    page,
  }) => {
    const problems = await watchForProblems(page);
    const response = await page.goto('/dev/ui/');
    expect(response?.headers()['x-robots-tag']).toBe('noindex');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    await expect(page.locator('.dev-ui')).toHaveAttribute('data-state', 'ready');
    const demos = await page
      .locator('[data-ui-demo]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-ui-demo')));
    expect(demos.sort()).toEqual(
      [
        'Button',
        'IconButton',
        'Input',
        'NumberInput',
        'Select',
        'Combobox',
        'Slider',
        'Toggle',
        'Checkbox',
        'RadioGroup',
        'SegmentedControl',
        'Tabs',
        'Tooltip',
        'Popover',
        'Dialog',
        'Drawer',
        'Toast',
        'Progress',
        'DropZone',
        'FileCard',
        'PageThumb',
        'PageGrid',
        'RangeInput',
        'ColorPicker',
        'FontPicker',
        'PositionPicker',
        'BeforeAfter',
        'SizeBadge',
        'CommandPalette',
        'EmptyState',
        'ErrorPanel',
        'PackGate',
        'LanguageSwitcher',
        'Breadcrumbs',
        'Faq',
        'HowToSteps',
        'RelatedTools',
        'Prose',
        'StatusMessage',
      ].sort(),
    );
    // The FAQ, HowTo and breadcrumb structured data are in the static HTML and parse.
    const types = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((els) =>
        els.map((e) => (JSON.parse(e.textContent) as { '@type': string })['@type']),
      );
    expect(types).toEqual(['FAQPage', 'HowTo', 'BreadcrumbList']);
    expect(problems).toEqual([]);
  });

  for (const v of VARIANTS) {
    test(`${v.name}: axe clean`, async ({ page }) => {
      const problems = await watchForProblems(page);
      await open(page, v);
      expect(await axe(page)).toEqual([]);
      expect(problems).toEqual([]);
    });

    test(`${v.name}: overlays are axe clean when open`, async ({ page }) => {
      await open(page, v);
      const demo = (name: string) => page.locator(`[data-ui-demo="${name}"]`);

      await demo('Tooltip').getByRole('button').focus();
      await expect(page.getByRole('tooltip')).toBeVisible();
      await demo('Popover').getByRole('button').click();
      await expect(demo('Popover').locator('.ui-popover')).toBeVisible();
      await demo('Combobox').getByRole('combobox').click();
      await expect(demo('Combobox').getByRole('listbox')).toBeVisible();
      expect(await axe(page, '[data-ui-section="overlays"]')).toEqual([]);
      expect(await axe(page, '[data-ui-section="forms"]')).toEqual([]);
      await page.keyboard.press('Escape');

      for (const name of ['Dialog', 'Drawer', 'CommandPalette']) {
        await demo(name).getByRole('button').first().click();
        const dialog = page.locator('dialog[open]');
        await expect(dialog).toBeVisible();
        expect(await axe(page, 'dialog[open]'), name).toEqual([]);
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      }

      await demo('Toast').getByRole('button').nth(0).click();
      await demo('Toast').getByRole('button').nth(1).click();
      await expect(page.locator('.ui-toast')).toHaveCount(2);
      expect(await axe(page, '.ui-toast-region')).toEqual([]);
    });

    test(`${v.name}: snapshots`, async ({ page, browserName }) => {
      // Chromium-only baselines, made in the pinned Playwright image CI runs Chromium in
      // (`pnpm test:e2e:snapshots`, e2e/README.md). Firefox and WebKit run on the bare runner.
      test.skip(browserName !== 'chromium', 'snapshot baselines are Chromium-only');
      await open(page, v);
      for (const section of SECTIONS) {
        const target: Locator = page.locator(`[data-ui-section="${section}"]`);
        await expect(target).toHaveScreenshot(`${section}-${v.name}.png`, {
          animations: 'disabled',
        });
      }
    });
  }

  test('every text in the catalogue renders in a bundled font, never a system font', async ({
    page,
    browserName,
  }) => {
    // Snapshots are only stable if no text depends on the machine's fonts. Chromium reports the
    // font each text run was drawn with (name ID 1, e.g. "Noto Sans SC Thin" for a variable CJK font).
    test.skip(browserName !== 'chromium', 'Uses the Chrome DevTools Protocol');
    const manifest = JSON.parse(
      readFileSync(new URL('../packages/tokens/fonts/manifest.json', import.meta.url), 'utf8'),
    ) as { families: { family: string }[] };
    const bundled = manifest.families.map((f) => f.family);
    for (const v of VARIANTS) {
      await open(page, v);
      await page.evaluate(() => document.fonts.ready);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
      const { nodeId: catalogue } = await cdp.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: '.dev-ui',
      });
      // Every non-blank text node in the catalogue, with its parent element.
      const texts: { node: number; parent: number; text: string }[] = [];
      const walk = (node: typeof root, parent: number, inside: boolean): void => {
        const isInside = inside || node.nodeId === catalogue;
        if (isInside && node.nodeType === 3 && node.nodeValue.trim())
          texts.push({ node: node.nodeId, parent, text: node.nodeValue.trim() });
        for (const child of node.children ?? []) walk(child, node.nodeId, isInside);
      };
      walk(root, root.nodeId, false);
      expect(texts.length).toBeGreaterThan(100);
      const system = new Map<string, string>();
      for (const { node, parent, text } of texts) {
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId: node });
        for (const { familyName } of fonts) {
          if (bundled.some((b) => familyName.startsWith(b))) continue;
          const { computedStyle } = await cdp.send('CSS.getComputedStyleForNode', {
            nodeId: parent,
          });
          const stack = computedStyle.find((p) => p.name === 'font-family')?.value ?? '';
          // TODO(still-open.md): font.code (JetBrains Mono) isn't bundled yet, so code text uses
          // the system monospace. Remove this exception when it is.
          if (stack.startsWith('"JetBrains Mono"')) continue;
          system.set(`${familyName} ${text}`, `${familyName}: "${text.slice(0, 60)}" (${stack})`);
        }
      }
      await cdp.detach();
      expect([...system.values()], v.name).toEqual([]);
    }
  });

  test('UI chrome is monochrome in light and dark: every colour is a neutral grey', async ({
    page,
  }) => {
    for (const v of VARIANTS.slice(0, 2)) {
      await open(page, v);
      const coloured = await nonGreyColours(page, '.dev-ui');
      expect(coloured, v.name).toEqual([]);
    }
  });

  test('site pages with real content are monochrome in light and dark (P1-31)', async ({
    page,
  }) => {
    for (const path of [
      '/en/',
      '/en/merge-pdf/',
      '/en/guides/make-a-pdf-small-enough-to-email/',
      '/en/faq/',
    ]) {
      for (const dark of [false, true]) {
        await page.goto(path);
        // The next goto must not start while this page still loads (e2e/lib/settle.ts).
        await settle(page);
        await page.evaluate((isDark) => {
          document.documentElement.dataset['theme'] = isDark ? 'dark' : 'light';
        }, dark);
        await page.evaluate(() =>
          Promise.allSettled(document.getAnimations().map((a) => a.finished)),
        );
        expect(await nonGreyColours(page, 'body'), `${path} ${dark ? 'dark' : 'light'}`).toEqual(
          [],
        );
      }
    }
  });

  test('statuses differ by icon, label and border, never colour alone', async ({ page }) => {
    await open(page, VARIANTS[0] as Variant);
    const statuses = await page
      .locator('[data-ui-demo="StatusMessage"] .ui-status')
      .evaluateAll((els) =>
        els.map((el) => {
          const cs = getComputedStyle(el);
          const label = el.querySelector('.ui-status-label');
          return {
            status: el.getAttribute('data-status'),
            icon: el.querySelector('svg')?.getAttribute('data-icon'),
            label: label?.textContent,
            weight: label ? getComputedStyle(label).fontWeight : '',
            border: `${cs.borderTopStyle} ${cs.borderTopWidth}`,
            color: cs.borderTopColor,
          };
        }),
      );
    expect(statuses.map((s) => s.status)).toEqual(['success', 'warning', 'error', 'info']);
    for (const key of ['icon', 'label', 'border'] as const)
      expect(new Set(statuses.map((s) => s[key])).size, key).toBe(4);
    // All four draw in the same colour: the difference is never hue or shade.
    expect(new Set(statuses.map((s) => s.color)).size).toBe(1);
    // Error text starts with "Error:" (design.md §2.5) and its label is the heaviest.
    const error = statuses[2];
    expect(error?.label).toBe('Error:');
    expect(Math.max(...statuses.map((s) => Number(s.weight)))).toBe(Number(error?.weight));
    await expect(page.locator('[data-ui-demo="RangeInput"] .ui-field-error')).toHaveText(
      /^Error: Page 20 doesn’t exist\./,
    );
  });

  test('ErrorPanel shows the mapped copy and actions of every error class (P1-20)', async ({
    page,
  }) => {
    const problems = await watchForProblems(page);
    await open(page, VARIANTS[0] as Variant);
    const demo = page.locator('[data-ui-demo="ErrorPanel"]');
    const select = demo.getByLabel('Error class');
    const classes = await select
      .locator('option')
      .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    // Every class except the silent cancellations (engine/aborted, pack/aborted).
    expect(classes.length).toBeGreaterThanOrEqual(28);
    expect(classes).not.toContain('engine/aborted');
    const titles = new Set<string>();
    for (const errorClass of classes) {
      await select.selectOption(errorClass);
      const panel = demo.locator('.ui-error-panel');
      await expect(panel).toHaveAttribute('data-error-class', errorClass);
      const heading = (await panel.getByRole('heading').textContent()) ?? '';
      expect(heading, errorClass).toMatch(/^Error: \S/);
      titles.add(heading);
      await expect(panel.locator('dd').nth(1)).not.toBeEmpty();
      await expect(panel.locator('dd').nth(2)).not.toBeEmpty();
    }
    // Shared copy (quota, bug) aside, the classes read differently.
    expect(titles.size).toBeGreaterThanOrEqual(20);

    await select.selectOption('engine/damaged-file');
    const buttons = demo.locator('.ui-error-panel button');
    await expect(buttons).toHaveText(['Repair a copy', 'Choose another file']);
    await expect(buttons.first()).toHaveAttribute('data-variant', 'primary');
    await buttons.first().click();
    await expect(demo.locator('[data-error-action-chosen]')).toHaveAttribute(
      'data-error-action-chosen',
      'try-repair',
    );
    expect(await axe(page, '[data-ui-demo="ErrorPanel"]')).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('pseudo-locale: nothing overflows at 1280 and 360 px', async ({ page }) => {
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await open(page, VARIANTS[3] as Variant);
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scroll, `width ${String(width)}`).toBeLessThanOrEqual(width);
    }
  });

  test('keyboard: page grid, tabs and command palette follow the reading direction', async ({
    page,
  }) => {
    for (const v of [VARIANTS[0], VARIANTS[2]] as Variant[]) {
      await open(page, v);
      const forward = v.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
      const cells = page.locator('[data-ui-demo="PageGrid"] [role="gridcell"]');
      await cells.first().focus();
      await page.keyboard.press(forward);
      await expect(cells.nth(1)).toBeFocused();
      // Alt + arrow moves the focused page one place forward.
      await page.keyboard.press(`Alt+${forward}`);
      await expect(cells.nth(2)).toHaveAttribute('data-page-id', 'p2');
      await expect(cells.nth(2)).toBeFocused();
      await page.keyboard.press(' ');
      await expect(cells.nth(2)).toHaveAttribute('aria-selected', 'false');

      const tabs = page.locator('[data-ui-demo="Tabs"] [role="tab"]');
      await tabs.first().focus();
      await page.keyboard.press(forward);
      await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
      await expect(tabs.nth(1)).toBeFocused();
    }

    await open(page, VARIANTS[0] as Variant);
    await page.keyboard.press('Control+k');
    await expect(page.locator('dialog.ui-palette[open]')).toBeVisible();
    await page.keyboard.type('split');
    await page.keyboard.press('Enter');
    await expect(page.locator('dialog.ui-palette[open]')).toHaveCount(0);
    await expect(page.locator('[data-ui-demo="CommandPalette"]')).toContainText('Ran: Split PDF');

    // The dialog returns focus to its trigger when closed.
    const trigger = page.locator('[data-ui-demo="Dialog"] > .dev-ui-stage > button');
    await trigger.click();
    await expect(page.locator('dialog[open]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  });

  test('theme control applies the dark token theme', async ({ page }) => {
    await open(page, VARIANTS[0] as Variant);
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const light = await bg();
    await page.locator('.dev-ui-toolbar label').nth(1).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await bg()).not.toBe(light);
  });
});
