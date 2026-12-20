// Reporting a real person or room in a live build (Google Play's user content policy): the person picks a reason,
// says what happened (required for the serious reasons, lib/line-report reportProblem), may attach up to 3
// screenshots, and it goes to the moderators' queue (lib/live/account liveReport) with a calm thank-you after. A person
// reported from a room carries the room and their last lines there (Şikâyet kanıtları, owners 17 Dec 2026); the server
// copies the last direct messages between the two itself. For anyone or anything that isn't on the server (the
// prototype, demo people) the screen's own flow runs unchanged.
import { useState } from 'react';

import { LineReportSheet, type LineReport } from '@/components/line-report-sheet';
import { raw } from '@/lib/i18n';
import { cleanNote, type PersonLine } from '@/lib/line-report';
import { liveReport, reportsToServer, type ReportType } from '@/lib/live/account';
import { useApp } from '@/store';

/** Short reasons (the server keeps at most 60 characters). */
const REASONS: Record<ReportType, string[]> = raw({
  user: ['Başka uygulama reklamı', 'Sahte profil', 'Taciz veya hakaret', 'Uygunsuz içerik', 'Dolandırıcılık', 'Spam', '18 yaşından küçük olabilir'],
  room: ['Uygunsuz içerik', 'Taciz veya hakaret', 'Nefret söylemi', 'Spam veya reklam', 'Dolandırıcılık'],
  moment: ['Uygunsuz içerik', 'Taciz veya hakaret', 'Nefret söylemi', 'Spam veya reklam', 'Dolandırıcılık', 'Başkasının fotoğrafı'],
  comment: ['Taciz veya hakaret', 'Nefret söylemi', 'Spam veya reklam', 'Uygunsuz içerik'],
  family: ['Uygunsuz ad veya duyuru', 'Taciz veya hakaret', 'Nefret söylemi', 'Spam veya reklam', 'Dolandırıcılık'],
});
const TITLES: Record<ReportType, string> = { user: 'Kişiyi şikâyet et', room: 'Odayı şikâyet et', moment: 'Anı şikâyet et', comment: 'Yorumu şikâyet et', family: 'Aileyi şikâyet et' };

/**
 * What is reported. `note` adds context for the moderators when the person writes nothing (e.g. the room's name);
 * `onBlock` offers blocking after. A person reported from a room: `room` (its server id) and `lines` (their last lines
 * there, lib/line-report personLines); `photo` and `publicNo` show who it is.
 */
export type ReportTarget = {
  type: ReportType;
  id: string;
  name: string;
  note?: string;
  onBlock?: () => void;
  photo?: string;
  publicNo?: string | null;
  room?: string;
  lines?: readonly PersonLine[];
};

/** `start(target, prototype)` opens the report sheet for a server target, else runs `prototype`; render `sheet`. */
export function useReport() {
  const { logSafety } = useApp();
  const [target, setTarget] = useState<ReportTarget | null>(null);

  const start = (t: ReportTarget, prototype: () => void) => {
    if (!reportsToServer(t.type, t.id)) return prototype();
    // Usually opened from a menu that is still closing: one sheet at a time.
    setTimeout(() => setTarget(t), 300);
  };

  const report: LineReport | null = target
    ? {
        title: TITLES[target.type],
        reasons: REASONS[target.type],
        name: target.name,
        photo: target.photo,
        publicNo: target.publicNo,
        person: target.type === 'user',
        photos: true,
        // What the person wrote, else the context the screen gave (the room's name).
        send: (reason, note, photos) =>
          liveReport(target.type, target.id, reason, cleanNote(note) ?? target.note, undefined, { photos, room: target.room, lines: target.lines }),
        onSent: (reason) => {
          if (target.type === 'user') logSafety('Şikâyet etti', target.id, reason);
        },
        onBlock: target.onBlock,
      }
    : null;

  const sheet = <LineReportSheet report={report} onClose={() => setTarget(null)} />;
  return { start, sheet };
}
