import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useUi } from '../i18n.tsx';
import { Icon } from '../icons.tsx';
import { Button, IconButton } from './Button.tsx';
import { STATUS_ICON, type Status } from './Status.tsx';

export interface ToastOptions {
  status: Status;
  message: string;
  /** Milliseconds before it hides by itself. Errors stay until dismissed (default for errors: 0 = never). */
  timeout?: number;
  /** One button next to the message ("Reload"). Give a toast with an action `timeout: 0`. */
  action?: { label: string; onClick: () => void };
}

interface ToastItem extends ToastOptions {
  id: number;
}

interface ToastApi {
  show: (toast: ToastOptions) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast() needs a <ToastProvider> above it');
  return api;
}

const DEFAULT_TIMEOUT = 6000;

/**
 * Hosts the toast region: a labelled landmark at the block end, inline end of the viewport. Messages
 * are announced through two live regions (polite for most, assertive for errors), and each uses the
 * monochrome status pattern.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useUi();
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setItems((list) => list.filter((i) => i.id !== id));
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const show = useCallback(
    (toast: ToastOptions) => {
      const id = next.current++;
      setItems((list) => [...list, { ...toast, id }]);
      const timeout = toast.timeout ?? (toast.status === 'error' ? 0 : DEFAULT_TIMEOUT);
      if (timeout > 0)
        timers.current.set(
          id,
          setTimeout(() => {
            dismiss(id);
          }, timeout),
        );
      return id;
    },
    [dismiss],
  );

  useEffect(() => {
    const all = timers.current;
    return () => {
      for (const timer of all.values()) clearTimeout(timer);
    };
  }, []);

  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);
  const render = (list: ToastItem[]) =>
    list.map((item) => (
      <li key={item.id} className="ui-toast ui-status" data-status={item.status}>
        <Icon name={STATUS_ICON[item.status]} />
        <p className="ui-status-text">
          <strong className="ui-status-label">{t(`ui.status.${item.status}`)}</strong>{' '}
          {item.message}
        </p>
        {item.action && (
          <Button variant="primary" onClick={item.action.onClick}>
            {item.action.label}
          </Button>
        )}
        <IconButton
          icon="close"
          label={t('ui.action.dismiss')}
          onClick={() => {
            dismiss(item.id);
          }}
        />
      </li>
    ));
  return (
    <ToastContext.Provider value={api}>
      {children}
      <section className="ui-toast-region" aria-label={t('ui.toast.region')}>
        <div aria-live="polite">
          <ol className="ui-toast-list">{render(items.filter((i) => i.status !== 'error'))}</ol>
        </div>
        <div role="alert" aria-live="assertive">
          <ol className="ui-toast-list">{render(items.filter((i) => i.status === 'error'))}</ol>
        </div>
      </section>
    </ToastContext.Provider>
  );
}
