/**
 * PDF Standard security handler, written from ISO 32000-1 §7.6.3 and ISO 32000-2 §7.6.4:
 * RC4 40-bit (R2), RC4 128-bit (R3), AES-128 (R4) and AES-256 (R6). Used only to make the
 * encrypted part of the benchmark corpus. The passwords are documented in the manifest.
 */
import { createCipheriv, createHash } from 'node:crypto';
import { Name, Stream, hex, n, type Dict, type Val } from './pdf.ts';
import { concat, type Rng, utf8 } from './util.ts';

const PAD = Uint8Array.from(
  Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex'),
);

const md5 = (...parts: Uint8Array[]) =>
  new Uint8Array(createHash('md5').update(concat(parts)).digest());

export function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const S = new Uint8Array(256);
  for (let i = 0; i < 256; i++) S[i] = i;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + (S[i] as number) + (key[i % key.length] as number)) & 255;
    [S[i], S[j]] = [S[j] as number, S[i] as number];
  }
  const out = new Uint8Array(data.length);
  let i = 0;
  j = 0;
  for (let k = 0; k < data.length; k++) {
    i = (i + 1) & 255;
    j = (j + (S[i] as number)) & 255;
    [S[i], S[j]] = [S[j] as number, S[i] as number];
    out[k] = (data[k] as number) ^ (S[((S[i] as number) + (S[j] as number)) & 255] as number);
  }
  return out;
}

function padPassword(pw: string): Uint8Array {
  const b = Uint8Array.from(Buffer.from(pw, 'latin1')).slice(0, 32);
  return concat([b, PAD.slice(0, 32 - b.length)]);
}

function aesCbc(bits: 128 | 256, key: Uint8Array, iv: Uint8Array, data: Uint8Array, pad: boolean) {
  const c = createCipheriv(`aes-${String(bits)}-cbc`, key, iv);
  c.setAutoPadding(pad);
  return new Uint8Array(Buffer.concat([c.update(data), c.final()]));
}

/** Permission flags (ISO 32000-1 Table 22). Unlisted bits are set as the spec requires. */
export interface Permissions {
  print?: boolean;
  modify?: boolean;
  copy?: boolean;
  annotate?: boolean;
  fillForms?: boolean;
  extractForAccessibility?: boolean;
  assemble?: boolean;
  printHighQuality?: boolean;
}

export function permissionBits(p: Permissions): number {
  let v = 0xfffff0c0;
  if (p.print) v |= 1 << 2;
  if (p.modify) v |= 1 << 3;
  if (p.copy) v |= 1 << 4;
  if (p.annotate) v |= 1 << 5;
  if (p.fillForms) v |= 1 << 8;
  if (p.extractForAccessibility) v |= 1 << 9;
  if (p.assemble) v |= 1 << 10;
  if (p.printHighQuality) v |= 1 << 11;
  return v | 0;
}

export const ALL_PERMISSIONS: Permissions = {
  print: true,
  modify: true,
  copy: true,
  annotate: true,
  fillForms: true,
  extractForAccessibility: true,
  assemble: true,
  printHighQuality: true,
};

export interface Encryptor {
  dict(): Dict;
  encrypt(num: number, gen: number, data: Uint8Array): Uint8Array;
  /** True for objects that must not be encrypted (the metadata stream if EncryptMetadata false). */
  isExempt(num: number, v: Val | Stream): boolean;
}

export type Revision = 2 | 3 | 4 | 6;

export interface EncryptOptions {
  revision: Revision;
  userPassword: string;
  ownerPassword: string;
  permissions: Permissions;
  /** First element of the trailer ID (R2–R4 key derivation). */
  id: Uint8Array;
  rng: Rng;
  encryptMetadata?: boolean;
}

/** Algorithm 2.B (ISO 32000-2): the R6 hash. */
function hash2B(pw: Uint8Array, salt: Uint8Array, udata: Uint8Array): Uint8Array {
  let K = new Uint8Array(
    createHash('sha256')
      .update(concat([pw, salt, udata]))
      .digest(),
  );
  let i = 0;
  for (;;) {
    const unit = concat([pw, K, udata]);
    const K1 = new Uint8Array(unit.length * 64);
    for (let r = 0; r < 64; r++) K1.set(unit, r * unit.length);
    const E = aesCbc(128, K.slice(0, 16), K.slice(16, 32), K1, false);
    let sum = 0;
    for (let b = 0; b < 16; b++) sum += E[b] as number;
    const alg = ['sha256', 'sha384', 'sha512'][sum % 3] as string;
    K = new Uint8Array(createHash(alg).update(E).digest());
    i++;
    if (i >= 64 && (E[E.length - 1] as number) <= i - 32) break;
  }
  return K.slice(0, 32);
}

export function makeEncryptor(o: EncryptOptions): Encryptor {
  const P = permissionBits(o.permissions);
  const encryptMetadata = o.encryptMetadata ?? true;
  const Pbytes = new Uint8Array(4);
  new DataView(Pbytes.buffer).setInt32(0, P, true);
  const isExempt = (_num: number, v: Val | Stream) =>
    !encryptMetadata &&
    v instanceof Stream &&
    v.dict['Type'] instanceof Name &&
    v.dict['Type'].v === 'Metadata';

  if (o.revision === 6) {
    const fileKey = o.rng.bytes(32);
    const up = utf8(o.userPassword.normalize('NFKC')).slice(0, 127);
    const op = utf8(o.ownerPassword.normalize('NFKC')).slice(0, 127);
    const uvs = o.rng.bytes(8);
    const uks = o.rng.bytes(8);
    const U = concat([hash2B(up, uvs, new Uint8Array(0)), uvs, uks]);
    const UE = aesCbc(256, hash2B(up, uks, new Uint8Array(0)), new Uint8Array(16), fileKey, false);
    const ovs = o.rng.bytes(8);
    const oks = o.rng.bytes(8);
    const O = concat([hash2B(op, ovs, U), ovs, oks]);
    const OE = aesCbc(256, hash2B(op, oks, U), new Uint8Array(16), fileKey, false);
    const permsPlain = concat([
      Pbytes,
      Uint8Array.from([0xff, 0xff, 0xff, 0xff]),
      utf8(encryptMetadata ? 'T' : 'F'),
      utf8('adb'),
      o.rng.bytes(4),
    ]);
    const ecb = createCipheriv('aes-256-ecb', fileKey, null);
    ecb.setAutoPadding(false);
    const Perms = new Uint8Array(Buffer.concat([ecb.update(permsPlain), ecb.final()]));
    return {
      isExempt,
      dict: () => ({
        Filter: n('Standard'),
        V: 5,
        R: 6,
        Length: 256,
        CF: {
          StdCF: { Type: n('CryptFilter'), AuthEvent: n('DocOpen'), CFM: n('AESV3'), Length: 32 },
        },
        StmF: n('StdCF'),
        StrF: n('StdCF'),
        O: hex(O),
        U: hex(U),
        OE: hex(OE),
        UE: hex(UE),
        P,
        Perms: hex(Perms),
        EncryptMetadata: encryptMetadata,
      }),
      encrypt: (_num, _gen, data) => {
        const iv = o.rng.bytes(16);
        return concat([iv, aesCbc(256, fileKey, iv, data, true)]);
      },
    };
  }

  const R = o.revision;
  const keyLen = R === 2 ? 5 : 16;
  // Algorithm 3: O entry.
  let ok = md5(padPassword(o.ownerPassword || o.userPassword));
  if (R >= 3) for (let i = 0; i < 50; i++) ok = md5(ok);
  const okey = ok.slice(0, keyLen);
  let O = rc4(okey, padPassword(o.userPassword));
  if (R >= 3) {
    for (let i = 1; i <= 19; i++)
      O = rc4(
        okey.map((b) => b ^ i),
        O,
      );
  }
  // Algorithm 2: file key.
  const extra =
    R >= 4 && !encryptMetadata ? Uint8Array.from([255, 255, 255, 255]) : new Uint8Array(0);
  let k = md5(padPassword(o.userPassword), O, Pbytes, o.id, extra);
  if (R >= 3) for (let i = 0; i < 50; i++) k = md5(k.slice(0, keyLen));
  const key = k.slice(0, keyLen);
  // Algorithms 4 and 5: U entry.
  let U: Uint8Array;
  if (R === 2) U = rc4(key, PAD);
  else {
    let x = rc4(key, md5(PAD, o.id));
    for (let i = 1; i <= 19; i++)
      x = rc4(
        key.map((b) => b ^ i),
        x,
      );
    U = concat([x, new Uint8Array(16)]);
  }
  const aes = R === 4;
  const objKey = (num: number, gen: number) => {
    const nb = Uint8Array.from([
      num & 255,
      (num >> 8) & 255,
      (num >> 16) & 255,
      gen & 255,
      gen >> 8,
    ]);
    return md5(key, nb, aes ? utf8('sAlT') : new Uint8Array(0)).slice(0, Math.min(keyLen + 5, 16));
  };
  return {
    isExempt,
    dict: () => {
      const base: Dict = {
        Filter: n('Standard'),
        V: R === 2 ? 1 : R === 3 ? 2 : 4,
        R,
        Length: keyLen * 8,
        O: hex(O),
        U: hex(U),
        P,
      };
      if (R === 4) {
        base['CF'] = {
          StdCF: { Type: n('CryptFilter'), AuthEvent: n('DocOpen'), CFM: n('AESV2'), Length: 16 },
        };
        base['StmF'] = n('StdCF');
        base['StrF'] = n('StdCF');
        base['EncryptMetadata'] = encryptMetadata;
      }
      return base;
    },
    encrypt: (num, gen, data) => {
      const k2 = objKey(num, gen);
      if (!aes) return rc4(k2, data);
      const iv = o.rng.bytes(16);
      return concat([iv, aesCbc(128, k2, iv, data, true)]);
    },
  };
}
