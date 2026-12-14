import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkI18n } from './check-lib.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { errors, warnings } = checkI18n(root);
for (const w of warnings) console.warn(`warning  ${w}`);
for (const e of errors) console.error(`error    ${e}`);
console.log(`i18n:check: ${String(errors.length)} error(s), ${String(warnings.length)} warning(s)`);
process.exitCode = errors.length > 0 ? 1 : 0;
