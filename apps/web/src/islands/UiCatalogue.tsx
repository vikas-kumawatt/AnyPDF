import { ERROR_CLASSES, describeClass, type ErrorAction, type ErrorClass } from '@anypdf/errors';
import type { IslandI18n } from '@anypdf/i18n';
import { tokens } from '@anypdf/tokens';
import {
  BeforeAfter,
  Breadcrumbs,
  Button,
  Checkbox,
  ColorPicker,
  Combobox,
  CommandPalette,
  Dialog,
  Drawer,
  DropZone,
  EmptyState,
  ErrorPanel,
  Faq,
  FileCard,
  FontPicker,
  HowToSteps,
  IconButton,
  Input,
  LanguageSwitcher,
  NumberInput,
  PackGate,
  PageGrid,
  PageThumb,
  Popover,
  PositionPicker,
  Progress,
  Prose,
  RadioGroup,
  RangeInput,
  RelatedTools,
  SegmentedControl,
  Select,
  SizeBadge,
  Slider,
  StatusMessage,
  Tabs,
  ToastProvider,
  Toggle,
  Tooltip,
  UiProvider,
  useToast,
  type Crumb,
  type FaqItem,
  type GridPage,
  type HowToStep,
  type LanguageLink,
  type PackState,
  type Position,
  type RelatedTool,
} from '@anypdf/ui';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useT } from './useT.ts';

/**
 * The /dev/ui/ catalogue (P1-03, design.md §5): every @anypdf/ui component with working demos, in the
 * page's locale. The Astro page passes the `ui` and `pages` messages, the language links, and the
 * content that also goes into the page's JSON-LD (FAQ, how-to, breadcrumbs), so both match.
 * Never pass a `style` prop here (CSP, ADR-0001 §6).
 */
export interface UiCatalogueProps {
  i18n: IslandI18n;
  languages: readonly LanguageLink[];
  faq: readonly FaqItem[];
  steps: readonly HowToStep[];
  crumbs: readonly Crumb[];
  related: readonly RelatedTool[];
}

/** The component names shown in the catalogue: code identifiers, never translated. */
type Section =
  'actions' | 'forms' | 'overlays' | 'feedback' | 'files' | 'pickers' | 'navigation' | 'content';

function Demo({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="dev-ui-demo" data-ui-demo={name}>
      <h3 className="dev-ui-name">
        <code translate="no">{name}</code>
      </h3>
      <div className="dev-ui-stage">{children}</div>
    </div>
  );
}

function Group({ id, heading, children }: { id: Section; heading: string; children: ReactNode }) {
  return (
    <section
      id={`ui-${id}`}
      className="dev-ui-section"
      data-ui-section={id}
      aria-labelledby={`ui-${id}-h`}
    >
      <h2 id={`ui-${id}-h`}>{heading}</h2>
      <div className="dev-ui-grid">{children}</div>
    </section>
  );
}

const PAGES: GridPage[] = Array.from({ length: 8 }, (_, i) => ({
  id: `p${String(i + 1)}`,
  // A4 portrait, with one landscape page to show mixed sizes.
  width: i === 3 ? 842 : 595,
  height: i === 3 ? 595 : 842,
}));

function Catalogue({ i18n, languages, faq, steps, crumbs, related }: UiCatalogueProps) {
  const t = useT(i18n);
  const toast = useToast();
  const [theme, setTheme] = useState('light');
  const [fileName, setFileName] = useState('merged report');
  const [margin, setMargin] = useState<number | ''>(10);
  const [quality, setQuality] = useState('balanced');
  const [errorClass, setErrorClass] = useState<ErrorClass>('engine/damaged-file');
  const [errorAction, setErrorAction] = useState<ErrorAction | undefined>();
  const [ocr, setOcr] = useState('');
  const [bookmarks, setBookmarks] = useState(true);
  const [orientation, setOrientation] = useState('automatic');
  const [view, setView] = useState('grid');
  const [offline, setOffline] = useState(false);
  const [flatten, setFlatten] = useState(true);
  const [dpi, setDpi] = useState(150);
  const [range, setRange] = useState('1-3, 8, last');
  const [dialog, setDialog] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const [ran, setRan] = useState('');
  const [pack, setPack] = useState<PackState>('idle');
  const [packProgress, setPackProgress] = useState(0);
  const [chosen, setChosen] = useState(0);
  const [pages, setPages] = useState(PAGES);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(['p2', 'p3']));
  const [colour, setColour] = useState(tokens['color.text'].toLowerCase());
  const [font, setFont] = useState('serif');
  const [position, setPosition] = useState<Position>('bottomEnd');

  const [ready, setReady] = useState(false);
  useEffect(() => {
    setTheme(document.documentElement.dataset['theme'] ?? 'light');
    setReady(true);
  }, []);

  useEffect(() => {
    if (pack !== 'downloading') return;
    const timer = setInterval(() => {
      setPackProgress((p) => {
        if (p >= 1) {
          setPack('ready');
          return 1;
        }
        return Math.min(1, p + 0.2);
      });
    }, 400);
    return () => {
      clearInterval(timer);
    };
  }, [pack]);

  const onPalette = useCallback((open: boolean) => {
    setPalette(open);
  }, []);

  const commands = useMemo(
    () => [
      { id: 'open', label: t('pages.devUi.demo.cmdOpen'), shortcut: 'Ctrl+O' },
      { id: 'merge', label: t('pages.devUi.demo.cmdMerge') },
      { id: 'split', label: t('pages.devUi.demo.cmdSplit') },
      { id: 'compress', label: t('pages.devUi.demo.cmdCompress') },
      { id: 'settings', label: t('pages.devUi.demo.cmdSettings') },
    ],
    [t],
  );

  const fonts = [
    {
      value: 'serif',
      label: t('pages.devUi.demo.fontSerif'),
      family: tokens['font.heading'],
    },
    { value: 'sans', label: t('pages.devUi.demo.fontSans'), family: tokens['font.body'] },
    { value: 'mono', label: t('pages.devUi.demo.fontMono'), family: tokens['font.code'] },
  ];

  const languageOptions = (
    ['langEnglish', 'langGerman', 'langFrench', 'langArabic', 'langHindi', 'langJapanese'] as const
  ).map((k) => ({ value: k, label: t(`pages.devUi.demo.${k}`) }));

  const s = (k: Section) => t(`pages.devUi.sections.${k}`);

  return (
    <div className="dev-ui" data-state={ready ? 'ready' : 'static'}>
      <div className="dev-ui-toolbar">
        <SegmentedControl
          legend={t('pages.devUi.theme')}
          name="dev-ui-theme"
          value={theme}
          options={[
            { value: 'light', label: t('pages.devUi.themeLight') },
            { value: 'dark', label: t('pages.devUi.themeDark') },
          ]}
          onChange={(v) => {
            setTheme(v);
            if (v === 'dark') document.documentElement.dataset['theme'] = 'dark';
            else delete document.documentElement.dataset['theme'];
          }}
        />
        <p className="ui-field-hint">{t('pages.devUi.themeNote')}</p>
      </div>

      <Group id="actions" heading={s('actions')}>
        <Demo name="Button">
          <div className="dev-ui-row">
            <Button variant="primary" icon="arrow-end">
              {t('pages.devUi.demo.primary')}
            </Button>
            <Button variant="secondary" icon="upload">
              {t('pages.devUi.demo.secondary')}
            </Button>
            <Button variant="ghost">{t('pages.devUi.demo.ghost')}</Button>
            <Button variant="destructive">{t('pages.devUi.demo.destructive')}</Button>
            <Button variant="primary" disabled>
              {t('pages.devUi.demo.disabled')}
            </Button>
          </div>
        </Demo>
        <Demo name="IconButton">
          <div className="dev-ui-row">
            <IconButton icon="search" label={t('pages.devUi.demo.search')} />
            <IconButton
              icon="download"
              variant="secondary"
              label={t('pages.devUi.demo.download')}
            />
          </div>
        </Demo>
      </Group>

      <Group id="forms" heading={s('forms')}>
        <Demo name="Input">
          <Input
            label={t('pages.devUi.demo.fileName')}
            hint={t('pages.devUi.demo.fileNameHint')}
            value={fileName}
            onChange={(e) => {
              setFileName(e.target.value);
            }}
            error={
              /^[\p{L}\p{N} -]*$/u.test(fileName) ? undefined : t('pages.devUi.demo.fileNameError')
            }
          />
          <Input label={t('pages.devUi.demo.author')} optional defaultValue="" />
        </Demo>
        <Demo name="NumberInput">
          <NumberInput
            label={t('pages.devUi.demo.margin')}
            unit={t('pages.devUi.demo.unitMm')}
            value={margin}
            min={0}
            max={50}
            onChange={setMargin}
          />
        </Demo>
        <Demo name="Select">
          <Select
            label={t('pages.devUi.demo.quality')}
            value={quality}
            onChange={(e) => {
              setQuality(e.target.value);
            }}
            options={[
              { value: 'high', label: t('pages.devUi.demo.qualityHigh') },
              { value: 'balanced', label: t('pages.devUi.demo.qualityBalanced') },
              { value: 'small', label: t('pages.devUi.demo.qualitySmall') },
            ]}
          />
        </Demo>
        <Demo name="Combobox">
          <Combobox
            label={t('pages.devUi.demo.ocrLanguage')}
            placeholder={t('pages.devUi.demo.ocrPlaceholder')}
            options={languageOptions}
            value={ocr}
            onChange={setOcr}
          />
        </Demo>
        <Demo name="Slider">
          <Slider
            label={t('pages.devUi.demo.resolution')}
            min={72}
            max={600}
            step={1}
            value={dpi}
            onChange={setDpi}
            format={(v) => t('pages.devUi.demo.dpi', { value: v })}
          />
        </Demo>
        <Demo name="Toggle">
          <Toggle
            label={t('pages.devUi.demo.offline')}
            hint={t('pages.devUi.demo.offlineHint')}
            checked={offline}
            onChange={setOffline}
          />
          <Toggle label={t('pages.devUi.demo.flatten')} checked={flatten} onChange={setFlatten} />
        </Demo>
        <Demo name="Checkbox">
          <Checkbox
            label={t('pages.devUi.demo.keepBookmarks')}
            hint={t('pages.devUi.demo.keepBookmarksHint')}
            checked={bookmarks}
            onChange={(e) => {
              setBookmarks(e.target.checked);
            }}
          />
          <Checkbox label={t('pages.devUi.demo.flatten')} defaultChecked={false} />
        </Demo>
        <Demo name="RadioGroup">
          <RadioGroup
            legend={t('pages.devUi.demo.orientation')}
            name="dev-ui-orientation"
            value={orientation}
            onChange={setOrientation}
            options={[
              { value: 'portrait', label: t('pages.devUi.demo.portrait') },
              { value: 'landscape', label: t('pages.devUi.demo.landscape') },
              { value: 'automatic', label: t('pages.devUi.demo.automatic') },
            ]}
          />
        </Demo>
        <Demo name="SegmentedControl">
          <SegmentedControl
            legend={t('pages.devUi.demo.view')}
            name="dev-ui-view"
            value={view}
            onChange={setView}
            options={[
              { value: 'grid', label: t('pages.devUi.demo.viewGrid') },
              { value: 'list', label: t('pages.devUi.demo.viewList') },
              { value: 'details', label: t('pages.devUi.demo.viewDetails') },
            ]}
          />
        </Demo>
        <Demo name="RangeInput">
          <RangeInput
            label={t('pages.devUi.demo.pages')}
            pageCount={12}
            value={range}
            onChange={(v) => {
              setRange(v);
            }}
          />
          <RangeInput
            label={t('pages.devUi.demo.pages')}
            pageCount={12}
            value="2-20"
            onChange={() => undefined}
          />
        </Demo>
      </Group>

      <Group id="overlays" heading={s('overlays')}>
        <Demo name="Tooltip">
          <Tooltip text={t('pages.devUi.demo.tooltip')}>
            <button type="button" className="ui-button" data-variant="secondary">
              {t('pages.devUi.demo.tooltipTrigger')}
            </button>
          </Tooltip>
        </Demo>
        <Demo name="Popover">
          <Popover label={t('pages.devUi.demo.popover')}>
            <p>{t('pages.devUi.demo.popoverBody')}</p>
          </Popover>
        </Demo>
        <Demo name="Dialog">
          <Button
            variant="destructive"
            onClick={() => {
              setDialog(true);
            }}
          >
            {t('pages.devUi.demo.openDialog')}
          </Button>
          <Dialog
            open={dialog}
            onClose={() => {
              setDialog(false);
            }}
            title={t('pages.devUi.demo.dialogTitle')}
            footer={
              <>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDialog(false);
                  }}
                >
                  {t('pages.devUi.demo.cancel')}
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => {
                    setDialog(false);
                  }}
                >
                  {t('pages.devUi.demo.confirm')}
                </Button>
              </>
            }
          >
            <p>{t('pages.devUi.demo.dialogBody')}</p>
          </Dialog>
        </Demo>
        <Demo name="Drawer">
          <Button
            onClick={() => {
              setDrawer(true);
            }}
          >
            {t('pages.devUi.demo.openDrawer')}
          </Button>
          <Drawer
            open={drawer}
            onClose={() => {
              setDrawer(false);
            }}
            title={t('pages.devUi.demo.drawerTitle')}
          >
            <p>{t('pages.devUi.demo.drawerBody')}</p>
            <Checkbox label={t('pages.devUi.demo.keepBookmarks')} defaultChecked />
          </Drawer>
        </Demo>
        <Demo name="Toast">
          <div className="dev-ui-row">
            <Button
              onClick={() => {
                toast.show({ status: 'success', message: t('pages.devUi.demo.toastSuccessText') });
              }}
            >
              {t('pages.devUi.demo.toastSuccess')}
            </Button>
            <Button
              onClick={() => {
                toast.show({ status: 'error', message: t('pages.devUi.demo.toastErrorText') });
              }}
            >
              {t('pages.devUi.demo.toastError')}
            </Button>
          </div>
        </Demo>
        <Demo name="CommandPalette">
          <Button
            icon="search"
            onClick={() => {
              setPalette(true);
            }}
          >
            {t('pages.devUi.demo.openPalette')}
          </Button>
          <kbd className="ui-kbd" translate="no">
            {'Ctrl+K'}
          </kbd>
          <p className="ui-field-hint" aria-live="polite">
            {ran ? t('pages.devUi.demo.cmdRan', { command: ran }) : ''}
          </p>
          <CommandPalette
            open={palette}
            onOpenChange={onPalette}
            commands={commands}
            shortcut
            onRun={(id) => {
              setRan(commands.find((c) => c.id === id)?.label ?? id);
            }}
          />
        </Demo>
      </Group>

      <Group id="feedback" heading={s('feedback')}>
        <Demo name="StatusMessage">
          <div className="dev-ui-stack">
            <StatusMessage status="success">{t('pages.devUi.demo.statusSuccess')}</StatusMessage>
            <StatusMessage status="warning">{t('pages.devUi.demo.statusWarning')}</StatusMessage>
            <StatusMessage status="error">{t('pages.devUi.demo.statusError')}</StatusMessage>
            <StatusMessage status="info">{t('pages.devUi.demo.statusInfo')}</StatusMessage>
          </div>
        </Demo>
        <Demo name="Progress">
          <div className="dev-ui-stack">
            <Progress
              label={t('pages.devUi.demo.progress')}
              value={0.42}
              detail={t('pages.devUi.demo.progressDetail')}
            />
            <Progress label={t('pages.devUi.demo.progressUnknown')} />
          </div>
        </Demo>
        <Demo name="SizeBadge">
          <div className="dev-ui-row">
            <SizeBadge bytes={4_200_000} />
            <SizeBadge bytes={1_150_000} before={4_200_000} />
            <SizeBadge bytes={5_000_000} before={4_200_000} />
          </div>
        </Demo>
        <Demo name="EmptyState">
          <EmptyState
            level={4}
            title={t('pages.devUi.demo.emptyTitle')}
            actions={
              <Button variant="primary" icon="upload">
                {t('pages.devUi.demo.secondary')}
              </Button>
            }
          >
            {t('pages.devUi.demo.emptyBody')}
          </EmptyState>
        </Demo>
        <Demo name="ErrorPanel">
          <Select
            label={t('pages.devUi.demo.errorClass')}
            value={errorClass}
            onChange={(e) => {
              setErrorClass(e.target.value as ErrorClass);
              setErrorAction(undefined);
            }}
            options={ERROR_CLASSES.filter((c) => !describeClass(c).silent).map((c) => ({
              value: c,
              label: c,
            }))}
          />
          <ErrorPanel level={4} error={describeClass(errorClass)} onAction={setErrorAction} />
          {errorAction ? (
            <p data-error-action-chosen={errorAction}>
              {t('pages.devUi.demo.errorAction', { action: errorAction })}
            </p>
          ) : null}
        </Demo>
        <Demo name="PackGate">
          <PackGate
            level={4}
            name={t('pages.devUi.demo.packName')}
            bytes={38_600_000}
            state={pack}
            progress={packProgress}
            onDownload={() => {
              setPackProgress(0);
              setPack('downloading');
            }}
            onDismiss={() => undefined}
          />
          {pack !== 'idle' ? (
            <Button
              variant="ghost"
              onClick={() => {
                setPack('idle');
              }}
            >
              {t('pages.devUi.demo.packReset')}
            </Button>
          ) : null}
        </Demo>
      </Group>

      <Group id="files" heading={s('files')}>
        <Demo name="DropZone">
          <DropZone
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            acceptLabel={t('pages.devUi.demo.accepts')}
            onFiles={(files) => {
              setChosen(files.length);
            }}
          />
          <p className="ui-field-hint" aria-live="polite">
            {chosen ? t('pages.devUi.demo.chosen', { count: chosen }) : ''}
          </p>
        </Demo>
        <Demo name="FileCard">
          <div className="dev-ui-stack">
            <FileCard
              name="quarterly-summary-with-a-very-long-file-name-2026.pdf"
              bytes={2_480_000}
              pages={24}
              onRemove={() => undefined}
            />
            <FileCard
              name="application-form.pdf"
              bytes={310_000}
              pages={3}
              status={{ status: 'warning', message: t('pages.devUi.demo.fileWarning') }}
              onRemove={() => undefined}
            />
          </div>
        </Demo>
        <Demo name="PageThumb">
          <div className="dev-ui-row">
            <PageThumb number={1} count={12} width={595} height={842} />
            <PageThumb number={2} count={12} width={595} height={842} selected />
            <PageThumb number={3} count={12} width={842} height={595} />
          </div>
        </Demo>
        <Demo name="PageGrid">
          <PageGrid
            pages={pages}
            selected={selected}
            onSelect={setSelected}
            onReorder={(from, to) => {
              setPages((list) => {
                const next = [...list];
                const [moved] = next.splice(from, 1);
                if (moved) next.splice(to, 0, moved);
                return next;
              });
            }}
          />
        </Demo>
      </Group>

      <Group id="pickers" heading={s('pickers')}>
        <Demo name="ColorPicker">
          <ColorPicker
            label={t('pages.devUi.demo.colour')}
            hint={t('pages.devUi.demo.colourHint')}
            value={colour}
            onChange={setColour}
          />
        </Demo>
        <Demo name="FontPicker">
          <FontPicker
            label={t('pages.devUi.demo.font')}
            fonts={fonts}
            value={font}
            onChange={setFont}
            sample={t('pages.devUi.demo.fontSample')}
          />
        </Demo>
        <Demo name="PositionPicker">
          <PositionPicker
            legend={t('pages.devUi.demo.position')}
            name="dev-ui-position"
            value={position}
            onChange={setPosition}
            disabled={['middle']}
          />
        </Demo>
        <Demo name="BeforeAfter">
          <BeforeAfter
            before={
              <div className="dev-ui-pane" data-pattern="hatch">
                {t('pages.devUi.demo.before')}
              </div>
            }
            after={
              <div className="dev-ui-pane" data-pattern="dots">
                {t('pages.devUi.demo.after')}
              </div>
            }
          />
        </Demo>
      </Group>

      <Group id="navigation" heading={s('navigation')}>
        <Demo name="Tabs">
          <Tabs
            label={t('pages.devUi.demo.tabs')}
            items={[
              {
                id: 'options',
                label: t('pages.devUi.demo.tabOptions'),
                panel: <p>{t('pages.devUi.demo.panelOptions')}</p>,
              },
              {
                id: 'preview',
                label: t('pages.devUi.demo.tabPreview'),
                panel: <p>{t('pages.devUi.demo.panelPreview')}</p>,
              },
              {
                id: 'help',
                label: t('pages.devUi.demo.tabHelp'),
                panel: <p>{t('pages.devUi.demo.panelHelp')}</p>,
              },
            ]}
          />
        </Demo>
        <Demo name="Breadcrumbs">
          <Breadcrumbs label={t('common.nav.breadcrumb')} items={crumbs} />
        </Demo>
        <Demo name="LanguageSwitcher">
          <LanguageSwitcher
            links={languages}
            label={t('common.language.switcher')}
            currentLabel={t('common.language.current', {
              name: languages.find((l) => l.current)?.name ?? '',
            })}
          />
        </Demo>
      </Group>

      <Group id="content" heading={s('content')}>
        <Demo name="Faq">
          <Faq level={4} heading={t('pages.devUi.demo.faqHeading')} items={faq} />
        </Demo>
        <Demo name="HowToSteps">
          <HowToSteps level={4} heading={t('pages.devUi.demo.howHeading')} steps={steps} />
        </Demo>
        <Demo name="RelatedTools">
          <RelatedTools level={4} heading={t('pages.devUi.demo.relatedHeading')} tools={related} />
        </Demo>
        <Demo name="Prose">
          <Prose>
            <h4>{t('pages.devUi.demo.proseHeading')}</h4>
            <p>{t('pages.devUi.demo.proseIntro')}</p>
            <ul>
              <li>{t('pages.devUi.demo.proseItem1')}</li>
              <li>{t('pages.devUi.demo.proseItem2')}</li>
            </ul>
            <blockquote>{t('pages.devUi.demo.proseQuote')}</blockquote>
            <p>
              {t('pages.devUi.demo.proseCodeLabel')} <code translate="no">{'1-5, 8, 10-'}</code>
            </p>
          </Prose>
        </Demo>
      </Group>
    </div>
  );
}

export default function UiCatalogue(props: UiCatalogueProps) {
  return (
    <UiProvider i18n={props.i18n}>
      <ToastProvider>
        <Catalogue {...props} />
      </ToastProvider>
    </UiProvider>
  );
}
