// One sheet at a time on iPhone. iOS shows a <Modal> from the screen's root controller and refuses while that
// controller is still showing or closing another one: a sheet opened in the same moment another closes never appears
// (React thinks it is open), and in the room the Menü button then did nothing until something else was opened.
// Android just stacks them. So on iPhone what a sheet opens waits until it has gone (SHEET_GAP_MS), and a sheet that
// replaces another one opens only after the first has closed. report-sheet and chat-thread wait the same way.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { SHEET_GAP_MS, mustWaitForSheet } from '@/lib/sheet-gap-core';

export { SHEET_GAP_MS };

/** Runs what a sheet's button does once the sheet has closed: at once on Android, after SHEET_GAP_MS on iPhone. */
export function afterSheet(run: () => void, platform: string = Platform.OS) {
  if (platform === 'ios') setTimeout(run, SHEET_GAP_MS);
  else run();
}

/**
 * A sheet kept in its own state beside another one (`under`: the other's value, null when closed). On iPhone it opens
 * once the other has closed, and `close(then)` runs `then` (going back to the other) once this one has: unless a new
 * sheet opened from it meanwhile, which takes its place. On Android everything is at once.
 */
export function useSheetBeside<T>(under: unknown) {
  const [value, setNow] = useState<T | null>(null);
  const below = useRef(under);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Whether a sheet is on its way: nothing is on screen for a moment, yet nothing has ended. */
  const waiting = useRef(false);
  useEffect(() => {
    below.current = under;
  }, [under]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const later = useCallback((run: () => void, ms: number) => {
    waiting.current = true;
    timer.current = setTimeout(() => {
      waiting.current = false;
      run();
    }, ms);
  }, []);
  const set = useCallback(
    (next: T | null) => {
      clearTimeout(timer.current);
      waiting.current = false;
      if (mustWaitForSheet(Platform.OS, below.current, next)) later(() => setNow(next), SHEET_GAP_MS);
      else setNow(next);
    },
    [later],
  );
  const close = useCallback(
    (then?: () => void) => {
      set(null);
      if (!then) return;
      if (Platform.OS !== 'ios') return then();
      // After what the closed sheet's button does (afterSheet): that may open another sheet, or the one below itself.
      later(() => below.current == null && then(), SHEET_GAP_MS + 60);
    },
    [set, later],
  );
  const isWaiting = useCallback(() => waiting.current, []);
  return [value, set, close, isWaiting] as const;
}

/**
 * useState for "which sheet is open" (null: none), every value its own <Modal>. On iPhone, going straight from one
 * sheet to another closes the first, then opens the next SHEET_GAP_MS later; anything else is at once.
 */
export function useSheetState<T>(initial: T | null = null) {
  const [value, setNow] = useState<T | null>(initial);
  const shown = useRef<T | null>(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    shown.current = value;
  }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const set = useCallback((next: T | null) => {
    clearTimeout(timer.current);
    if (!mustWaitForSheet(Platform.OS, shown.current, next)) return setNow(next);
    setNow(null);
    shown.current = null;
    timer.current = setTimeout(() => setNow(next), SHEET_GAP_MS);
  }, []);
  return [value, set] as const;
}
