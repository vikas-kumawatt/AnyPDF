import type { IslandI18n } from '@anypdf/i18n';
import { UiProvider } from '@anypdf/ui';
import { DiagnosticsPanel } from '../features/diagnostics/DiagnosticsPanel.tsx';

/**
 * The diagnostics panel as an island (P1-23), for /dev/diagnostics/. The page passes
 * `islandMessages(locale, ['ui', 'app'])`. Settings (P1-18) renders `DiagnosticsPanel` inside its own
 * island instead.
 */
export interface DiagnosticsProps {
  i18n: IslandI18n;
}

export default function Diagnostics({ i18n }: DiagnosticsProps) {
  return (
    <UiProvider i18n={i18n}>
      <DiagnosticsPanel />
    </UiProvider>
  );
}
