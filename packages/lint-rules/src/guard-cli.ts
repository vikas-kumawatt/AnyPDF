/**
 * `pnpm lint:tokens`: the CI grep guard (src/guard.ts). Exits 1 and lists every finding when a font
 * name or colour literal appears in shipped source outside packages/tokens.
 */
import { format, scan } from './guard.ts';

const findings = scan();
if (findings.length > 0) {
  console.error(format(findings));
  console.error(`\n${String(findings.length)} design value(s) outside packages/tokens.`);
  process.exit(1);
}
console.log('Token grep guard: no font names or colour literals outside packages/tokens.');
