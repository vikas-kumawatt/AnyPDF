/**
 * `virtual:anypdf/third-party` (scripts/lib/third-party.ts): every third-party notice the build ships,
 * collected at build time (ADR-0003 §7, P1-18). Import it only from build-time code (Astro pages and
 * endpoints), never from an island.
 */
declare module 'virtual:anypdf/third-party' {
  export type NoticeKind = 'anypdf' | 'engine' | 'font' | 'pack' | 'npm';
  export interface NoticeText {
    readonly file: string;
    readonly text: string;
  }
  export interface Notice {
    readonly kind: NoticeKind;
    readonly key: string;
    readonly name: string;
    readonly version: string;
    readonly spdx: string;
    readonly copyright: readonly string[];
    readonly source: string | undefined;
    readonly modification: string | undefined;
    readonly detail: string | undefined;
    readonly licences: readonly NoticeText[];
    readonly notices: readonly NoticeText[];
    readonly servedFiles: readonly string[];
  }
  export const thirdParty: {
    readonly notices: readonly Notice[];
    readonly packIds: readonly string[];
  };
}
