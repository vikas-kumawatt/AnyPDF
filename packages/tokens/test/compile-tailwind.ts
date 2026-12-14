import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { compile } from 'tailwindcss';

const require = createRequire(import.meta.url);

/**
 * Compiles `css` with Tailwind v4 the way an app would (`@import 'tailwindcss'` first) and
 * generates utilities for the class names found in `html`. Test helper; the app's build does
 * this through its Tailwind plugin.
 */
export async function compileTailwind(css: string, html: string, base: string): Promise<string> {
  const compiler = await compile(css, {
    base,
    loadStylesheet: (id, from) => {
      const path =
        id === 'tailwindcss'
          ? require.resolve('tailwindcss/index.css')
          : resolve(from, id.endsWith('.css') ? id : `${id}.css`);
      return Promise.resolve({ path, base: dirname(path), content: readFileSync(path, 'utf8') });
    },
  });
  const candidates = [...html.matchAll(/class="([^"]*)"/g)].flatMap((m) =>
    (m[1] ?? '').split(/\s+/).filter(Boolean),
  );
  return compiler.build(candidates);
}
