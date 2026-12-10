/**
 * Encrypted PDFs (Standard security handler). All passwords are invented test values and are
 * listed in the manifest (`expect.userPassword` / `expect.ownerPassword`).
 */
import {
  ALL_PERMISSIONS,
  makeEncryptor,
  type Permissions,
  type Revision,
} from '../../gen/pdf-crypt.ts';
import { PdfDoc, flateStream, n, ref } from '../../gen/pdf.ts';
import { info } from '../../gen/doc.ts';
import { xmpPacket, xmpStream } from '../../gen/xmp.ts';
import { paragraphs } from '../../gen/text.ts';
import { Rng, utf8 } from '../../gen/util.ts';
import type { Spec } from '../types.ts';
import { gen, pdf } from './common.ts';

const G = gen('encrypted.ts');

interface Case {
  id: string;
  revision: Revision;
  user: string;
  owner: string;
  perms: Permissions;
  tags: string[];
  description: string;
  encryptMetadata?: boolean;
  xref?: 'stream';
}

const NO_PRINT_NO_COPY: Permissions = { fillForms: true, extractForAccessibility: true };

const CASES: Case[] = [
  {
    id: 'rc4-40-user-password',
    revision: 2,
    user: 'bench-user',
    owner: 'bench-owner',
    perms: ALL_PERMISSIONS,
    tags: ['rc4-40', 'r2', 'user-password'],
    description: 'RC4 40-bit (R2) with a user password.',
  },
  {
    id: 'rc4-128-user-password',
    revision: 3,
    user: 'bench-user',
    owner: 'bench-owner',
    perms: ALL_PERMISSIONS,
    tags: ['rc4-128', 'r3', 'user-password'],
    description: 'RC4 128-bit (R3) with a user password.',
  },
  {
    id: 'aes-128-user-password',
    revision: 4,
    user: 'bench-user',
    owner: 'bench-owner',
    perms: ALL_PERMISSIONS,
    tags: ['aes-128', 'r4', 'user-password'],
    description: 'AES-128 (R4, AESV2) with a user password.',
  },
  {
    id: 'aes-256-user-password',
    revision: 6,
    user: 'bench-user',
    owner: 'bench-owner',
    perms: ALL_PERMISSIONS,
    tags: ['aes-256', 'r6', 'user-password'],
    description: 'AES-256 (R6, AESV3) with a user password.',
  },
  {
    id: 'aes-256-owner-only-restricted',
    revision: 6,
    user: '',
    owner: 'bench-owner',
    perms: NO_PRINT_NO_COPY,
    tags: ['aes-256', 'r6', 'owner-password-only', 'permissions', 'no-print', 'no-copy'],
    description:
      'AES-256 with only an owner password: opens without a password, but printing, copying and editing are not permitted.',
  },
  {
    id: 'rc4-128-owner-only-no-modify',
    revision: 3,
    user: '',
    owner: 'bench-owner',
    perms: { print: true, printHighQuality: true, copy: true, extractForAccessibility: true },
    tags: ['rc4-128', 'r3', 'owner-password-only', 'permissions', 'no-modify'],
    description: 'RC4 128-bit, owner password only; modifying and assembling are not permitted.',
  },
  {
    id: 'aes-256-unicode-password',
    revision: 6,
    user: 'pässwörd-测试-٣',
    owner: 'owner-pässwörd',
    perms: ALL_PERMISSIONS,
    tags: ['aes-256', 'r6', 'unicode-password', 'saslprep'],
    description: 'AES-256 with a non-ASCII user password (UTF-8, NFKC).',
  },
  {
    id: 'aes-128-metadata-unencrypted',
    revision: 4,
    user: 'bench-user',
    owner: 'bench-owner',
    perms: ALL_PERMISSIONS,
    encryptMetadata: false,
    tags: ['aes-128', 'r4', 'encrypt-metadata-false', 'xmp'],
    description: 'AES-128 with EncryptMetadata false: the XMP stream stays readable.',
  },
  {
    id: 'rc4-128-xref-stream',
    revision: 3,
    user: 'bench-user',
    owner: 'bench-owner',
    perms: ALL_PERMISSIONS,
    xref: 'stream',
    tags: ['rc4-128', 'r3', 'xref-stream'],
    description: 'RC4 128-bit with a cross-reference stream (which must not be encrypted).',
  },
];

export function encryptedSpecs(): Spec[] {
  const specs: Spec[] = CASES.map((c) => ({
    id: `encrypted-${c.id}`,
    file: `encrypted/${c.id}.pdf`,
    category: 'encrypted',
    generator: G,
    purposes: ['open', 'encryption', 'render', 'extract-text'],
    tags: ['encrypted', ...c.tags],
    description: `${c.description} Passwords are listed in expect.`,
    lang: ['en'],
    expect: {
      opens: true,
      encrypted: true,
      userPassword: c.user,
      ownerPassword: c.owner,
      ...(c.user ? { errorClass: 'wrong-password' as const } : {}),
    },
    build: () => {
      const id = utf8(c.id.padEnd(16, '-').slice(0, 16));
      const enc = makeEncryptor({
        revision: c.revision,
        userPassword: c.user,
        ownerPassword: c.owner,
        permissions: c.perms,
        id,
        rng: new Rng(`enc-${c.id}`),
        ...(c.encryptMetadata === undefined ? {} : { encryptMetadata: c.encryptMetadata }),
      });
      return pdf(
        `encrypted-${c.id}`,
        (b, rng, use) => {
          b.flow(use('sans'), 11, paragraphs(rng, 6));
          if (c.encryptMetadata === false) {
            b.catalog['Metadata'] = b.doc.add(
              xmpStream(xmpPacket({ title: 'Readable metadata in an encrypted file' })),
            );
          }
        },
        {
          id,
          encrypt: enc,
          version: c.revision === 6 ? '2.0' : c.revision === 4 ? '1.6' : '1.4',
          ...(c.xref ? { xref: c.xref } : {}),
        },
      );
    },
  }));
  specs.push({
    id: 'encrypted-unknown-security-handler',
    file: 'encrypted/unknown-security-handler.pdf',
    category: 'encrypted',
    generator: G,
    purposes: ['open', 'encryption'],
    tags: ['encrypted', 'unsupported-handler', 'public-key-like'],
    description:
      'Encrypt dictionary naming a security handler no reader has (/AnyPDFTestHandler). Tools must report "unsupported encryption", not "damaged".',
    expect: { opens: false, encrypted: true, errorClass: 'unsupported' },
    build: () => {
      const doc = new PdfDoc();
      const pages = doc.alloc();
      const content = doc.add(flateStream({}, utf8('BT /F1 18 Tf 72 760 Td (unreadable) Tj ET')));
      const page = doc.add({
        Type: n('Page'),
        Parent: pages,
        MediaBox: [0, 0, 595.28, 841.89],
        Contents: content,
      });
      doc.set(pages, { Type: n('Pages'), Kids: [page], Count: 1 });
      const root = doc.add({ Type: n('Catalog'), Pages: pages });
      const enc = doc.add({ Filter: n('AnyPDFTestHandler'), V: 4, Length: 128, R: 1 });
      const bytes = doc.save({
        root,
        info: doc.add(info('unknown handler')),
        id: utf8('unknown-handler!'),
        trailerExtra: { Encrypt: ref(enc.num) },
      }).bytes;
      return { bytes, pages: 1 };
    },
  });
  return specs;
}
