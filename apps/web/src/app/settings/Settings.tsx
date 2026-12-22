/**
 * The /{locale}/settings/ screen (P1-18, PLAT-11, design.md §4.6–4.7): General (language), Appearance
 * (theme), Storage, Offline packs, Diagnostics, About and Licences. Loaded lazily by the app shell.
 *
 * Every setting is kept in this browser and nothing is sent anywhere:
 * - Language: `localStorage["anypdf.locale"]` (P1-29), the same key the language links write; "Follow
 *   browser" removes it, so `/` suggests from the browser again. Picking a language opens Settings
 *   in it (design.md §4.7).
 * - Theme: a `[data-theme-control]` select, wired by the inline theme boot script like the header's
 *   (P1-02): no script of its own. The header keeps its switch on every page; this one is the same
 *   control with an explanation (decision recorded in still-open.md's resolution, memory.md).
 * - Storage, packs: through `@anypdf/storage` (StorageSettings, PackSettings).
 * - Diagnostics: P1-23's `DiagnosticsPanel`, which copies only when asked.
 * - Licences: links to the generated licences page and /third-party-licenses.txt (ADR-0003 §7).
 *
 * Not here yet (still-open.md): default output naming and DPI (PLAT-11) and the opt-in recent files
 * list (PLAT-04).
 */
import { PUBLIC_LOCALES, type IslandI18n } from '@anypdf/i18n';
import { Select, StatusMessage, UiProvider } from '@anypdf/ui';
import { useEffect, useId, useState } from 'react';
import { DiagnosticsPanel } from '../../features/diagnostics/DiagnosticsPanel.tsx';
import {
  currentThemePreference,
  readLocalePreference,
  THEME_PREFERENCES,
  writeLocalePreference,
} from '../../site/preferences.ts';
import { appPath, infoPath, THIRD_PARTY_TEXT_PATH } from '../../site/routes.ts';
import '../../styles/settings.css';
import { PackSettings } from './PackSettings.tsx';
import { StorageSettings } from './StorageSettings.tsx';
import type { SettingsT } from './types.ts';

export const SETTINGS_SECTIONS = [
  'general',
  'appearance',
  'storage',
  'packs',
  'diagnostics',
  'about',
  'licences',
] as const;
type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

const SOURCE_URL = 'https://github.com/vikas-kumawatt/AnyPDF';
const FOLLOW = 'follow';

export interface SettingsProps {
  /** `islandMessages(locale, ['common', 'app', 'ui'])`. */
  readonly i18n: IslandI18n;
  readonly t: SettingsT;
  /** URL segment of the page's locale. */
  readonly segment: string;
  /** Ids of the packs this build serves. */
  readonly packIds: readonly string[];
}

function Section({
  id,
  t,
  children,
}: {
  id: SettingsSection;
  t: SettingsT;
  children: React.ReactNode;
}) {
  return (
    <section
      className="settings-section"
      id={`settings-${id}`}
      aria-labelledby={`settings-${id}-title`}
      data-settings-section={id}
    >
      <h2 id={`settings-${id}-title`}>{t(`app.settings.sections.${id}`)}</h2>
      {children}
    </section>
  );
}

function LanguageSetting({
  t,
  segment,
  generation,
}: {
  t: SettingsT;
  segment: string;
  generation: number;
}) {
  const name = useId();
  const [value, setValue] = useState<string | undefined>();
  const [saveFailed, setSaveFailed] = useState(false);

  // Read after mount (and again after "Clear all data"): storage is the browser's, not the HTML's.
  useEffect(() => {
    setValue(readLocalePreference() ?? FOLLOW);
  }, [generation]);

  function choose(next: string): void {
    setValue(next);
    const saved = writeLocalePreference(next === FOLLOW ? undefined : next);
    setSaveFailed(!saved);
    if (next !== FOLLOW && next !== segment) location.assign(appPath(next, 'settings'));
  }

  const options = [
    { value: FOLLOW, label: t('app.settings.language.follow'), lang: undefined, dir: undefined },
    ...PUBLIC_LOCALES.map((l) => ({ value: l.segment, label: l.name, lang: l.code, dir: l.dir })),
  ];

  return (
    <fieldset className="ui-fieldset" aria-describedby={`${name}-hint`} data-language-setting>
      <legend className="ui-field-label">{t('app.settings.language.legend')}</legend>
      <p id={`${name}-hint`} className="ui-field-hint">
        {t('app.settings.language.hint')}
      </p>
      <div className="settings-languages" data-ready={value === undefined ? undefined : 'true'}>
        {options.map((o) => (
          <div className="ui-check" key={o.value}>
            <input
              id={`${name}-${o.value}`}
              type="radio"
              className="ui-check-input"
              name={name}
              value={o.value}
              checked={value === o.value}
              disabled={value === undefined}
              aria-describedby={o.value === FOLLOW ? `${name}-follow` : undefined}
              onChange={() => {
                choose(o.value);
              }}
            />
            <label htmlFor={`${name}-${o.value}`} className="ui-check-label">
              {/* lang for screen readers; dir on an inline span keeps the radio row's layout. Other
                  languages' names use system fonts, not their script's web font (P1-27). */}
              <span
                lang={o.lang}
                dir={o.dir}
                data-language-name={o.lang && o.value !== segment ? '' : undefined}
              >
                {o.label}
              </span>
            </label>
            {o.value === FOLLOW ? (
              <p id={`${name}-follow`} className="ui-field-hint ui-check-hint">
                {t('app.settings.language.followHint')}
              </p>
            ) : null}
          </div>
        ))}
      </div>
      {saveFailed ? (
        <StatusMessage status="warning" live>
          {t('app.settings.language.saveFailed')}
        </StatusMessage>
      ) : null}
    </fieldset>
  );
}

function ThemeSetting({ t, generation }: { t: SettingsT; generation: number }) {
  // Uncontrolled: the theme boot script saves and applies a change on any [data-theme-control]
  // and sets the value of every control when the preference changes (other tabs, the header).
  // `key` re-reads the preference after "Clear all data".
  return (
    <Select
      key={generation}
      label={t('app.settings.theme.label')}
      hint={t('app.settings.theme.hint')}
      options={THEME_PREFERENCES.map((p) => ({ value: p, label: t(`common.theme.${p}`) }))}
      defaultValue={currentThemePreference()}
      data-theme-control=""
      data-settings-theme=""
    />
  );
}

/** After "Clear all data" the theme key is gone: apply "system" now, as the next page would. */
function resetTheme(): void {
  for (const el of document.querySelectorAll<HTMLSelectElement>('select[data-theme-control]')) {
    el.value = 'system';
  }
  document
    .querySelector('select[data-theme-control]')
    ?.dispatchEvent(new Event('change', { bubbles: true }));
}

function SettingsScreen({ t, segment, packIds }: Omit<SettingsProps, 'i18n'>) {
  const [generation, setGeneration] = useState(0);
  return (
    <div className="settings" data-settings="ready">
      <p className="settings-lead">{t('app.settings.lead')}</p>
      <nav aria-label={t('app.settings.contents')} className="settings-contents">
        <ul>
          {SETTINGS_SECTIONS.map((id) => (
            <li key={id}>
              <a href={`#settings-${id}`}>{t(`app.settings.sections.${id}`)}</a>
            </li>
          ))}
        </ul>
      </nav>

      <Section id="general" t={t}>
        <LanguageSetting t={t} segment={segment} generation={generation} />
      </Section>

      <Section id="appearance" t={t}>
        <ThemeSetting t={t} generation={generation} />
      </Section>

      <Section id="storage" t={t}>
        <StorageSettings
          t={t}
          onCleared={() => {
            resetTheme();
            setGeneration((g) => g + 1);
          }}
        />
      </Section>

      <Section id="packs" t={t}>
        <p>{t('app.settings.packs.lead')}</p>
        <PackSettings t={t} packIds={packIds} generation={generation} />
      </Section>

      {/* The panel is its own titled section (P1-23): hosted as it is, at heading level 2. */}
      <div
        className="settings-section"
        id="settings-diagnostics"
        data-settings-section="diagnostics"
      >
        <DiagnosticsPanel headingLevel={2} />
      </div>

      <Section id="about" t={t}>
        <p>{t('app.settings.about.lead')}</p>
        <dl className="settings-facts" data-about>
          <dt>{t('app.settings.about.version')}</dt>
          <dd dir="ltr" data-about-version>
            {__ANYPDF_BUILD__.version}
          </dd>
          <dt>{t('app.settings.about.build')}</dt>
          <dd dir="ltr" data-about-build>
            {__ANYPDF_BUILD__.commit}
          </dd>
          <dt>{t('app.settings.about.licence')}</dt>
          <dd>{t('app.settings.about.licenceValue')}</dd>
          <dt>{t('app.settings.about.source')}</dt>
          <dd dir="ltr">
            <a href={SOURCE_URL} rel="noreferrer">
              {SOURCE_URL}
            </a>
          </dd>
        </dl>
        <p>
          <a href={infoPath(segment, 'privacy')}>{t('app.settings.about.privacy')}</a>
        </p>
      </Section>

      <Section id="licences" t={t}>
        <p>{t('app.settings.licences.lead')}</p>
        <ul className="settings-links">
          <li>
            <a href={infoPath(segment, 'licenses')} data-licences-page>
              {t('app.settings.licences.page')}
            </a>
          </li>
          <li>
            <a href={THIRD_PARTY_TEXT_PATH} data-licences-text>
              {t('app.settings.licences.text')}
            </a>
          </li>
        </ul>
      </Section>
    </div>
  );
}

export default function Settings({ i18n, ...rest }: SettingsProps) {
  return (
    <UiProvider i18n={i18n}>
      <SettingsScreen {...rest} />
    </UiProvider>
  );
}
