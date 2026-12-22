import { tokens } from '@anypdf/tokens';
import type { APIRoute } from 'astro';
import {
  FILE_HANDLER_ACCEPT,
  LAUNCH_CLIENT_MODE,
  SHARE_TARGET_ACTION,
  SHARE_TARGET_FILES_FIELD,
  SW_SCOPE,
  launchPath,
} from '../pwa/config.ts';
import { getT } from '../site/i18n.ts';
import { DEFAULT_LOCALE } from '../site/locales.ts';

/**
 * /manifest.webmanifest (P1-04, architecture §7). One manifest for the whole origin, in the default
 * locale: `id` and `scope` are `/`, so every locale is the same installed app. Strings come from the
 * catalogue and colours from the tokens. TODO(P1-29): `start_url` is the root page; it follows the
 * root redirect decision. Localised manifests are an open question in ADR-0009.
 */
export const GET: APIRoute = () => {
  const t = getT(DEFAULT_LOCALE.code);
  const segment = DEFAULT_LOCALE.segment;
  const files = FILE_HANDLER_ACCEPT;
  const manifest = {
    id: SW_SCOPE,
    name: t('common.pwa.name'),
    short_name: t('common.pwa.shortName'),
    description: t('common.pwa.description'),
    lang: DEFAULT_LOCALE.code,
    dir: DEFAULT_LOCALE.dir,
    start_url: SW_SCOPE,
    scope: SW_SCOPE,
    display: 'standalone',
    theme_color: tokens['color.bg'],
    background_color: tokens['color.bg'],
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      {
        src: '/icon-monochrome-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'monochrome',
      },
    ],
    // The app shell reads the files from `launchQueue` on the viewer (P1-16, src/intake/).
    file_handlers: [{ action: launchPath(segment, 'file'), accept: files }],
    // The service worker answers this POST and keeps the files for the viewer (src/sw/sw.ts, P1-16).
    share_target: {
      action: SHARE_TARGET_ACTION,
      method: 'POST',
      enctype: 'multipart/form-data',
      params: {
        files: [
          {
            name: SHARE_TARGET_FILES_FIELD,
            accept: Object.entries(files).flatMap(([type, exts]) => [type, ...exts]),
          },
        ],
      },
    },
    launch_handler: { client_mode: LAUNCH_CLIENT_MODE },
  };
  return new Response(JSON.stringify(manifest, null, 2), {
    headers: { 'Content-Type': 'application/manifest+json' },
  });
};
