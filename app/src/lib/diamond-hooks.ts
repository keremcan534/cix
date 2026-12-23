// What the Gelir screens share besides the server's reads (lib/live/diamond-ledger): the day in Türkiye, and the demo's records.
import { useEffect, useMemo, useState } from 'react';

import { dayOf, demoRows, type Row } from '@/lib/diamond-ledger';
import { shown } from '@/lib/i18n';
import { INCOME_LABEL } from '@/lib/income-label';
import { liveMode } from '@/lib/live';
import { useApp, type EarningSource } from '@/store';

/** The day it is in Türkiye by the phone's clock; an open screen goes on to the new day at midnight. */
export function useTrDay(): string {
  const [day, setDay] = useState(() => dayOf(Date.now()));
  useEffect(() => {
    const t = setInterval(() => setDay(dayOf(Date.now())), 20_000);
    return () => clearInterval(t);
  }, []);
  return day;
}

/** The demo's records as rows; none in a live build, whose rows are the server's. */
export function useDemoRows(today: string): Row[] {
  const { earnings, ledger } = useApp();
  const live = liveMode();
  return useMemo(() => (live ? [] : demoRows(earnings, ledger.map((l) => ({ ...l, reason: shown(l.reason) })), today, (s) => INCOME_LABEL[s as EarningSource])), [live, earnings, ledger, today]);
}
