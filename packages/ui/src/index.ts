/**
 * @anypdf/ui: the component library v1 (design.md §5, P1-03). Import the styles once per page with
 * `import '@anypdf/ui/ui.css'` and wrap each island in `<UiProvider i18n={…}>` with the `ui` namespace
 * among its messages. Catalogue: `/dev/ui/` (apps/web). Guide: packages/ui/README.md.
 */
export { UiProvider, useUi, type UiContextValue, type UiProviderProps, type UiT } from './i18n.tsx';
export { Icon, type IconName, type IconProps } from './icons.tsx';
export {
  Button,
  IconButton,
  type ButtonProps,
  type ButtonVariant,
  type IconButtonProps,
} from './components/Button.tsx';
export {
  StatusMessage,
  STATUS_ICON,
  type Status,
  type StatusMessageProps,
} from './components/Status.tsx';
export { Field, type FieldIds, type FieldProps } from './components/Field.tsx';
export {
  Checkbox,
  Input,
  NumberInput,
  RadioGroup,
  SegmentedControl,
  Select,
  Slider,
  Toggle,
  type CheckboxProps,
  type InputProps,
  type NumberInputProps,
  type RadioGroupProps,
  type SegmentedControlProps,
  type SelectOption,
  type SelectProps,
  type SliderProps,
  type ToggleProps,
} from './components/Inputs.tsx';
export { Combobox, type ComboboxProps } from './components/Combobox.tsx';
export { RangeInput, type RangeInputProps } from './components/RangeInput.tsx';
export {
  Dialog,
  Drawer,
  Popover,
  Tooltip,
  type DialogProps,
  type PopoverProps,
  type TooltipProps,
} from './components/Overlays.tsx';
export {
  PackConsentDialog,
  type PackConsentDialogProps,
  type PackDialogState,
  type PackFailure,
  type PackLicenceInfo,
} from './components/PackDialog.tsx';
export { PasswordDialog, type PasswordDialogProps } from './components/PasswordDialog.tsx';
export { ToastProvider, useToast, type ToastOptions } from './components/Toast.tsx';
export {
  EmptyState,
  ErrorPanel,
  PackGate,
  Progress,
  SizeBadge,
  type EmptyStateProps,
  type ErrorPanelCopyProps,
  type ErrorPanelErrorProps,
  type ErrorPanelProps,
  type PackGateProps,
  type PackState,
  type ProgressProps,
  type SizeBadgeProps,
} from './components/Feedback.tsx';
export {
  DropOverlay,
  DropZone,
  FileCard,
  PageThumb,
  type DropOverlayProps,
  type DropZoneProps,
  type FileCardProps,
  type PageThumbProps,
} from './components/Files.tsx';
export { PageGrid, type GridPage, type PageGridProps } from './components/PageGrid.tsx';
export {
  BeforeAfter,
  ColorPicker,
  FontPicker,
  POSITIONS,
  PositionPicker,
  type BeforeAfterProps,
  type ColorPickerProps,
  type FontOption,
  type FontPickerProps,
  type Position,
  type PositionPickerProps,
} from './components/Pickers.tsx';
export {
  Breadcrumbs,
  LanguageSwitcher,
  Tabs,
  type BreadcrumbsProps,
  type Crumb,
  type LanguageLink,
  type LanguageSwitcherProps,
  type TabItem,
  type TabsProps,
} from './components/Navigation.tsx';
export {
  CommandPalette,
  type Command,
  type CommandPaletteProps,
} from './components/CommandPalette.tsx';
export {
  Faq,
  HowToSteps,
  Prose,
  RelatedTools,
  type FaqItem,
  type FaqProps,
  type HowToStep,
  type HowToStepsProps,
  type RelatedTool,
  type RelatedToolsProps,
} from './components/Content.tsx';
export { breadcrumbJsonLd, faqJsonLd, howToJsonLd, jsonLdScript } from './jsonld.ts';
export {
  ENGLISH_KEYWORDS,
  parsePageRange,
  toRuns,
  type RangeError,
  type RangeKeywords,
  type RangeResult,
} from './range.ts';
