import type { LocaleSegment } from './locales.ts';

/**
 * TODO(P1-19): PLACEHOLDER STRINGS. Every user-visible string in the P1-01 shell comes from this one
 * table so that P1-19 can swap it for the i18next + ICU catalogues in `packages/i18n/locales/` without
 * touching components. English only: every locale gets the English text for now. Do not add copy here
 * beyond what the shell needs, and do not translate it here.
 */
const PLACEHOLDER_EN = {
  'site.name': 'AnyPDF',
  'site.skipToContent': 'Skip to content',
  'nav.primary': 'Main',
  'nav.home': 'Home',
  'nav.workspace': 'Workspace',
  'nav.viewer': 'Viewer',
  'nav.workflows': 'Workflows',
  'nav.settings': 'Settings',
  'nav.footer': 'Site',
  'nav.breadcrumb': 'Breadcrumb',
  'page.privacy.title': 'Privacy',
  'page.about.title': 'About',
  'page.faq.title': 'FAQ',
  'page.benchmarks.title': 'Benchmarks',
  'page.licenses.title': 'Licences',
  'page.placeholderBody': 'Placeholder page. Content arrives with the content collections.',
  'home.title': 'PDF tools that run on your device',
  'home.lead': 'Your files never leave your device.',
  'home.toolsHeading': 'Tools',
  'home.convertHeading': 'Convert',
  'home.guidesHeading': 'Guides',
  'home.compareHeading': 'Comparisons',
  'tool.ORG-01.name': 'Merge PDF',
  'tool.ORG-01.lead': 'Combine PDFs into one file on your device.',
  'tool.OPT-01.name': 'Compress PDF',
  'tool.OPT-01.lead': 'Make PDFs smaller on your device.',
  'tool.howItWorks': 'How it works',
  'tool.step1': 'Add your files.',
  'tool.step2': 'Choose the options.',
  'tool.step3': 'Download the result.',
  'tool.faq': 'FAQ',
  'tool.related': 'Related tools',
  'tool.privacyNote': 'Files are processed in your browser. Nothing is uploaded.',
  'toolApp.label': 'Tool',
  'toolApp.loading': 'The tool loads in your browser.',
  'toolApp.ready': 'Tool ready. Placeholder until the tool framework lands.',
  'convert.title': 'Convert {from} to {to}',
  'convert.lead': 'Placeholder format page.',
  'guide.title': 'Guide: {slug}',
  'guide.lead': 'Placeholder guide.',
  'compare.title': 'Comparison: {slug}',
  'compare.lead': 'Placeholder comparison page.',
  'app.noscript': 'This part of AnyPDF needs JavaScript.',
  'app.workspace.title': 'Workspace',
  'app.viewer.title': 'Viewer',
  'app.workflows.title': 'Workflows',
  'app.settings.title': 'Settings',
  'app.placeholderBody': 'Placeholder app screen.',
  'root.title': 'AnyPDF',
  'root.chooseLanguage': 'Choose a language',
  'notFound.title': 'Page not found',
  'dev.tokens.title': 'Design tokens',
  'dev.tokens.lead':
    'Every token from the token build, rendered live from its CSS custom property.',
  'dev.tokens.token': 'Token',
  'dev.tokens.property': 'Custom property',
  'dev.tokens.value': 'Value',
  'dev.tokens.preview': 'Preview',
  'dev.tokens.sample': 'Merge, split and sign PDFs on your device.',
  'dev.tokens.themesHeading': 'Themes',
  'dev.tokens.themeLight': 'Light theme',
  'dev.tokens.themeDark': 'Dark theme',
  'dev.tokens.rolesHeading': 'Typography roles',
  'dev.tokens.localesHeading': 'Locale overrides',
  'dev.tokens.localeLabel': 'Locale: {lang}',
} as const;

export type MessageKey = keyof typeof PLACEHOLDER_EN;

/**
 * TODO(P1-19): replace with the real i18n lookup. `locale` is accepted now so call sites already have
 * the shape P1-19 needs. `{name}` placeholders are filled from `params`.
 */
export function t(
  _locale: LocaleSegment,
  key: MessageKey,
  params?: Readonly<Record<string, string>>,
): string {
  const text: string = PLACEHOLDER_EN[key];
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match);
}

/** Tool name and lead keys for a tool ID (placeholder: only the sample tools have them). */
export function toolNameKey(id: string): MessageKey {
  const key = `tool.${id}.name`;
  if (!(key in PLACEHOLDER_EN)) throw new Error(`No placeholder name for tool ${id}`);
  return key as MessageKey;
}

export function toolLeadKey(id: string): MessageKey {
  const key = `tool.${id}.lead`;
  if (!(key in PLACEHOLDER_EN)) throw new Error(`No placeholder lead for tool ${id}`);
  return key as MessageKey;
}
