// Breaks the ESLint token rules on purpose (test/eslint.test.ts). It is linted under the path of a
// real packages/ui component. Each line marked "expect:" must fail with every rule it names; no
// other line may fail a token rule.
import { cssVar } from '@anypdf/tokens';

export function RawValues({ el }: { el: HTMLElement }) {
  el.style.setProperty('inline-size', '12px'); // expect: anypdf/no-raw-design-values
  el.style.marginLeft = cssVar('space.2'); // expect: anypdf/no-physical-css
  el.style.setProperty('padding-right', cssVar('space.2')); // expect: anypdf/no-physical-css
  el.style.cssText = `gap: 0.5rem`; // expect: anypdf/no-raw-design-values
  const ink = '#ff0000'; // expect: anypdf/no-raw-design-values
  const shade = 'rgb(0 0 0 / 50%)'; // expect: anypdf/no-raw-design-values
  const family = "'Instrument Sans', sans-serif"; // expect: anypdf/no-raw-design-values
  const system = 'Georgia'; // expect: anypdf/no-raw-design-values
  const grey = cssVar('color.gray.500'); // expect: anypdf/token-only
  const size = cssVar('font.size.lg'); // expect: anypdf/token-only
  const unknown = 'var(--brand-blue)'; // expect: anypdf/token-only
  const primitive = 'var(--color-alpha-black-48)'; // expect: anypdf/token-only
  return (
    <div
      className="ml-2 text-right" // expect: anypdf/no-physical-css
      title={[ink, shade, family, system, grey, size, unknown, primitive].join()}
    >
      <span className="text-[14px] p-[3px]" /> {/* expect: tailwindcss/no-arbitrary-value */}
      <span className="bg-[#000]" /> {/* expect: tailwindcss/no-arbitrary-value anypdf/no-raw-design-values */}
      <span className="z-10 md:duration-150" /> {/* expect: anypdf/no-raw-design-values */}
      <span
        style={{ paddingLeft: '4px' }} // expect: anypdf/no-physical-css anypdf/no-raw-design-values
      />
    </div>
  );
}
