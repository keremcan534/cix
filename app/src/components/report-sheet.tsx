// Reporting a real person or room in a live build (Google Play's user content policy): the person picks a reason,
// says what happened (required for the serious reasons, lib/line-report reportProblem), may attach up to 3
// screenshots, and it goes to the moderators' queue (lib/live/account liveReport) with a calm thank-you after. For a
// person the sheet lists what they wrote, in the room I am in or just left and to me, and the reporter picks the lines
// it is about (owners, 25 Dec 2026); a report with neither a line, nor an explanation, nor a screenshot doesn't go. A
// person reported from a room carries the room and their last lines there (owners, 17 Dec 2026); the server copies the
// last direct messages between the two itself. For anyone or anything that isn't on the server (the
// prototype, demo people) the screen's own flow runs unchanged.
import { useState } from 'react';

import { LineReportSheet, type LineReport } from '@/components/line-report-sheet';
import { raw } from '@/lib/i18n';
import { cleanNote, dmLines, pickList, pickedEvidence, type PersonLine, type PickLine } from '@/lib/line-report';
import { liveReport, reportsToServer, type ReportType } from '@/lib/live/account';
import { lastRoomLines } from '@/lib/room-lines';
import { messagePreview } from '@/components/ReactionArt';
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
 * What is reported. `note` adds context for the moderators when the person writes nothing (e.g. "Bire bir görüşme");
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
  const { logSafety, conversations } = useApp();
  const [target, setTarget] = useState<(ReportTarget & { pick: PickLine[]; pickRoom?: string }) | null>(null);

  const start = (t: ReportTarget, prototype: () => void) => {
    if (!reportsToServer(t.type, t.id)) return prototype();
    // Usually opened from a menu that is still closing: one sheet at a time.
    // What they wrote, as it is now: the list stands still while the sheet is open.
    const near = t.type === 'user' && !t.room ? lastRoomLines(t.id) : null;
    const chat = t.type === 'user' ? conversations.find((c) => c.userId === t.id)?.messages ?? [] : [];
    const pick = t.type === 'user' ? pickList(t.lines ?? near?.lines ?? [], dmLines(chat, messagePreview)) : [];
    setTimeout(() => setTarget({ ...t, pick, pickRoom: near?.room }), 300);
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
        lines: target.type === 'user' ? target.pick : undefined,
        // An Anlar post or a comment is what is reported, the team sees it; a person, a room or a family needs more.
        needsProof: target.type !== 'moment' && target.type !== 'comment',
        // What the person wrote, else the context the screen gave.
        send: (reason, note, photos, picked) => {
          const e = pickedEvidence(target.pick, picked, !!target.room);
          return liveReport(target.type, target.id, reason, cleanNote(note) ?? target.note, undefined, { photos, room: target.room ?? (e.lines.length ? target.pickRoom : undefined), ...e });
        },
        onSent: (reason) => {
          if (target.type === 'user') logSafety('Şikâyet etti', target.id, reason);
        },
        onBlock: target.onBlock,
      }
    : null;

  const sheet = <LineReportSheet report={report} onClose={() => setTarget(null)} />;
  return { start, sheet };
}
