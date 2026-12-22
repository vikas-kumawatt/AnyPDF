/**
 * Names shared by the inline guard (`early-drop.js`) and `usePageIntake`. The guard is plain ES2019
 * inlined in the page, so it repeats these literals; `intake.test.ts` checks they match.
 */
/** `window[EARLY_DROPS]`: files dropped before the island started listening. */
export const EARLY_DROPS = '__anypdfEarlyDrops';
/** `window[INTAKE_READY]`: true once an island listens for drops itself. */
export const INTAKE_READY = '__anypdfIntakeReady';
