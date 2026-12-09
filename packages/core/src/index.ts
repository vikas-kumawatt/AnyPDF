/**
 * @anypdf/core: small shared helpers with no dependencies.
 * Placeholder package from the P0-05 scaffold; real modules arrive in Phase 1.
 */

/** Exhaustiveness check for discriminated unions. */
export function assertNever(value: never, message = 'Unexpected value'): never {
  throw new Error(`${message}: ${String(value)}`);
}

/** Type guard that drops null and undefined, for use with Array.prototype.filter. */
export function isDefined<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}
