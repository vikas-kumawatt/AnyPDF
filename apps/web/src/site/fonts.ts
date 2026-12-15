import { fontPreloadsFor } from '@anypdf/tokens';

/**
 * Font preloading (P1-27, design.md §2.6). The token build decides which files each locale
 * preloads (`fontPreloads` in @anypdf/tokens: the Latin body subset and the heading font on Latin
 * pages, the script fonts on Arabic and Devanagari pages, nothing on CJK pages); this maps those
 * file names to the URLs Vite gives the same files when fonts.css links them, so a preload and the
 * @font-face request hit one URL.
 */
const urls = import.meta.glob<string>('../../../../packages/tokens/fonts/files/*.woff2', {
  query: '?url',
  import: 'default',
  eager: true,
});

const byFile = new Map(
  Object.entries(urls).map(([path, url]) => [path.split('/').pop() ?? '', url]),
);

/** URLs of the font files to preload on a page in `lang`. */
export function fontPreloadUrls(lang: string): string[] {
  return fontPreloadsFor(lang).map((file) => {
    const url = byFile.get(file);
    if (!url)
      throw new Error(`Font ${file} is listed for preload but not in packages/tokens/fonts/files`);
    return url;
  });
}
