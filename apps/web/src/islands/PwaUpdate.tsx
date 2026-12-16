import type { IslandI18n } from '@anypdf/i18n';
import { ToastProvider, UiProvider, useToast } from '@anypdf/ui';
import { useEffect } from 'react';
import { jobsRunning, startPersistence, watchForUpdate } from '../pwa/update.ts';
import { useT } from './useT.ts';

/**
 * The "new version" notice and the start-up storage request (P1-04, architecture §7). Mounted on every
 * page that already hydrates an island (app routes and tool pages); public pages ship no script file,
 * so their new version applies once every tab is closed. Renders only the toast region.
 */
export interface PwaUpdateProps {
  /** `islandMessages(locale, ['ui', 'app'])`. */
  i18n: IslandI18n;
}

function Watcher({ i18n }: PwaUpdateProps) {
  const t = useT(i18n);
  const toast = useToast();
  useEffect(() => {
    const stopPersistence = startPersistence();
    const container = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
    const stopWatching = container
      ? watchForUpdate(container, (update) => {
          const id = toast.show({
            status: 'info',
            message: t('app.update.available'),
            timeout: 0,
            action: {
              label: t('app.update.reload'),
              onClick: () => {
                toast.dismiss(id);
                if (jobsRunning())
                  toast.show({ status: 'info', message: t('app.update.waiting'), timeout: 0 });
                void update.apply();
              },
            },
          });
        })
      : () => undefined;
    return () => {
      stopPersistence();
      stopWatching();
    };
  }, [t, toast]);
  return null;
}

export default function PwaUpdate({ i18n }: PwaUpdateProps) {
  return (
    <UiProvider i18n={i18n}>
      <ToastProvider>
        <Watcher i18n={i18n} />
      </ToastProvider>
    </UiProvider>
  );
}
