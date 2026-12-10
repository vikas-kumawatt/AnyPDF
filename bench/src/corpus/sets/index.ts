/** Every corpus spec, in manifest order. Add new sets here. */
import type { Spec } from '../types.ts';
import { chromiumSpecs } from './chromium.ts';
import { damagedSpecs } from './damaged.ts';
import { encryptedSpecs } from './encrypted.ts';
import { formsSpecs } from './forms.ts';
import { imagesPdfSpecs } from './images-pdf.ts';
import { imagesSpecs } from './images.ts';
import { largeSpecs } from './large.ts';
import { multilingualSpecs } from './multilingual.ts';
import { officeSpecs } from './office.ts';
import { otherInputsSpecs } from './other-inputs.ts';
import { redactionSpecs } from './redaction.ts';
import { scannedSpecs } from './scanned.ts';
import { structureSpecs } from './structure.ts';
import { tablesSpecs } from './tables.ts';
import { taggedSpecs } from './tagged.ts';
import { textSpecs } from './text.ts';

export const ALL_SPECS: Spec[] = [
  ...textSpecs(),
  ...structureSpecs(),
  ...multilingualSpecs(),
  ...encryptedSpecs(),
  ...damagedSpecs(),
  ...tablesSpecs(),
  ...formsSpecs(),
  ...taggedSpecs(),
  ...chromiumSpecs(),
  ...imagesPdfSpecs(),
  ...scannedSpecs(),
  ...redactionSpecs(),
  ...largeSpecs(),
  ...officeSpecs(),
  ...imagesSpecs(),
  ...otherInputsSpecs(),
];
