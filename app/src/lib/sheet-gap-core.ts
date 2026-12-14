// lib/sheet-gap's rule, plain logic (the unit tests import it).

/** How long iOS takes to close a sheet (its slide or fade) before another may open. */
export const SHEET_GAP_MS = 350;

/** Whether opening `next` while `shown` is open must wait for `shown` to close first (iPhone only). */
export const mustWaitForSheet = (platform: string, shown: unknown, next: unknown) => platform === 'ios' && shown != null && next != null && next !== shown;
