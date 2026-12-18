import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The Playwright image that runs Chromium e2e in CI and `pnpm test:e2e:docker` (e2e/docker/) must be
 * the one screenshot baselines were made in, and must match the installed Playwright: a newer
 * browser in the image than in node_modules can't be launched, and an image changed in one place
 * only would make CI compare against baselines rendered elsewhere.
 */
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('e2e Docker image', () => {
  const { image } = JSON.parse(read('e2e/docker/image.json')) as { image: string };
  const pkg = JSON.parse(read('package.json')) as { devDependencies: Record<string, string> };

  it('is the official Playwright image, pinned by tag and digest', () => {
    expect(image).toMatch(/^mcr\.microsoft\.com\/playwright:v[\d.]+-\w+@sha256:[0-9a-f]{64}$/);
  });

  it('matches the @playwright/test version', () => {
    const tag = /:v([\d.]+)-/.exec(image)?.[1];
    expect(tag).toBe(pkg.devDependencies['@playwright/test']);
  });

  it('is the image of the CI job E2E (chromium)', () => {
    const images = [...read('.github/workflows/ci.yml').matchAll(/^\s+image:\s*(\S+)\s*$/gm)].map(
      (m) => m[1],
    );
    expect(images).toEqual([image]);
  });
});
