// Token use the ESLint token rules allow (test/eslint.test.ts): no token rule may fail here.
import { cssVar, readToken } from '@anypdf/tokens';

const ROLES = ['h1', 'h2'] as const;

export function Allowed({ el, split }: { el: HTMLElement; split: number }) {
  el.style.setProperty('--ui-split', `${String(split)}%`);
  el.style.marginInlineStart = cssVar('space.2');
  el.style.setProperty('padding-inline-end', cssVar('space.4'));
  const fill = readToken('color.text');
  const sizes = ROLES.map((role) => `var(--text-${role}-size)`);
  return (
    <div className="ms-2 pe-4 p-4 z-modal duration-fast bg-surface text-h1 font-heading md:gap-2">
      <span title={[fill, ...sizes, cssVar('button.bg'), 'var(--color-text)'].join()} />
    </div>
  );
}
