import { describe, expect, it } from 'vitest';
import { assertNever, isDefined } from './index';

describe('isDefined', () => {
  it('filters out null and undefined but keeps falsy values', () => {
    expect([0, '', null, false, undefined, 1].filter(isDefined)).toEqual([0, '', false, 1]);
  });
});

describe('assertNever', () => {
  it('throws with the value in the message', () => {
    expect(() => assertNever('x' as never)).toThrow('Unexpected value: x');
  });
});
