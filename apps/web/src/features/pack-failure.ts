import { PackError } from '@anypdf/storage/packs';
import type { PackFailure } from '@anypdf/ui';

/** Maps the manager's error codes to the dialog's failure messages. */
export function packFailure(error: unknown): PackFailure | 'aborted' {
  if (!(error instanceof PackError)) return 'other';
  switch (error.code) {
    case 'aborted':
      return 'aborted';
    case 'network':
      return 'network';
    case 'integrity':
      return 'integrity';
    case 'quota-exceeded':
      return 'quota';
    default:
      return 'other';
  }
}
