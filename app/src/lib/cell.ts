// A small value outside a component's own state, drawn only by the pieces that read it. The room keeps its gift
// flights, its effects' line, its chat and its seat emoji in cells: one of them changing draws that piece, not the
// whole room with its sheets and mics (the room was drawn two or three times per gift tap).
import { useCallback, useSyncExternalStore } from 'react';

export type Cell<T> = {
  get: () => T;
  /** Sets the value, or works it out from the present one; the same value tells nobody. Never while drawing. */
  set: (next: T | ((now: T) => T)) => void;
  sub: (listener: () => void) => () => void;
};

/** A cell to read and listen to, not to set: what a piece that only shows it gets. */
export type ReadCell<T> = Pick<Cell<T>, 'get' | 'sub'>;

export function newCell<T>(first: T): Cell<T> {
  let now = first;
  const listeners = new Set<() => void>();
  return {
    get: () => now,
    set: (next) => {
      const v = typeof next === 'function' ? (next as (now: T) => T)(now) : next;
      if (Object.is(v, now)) return;
      now = v;
      for (const l of [...listeners]) l();
    },
    sub: (listener) => {
      // Its own wrapper: the same function twice is two listeners.
      const own = () => listener();
      listeners.add(own);
      return () => void listeners.delete(own);
    },
  };
}

/**
 * The same cell for a piece that is only looked at: while `away` (the app in the background; `change` tells when that
 * changes) it keeps its last value and wakes nobody, and the way back shows the present one at once. The cell itself
 * goes on as before. A room left open in the background drew every chat line for nobody to see.
 */
export function stillWhileAway<T>(cell: ReadCell<T>, away: () => boolean, change: (listener: () => void) => () => void): ReadCell<T> {
  let seen = cell.get();
  return {
    get: () => (away() ? seen : (seen = cell.get())),
    sub: (listener) => {
      const off = cell.sub(() => away() || listener());
      const offChange = change(() => away() || listener());
      return () => {
        off();
        offChange();
      };
    },
  };
}

/** The cell's value, or what `pick` takes of it (a plain value or a kept object): drawn again only when that changes. */
export function useCell<T>(cell: ReadCell<T>): T;
export function useCell<T, R>(cell: ReadCell<T>, pick: (v: T) => R): R;
export function useCell<T, R>(cell: ReadCell<T>, pick?: (v: T) => R): T | R {
  const read = useCallback(() => (pick ? pick(cell.get()) : cell.get()), [cell, pick]);
  return useSyncExternalStore(cell.sub, read, read);
}
