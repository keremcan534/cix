import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Switch } from '@/components/luxe-switch';
import { Text, TextInput } from '@/components/text';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { ROOM_ICON_ART } from '@/components/RoomArt';
import { roomStyles, useSheetBottom } from '@/components/room/parts';
import { ServerModLog } from '@/components/room/server-modlog';
import { Avatar, GradientButton } from '@/components/ui';
import { userById, type User } from '@/data/mock';
import { sheetClosed } from '@/lib/closed-sheet';
import { showAlert } from '@/lib/alert';
import { CONTACT_TITLE, contactRefusal } from '@/lib/contact-filter';
import { raw, shown } from '@/lib/i18n';
import { useKeyboardOpen } from '@/lib/keyboard-open';
import { denoiseLine, type DenoiseLine } from '@/lib/mic-denoise';
import { followerInviteLeft, formatWait } from '@/lib/room-invites';
import { pollAt } from '@/lib/room-social';
import { engineInfo } from '@/lib/room-session';
import { useSheetMax } from '@/lib/sheet-space';
import type { Settings } from '@/store';
import { colors, semantic, tonedSheet, inMyTone } from '@/theme';
import { aiDenoiseAvailable, aiDenoiseStatus } from '../../../modules/similar-denoise';

/** `endsAt` (this phone's clock): a server room's poll, whose card counts its own seconds (lib/room-social pollAt). */
export type Poll = { id: string; question: string; options: { text: string; votes: number }[]; myVote: number | null; endsIn: number; live: boolean; closed: boolean; endsAt?: number };
export type Goal = { id: string; title: string; kind: 'join' | 'like' | 'event'; target: number; progress: number; endsIn: number; paid: boolean };
export type RoomEvent = { id: string; title: string; desc: string; when: string; type: string; by: string; going: boolean; reminder: boolean; attendees: number; cancelled: boolean };
export type Question = { id: string; userId: string; text: string; picked: boolean };
export type ModLog = { id: string; time: string; actor: string; action: string; target: string; reason: string };

/** `foot`: the sheet's main action (a start or send button, a composer), under the list. Over a room the sheet stops
 *  at the Balkon line (lib/sheet-space): the list scrolls, the title and the foot stay in sight. */
export function Sheet({ visible, onClose, title, art, children, foot }: { visible: boolean; onClose: () => void; title: string; art?: number; children: React.ReactNode; foot?: React.ReactNode }) {
  const sheetBottom = useSheetBottom();
  const maxHeight = useSheetMax(0.8);
  const { top } = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {/* The modal does not shrink for the keyboard (edge to edge): the sheet rises above it as a whole, stops under the
          status bar and shrinks there (its body scrolls). */}
      <KeyboardAvoid style={{ flex: 1, paddingTop: top }}>
        <Pressable style={roomStyles.scrim} onPress={onClose} />
        <View style={[roomStyles.sheet, { flexShrink: 1, maxHeight, paddingBottom: keyboardOpen ? 16 : sheetBottom }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
            {art && <Image source={art} style={{ width: 30, height: 30, marginRight: 8 }} />}
            <Text style={[roomStyles.sheetTitle, { flex: 1, marginBottom: 0 }]}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Kapat">
              <Ionicons name="close" size={22} color={colors.textDim} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 10 }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {foot && <View style={{ gap: 10, paddingBottom: 10 }}>{foot}</View>}
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}

/** A closed sheet on Android (lib/closed-sheet): the same frame with nothing in it, so it keeps following the keyboard. */
export const closedFrame = (onClose: () => void) => (
  <Sheet visible={false} onClose={onClose} title="">
    {null}
  </Sheet>
);

function Chips<T extends string | number>({ items, value, onChange }: { items: { v: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
      {items.map((i) => (
        <Pressable key={String(i.v)} onPress={() => onChange(i.v)} style={[styles.chip, value === i.v && { borderColor: colors.primaryText }]}>
          <Text style={styles.chipText}>{i.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// --- Poll ------------------------------------------------------------------------
/** This phone's clock, woken just as the seconds left until `endsAt` change and no more after it; null: not counting. */
function useCountdownNow(endsAt: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (endsAt === null) return;
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      const at = Date.now();
      setNow(at);
      const ms = endsAt - at;
      // Just past the next whole second left.
      if (ms > 0) t = setTimeout(tick, (ms % 1000 || 1000) + 8);
    };
    t = setTimeout(tick, 0);
    return () => clearTimeout(t);
  }, [endsAt]);
  return now;
}

/** `onDismiss`: a closed poll's ✕, which takes the card off this phone (owners, 11 Dec 2026: it stayed on the screen). */
export function PollCard({ poll: held, onVote, canManage, onClose, onDismiss }: { poll: Poll; onVote: (i: number) => void; canManage: boolean; onClose: () => void; onDismiss?: () => void }) {
  // A server poll's seconds are counted here, not by the room, which would otherwise be drawn again every second.
  const now = useCountdownNow(held.endsAt !== undefined && !held.closed ? held.endsAt : null);
  const poll = pollAt(held, now);
  const total = poll.options.reduce((s, o) => s + o.votes, 0) || 1;
  const showResults = poll.closed || poll.live || poll.myVote !== null;
  return (
    <View style={styles.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={{ color: '#fff', fontWeight: '800', flex: 1 }}>📊 {poll.question}</Text>
        <Text style={styles.dim}>{poll.closed ? 'Kapandı' : `${poll.endsIn} sn`}</Text>
        {canManage && !poll.closed && (
          <Pressable onPress={onClose} hitSlop={8}>
            <Text style={{ color: colors.red, fontSize: 12, fontWeight: '700' }}>Kapat</Text>
          </Pressable>
        )}
        {poll.closed && onDismiss && (
          <Pressable onPress={onDismiss} hitSlop={12} accessibilityRole="button" accessibilityLabel="Anketi ekrandan kaldır">
            <Ionicons name="close" size={20} color="#fff" />
          </Pressable>
        )}
      </View>
      {poll.options.map((o, i) => (
        <Pressable key={o.text} disabled={poll.closed || poll.myVote !== null} onPress={() => onVote(i)} style={styles.option}>
          {showResults && <View style={[styles.optionFill, { width: `${(o.votes / total) * 100}%` }]} />}
          <Text style={{ color: '#fff', fontWeight: poll.myVote === i ? '800' : '500', flex: 1 }}>
            {poll.myVote === i ? '✓ ' : ''}
            {o.text}
          </Text>
          {showResults && <Text style={styles.dim}>%{Math.round((o.votes / total) * 100)}</Text>}
        </Pressable>
      ))}
      <Text style={styles.dim}>Kullanıcı başına 1 oy · {poll.live ? 'sonuçlar anlık' : 'sonuçlar oy verince/sonunda'} · nakit ödül yok</Text>
    </View>
  );
}

export function PollCreate({ visible, onClose, onCreate }: { visible: boolean; onClose: () => void; onCreate: (q: string, opts: string[], seconds: number, live: boolean) => Promise<boolean> | void }) {
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const [seconds, setSeconds] = useState(60);
  const [live, setLive] = useState(true);
  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (busy) return;
    const clean = opts.map((o) => o.trim()).filter(Boolean);
    if (q.trim().length < 4 || clean.length < 2) return showAlert('Soru ve en az 2 seçenek gerekli');
    // The whole room sees the poll: contact details are refused and the sheet keeps what was typed.
    const refusal = contactRefusal([q.trim(), ...clean], 'room.poll');
    if (refusal) return showAlert(CONTACT_TITLE, refusal);
    setBusy(true);
    const started = await onCreate(q.trim(), clean, seconds, live);
    setBusy(false);
    // Refused (the server's sentence is on the screen): what was typed stays for another try.
    if (started === false) return;
    setQ('');
    setOpts(['', '']);
  };
  if (sheetClosed(visible)) return closedFrame(onClose);
  return (
    <Sheet visible={visible} onClose={onClose} title="Anket oluştur" art={ROOM_ICON_ART.poll} foot={<GradientButton title={busy ? 'Başlatılıyor…' : 'Başlat'} icon="stats-chart" onPress={() => void create()} />}>
      <TextInput value={q} onChangeText={setQ} placeholder="Soru" placeholderTextColor={colors.textDim} style={styles.input} />
      {opts.map((o, i) => (
        <TextInput key={i} value={o} onChangeText={(t) => setOpts((l) => l.map((x, j) => (j === i ? t : x)))} placeholder={`Seçenek ${i + 1}`} placeholderTextColor={colors.textDim} style={styles.input} />
      ))}
      {opts.length < 4 && (
        <Pressable onPress={() => setOpts((l) => [...l, ''])}>
          <Text style={{ color: colors.primaryText, fontWeight: '700' }}>+ Seçenek ekle</Text>
        </Pressable>
      )}
      <Text style={styles.label}>Süre</Text>
      <Chips
        items={[
          { v: 30, label: '30 sn' },
          { v: 60, label: '1 dk' },
          { v: 300, label: '5 dk' },
        ]}
        value={seconds}
        onChange={setSeconds}
      />
      <View style={styles.row}>
        <Text style={{ color: '#fff', flex: 1 }}>Sonuçları anlık göster</Text>
        <Switch value={live} onValueChange={setLive} />
      </View>
    </Sheet>
  );
}

// --- Community goal ---------------------------------------------------------------
export function GoalCard({ goal }: { goal: Goal }) {
  const done = goal.progress >= goal.target;
  return (
    <View style={styles.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={{ color: '#fff', fontWeight: '800', flex: 1 }}>
          🎯 {goal.title} {goal.paid ? '· 💰 ücretli hedef' : ''}
        </Text>
        <Text style={styles.dim}>{done ? '✅ Tamamlandı' : `${Math.ceil(goal.endsIn / 60)} dk kaldı`}</Text>
      </View>
      <View style={styles.track}>
        <View style={{ height: 6, backgroundColor: done ? colors.green : colors.primary, width: `${Math.min(100, (goal.progress / goal.target) * 100)}%` }} />
      </View>
      <Text style={styles.dim}>
        {goal.progress}/{goal.target}
      </Text>
    </View>
  );
}

export function GoalCreate({ visible, onClose, onCreate }: { visible: boolean; onClose: () => void; onCreate: (g: Omit<Goal, 'id' | 'progress'>) => void }) {
  const [kind, setKind] = useState<Goal['kind']>('join');
  const [target, setTarget] = useState(10);
  const titles: Record<Goal['kind'], string> = { join: 'Yeni katılımcı', like: 'Geçerli beğeni', event: 'Etkinliğe katılım' };
  if (sheetClosed(visible)) return closedFrame(onClose);
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Topluluk hedefi"
      art={ROOM_ICON_ART.goal}
      foot={<GradientButton title="Hedefi başlat (10 dk)" icon="flag" onPress={() => onCreate({ title: `${target} ${titles[kind]}`, kind, target, endsIn: 600, paid: false })} />}
    >
      <Text style={styles.dim}>Hedefler ücretli hediye gerektirmez. Hediye temelli hedefler açıkça &quot;ücretli&quot; olarak işaretlenir.</Text>
      <Chips
        items={[
          { v: 'join', label: '👥 Yeni katılımcı' },
          { v: 'like', label: '❤️ Beğeni' },
          { v: 'event', label: '📅 Etkinlik katılımı' },
        ]}
        value={kind}
        onChange={setKind}
      />
      <Chips
        items={[
          { v: 5, label: '5' },
          { v: 10, label: '10' },
          { v: 25, label: '25' },
        ]}
        value={target}
        onChange={setTarget}
      />
    </Sheet>
  );
}

// --- Events calendar ------------------------------------------------------------------
export function EventsSheet({
  visible,
  onClose,
  events,
  canManage,
  onCreate,
  onToggleGoing,
  onToggleReminder,
  onCancel,
}: {
  visible: boolean;
  onClose: () => void;
  events: RoomEvent[];
  canManage: boolean;
  onCreate: (e: Pick<RoomEvent, 'title' | 'desc' | 'when' | 'type'>) => void;
  onToggleGoing: (id: string) => void;
  onToggleReminder: (id: string) => void;
  onCancel: (id: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [when, setWhen] = useState(raw('Bugün 21:00'));
  const [type, setType] = useState(raw('Sohbet'));
  const create = () => {
    if (title.trim().length < 3) return showAlert('Etkinlik adı gerekli');
    const refusal = contactRefusal([title.trim(), desc.trim()], 'room.event');
    if (refusal) return showAlert(CONTACT_TITLE, refusal);
    onCreate({ title: title.trim(), desc: desc.trim(), when, type });
    setTitle('');
    setDesc('');
  };
  if (sheetClosed(visible)) return closedFrame(onClose);
  return (
    <Sheet visible={visible} onClose={onClose} title="Oda etkinlikleri" art={ROOM_ICON_ART.activity} foot={canManage && <GradientButton title="Etkinlik oluştur" icon="calendar" onPress={create} />}>
      {events.length === 0 && <Text style={styles.dim}>Planlanmış etkinlik yok.</Text>}
      {events.map((e) => (
        <View key={e.id} style={[styles.card, { marginHorizontal: 0, marginTop: 0 }, e.cancelled && { opacity: 0.5 }]}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>
            {e.cancelled ? '❌ İPTAL · ' : ''}
            {e.title}
          </Text>
          <Text style={styles.dim}>
            {shown(e.when)} · {shown(e.type)} · {e.attendees + (e.going ? 1 : 0)} katılımcı · oluşturan {userById(e.by).name}
          </Text>
          {!!e.desc && <Text style={{ color: '#fff', fontSize: 13 }}>{e.desc}</Text>}
          {!e.cancelled && (
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Pressable onPress={() => onToggleGoing(e.id)} style={[styles.small, e.going && { backgroundColor: semantic.successFill }]}>
                <Text style={[styles.smallText, e.going && { color: '#fff' }]}>{e.going ? '✓ Katılıyorum' : 'Katıl'}</Text>
              </Pressable>
              <Pressable onPress={() => onToggleReminder(e.id)} style={[styles.small, e.reminder && { backgroundColor: colors.primary }]}>
                <Text style={styles.smallText}>{e.reminder ? '🔔 Hatırlatılacak' : '🔕 Hatırlat'}</Text>
              </Pressable>
              {canManage && (
                <Pressable onPress={() => onCancel(e.id)} style={[styles.small, { backgroundColor: colors.cardAlt }]}>
                  <Text style={[styles.smallText, { color: colors.red }]}>İptal et</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      ))}
      {canManage && (
        <>
          <Text style={styles.label}>Yeni etkinlik</Text>
          <TextInput value={title} onChangeText={setTitle} placeholder="Etkinlik adı" placeholderTextColor={colors.textDim} style={styles.input} />
          <TextInput value={desc} onChangeText={setDesc} placeholder="Açıklama" placeholderTextColor={colors.textDim} style={styles.input} />
          <Chips
            items={[
              { v: raw('Bugün 21:00'), label: 'Bugün 21:00' },
              { v: raw('Yarın 20:00'), label: 'Yarın 20:00' },
              { v: raw('Cmt 22:00'), label: 'Cmt 22:00' },
            ]}
            value={when}
            onChange={setWhen}
          />
          <Chips
            items={[
              { v: raw('Sohbet'), label: 'Sohbet' },
              { v: raw('Müzik'), label: 'Müzik' },
              { v: raw('Oyun'), label: 'Oyun' },
              { v: raw('Soru-cevap'), label: 'Soru-cevap' },
            ]}
            value={type}
            onChange={setType}
          />
        </>
      )}
    </Sheet>
  );
}

// --- Q&A ----------------------------------------------------------------------------
export function QuestionsSheet({ visible, onClose, questions, canManage, onAsk, onPick }: { visible: boolean; onClose: () => void; questions: Question[]; canManage: boolean; onAsk: (t: string) => true | void; onPick: (id: string) => void }) {
  const [text, setText] = useState('');
  const ask = () => {
    if (text.trim().length < 3) return;
    const refusal = contactRefusal(text.trim(), 'room.question');
    if (refusal) return showAlert(CONTACT_TITLE, refusal);
    // Refused or not sent: the question stays in the field.
    if (onAsk(text.trim())) setText('');
  };
  if (sheetClosed(visible)) return closedFrame(onClose);
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Sorular"
      art={ROOM_ICON_ART.questions}
      foot={
        <>
          <TextInput value={text} onChangeText={setText} placeholder="Sorunu yaz" placeholderTextColor={colors.textDim} style={styles.input} />
          <GradientButton small title="Soru gönder" onPress={ask} />
        </>
      }
    >
      {questions.length === 0 && <Text style={styles.dim}>Henüz soru yok.</Text>}
      {questions.map((q) => (
        <View key={q.id} style={[styles.row, q.picked && styles.picked]}>
          <Avatar uri={userById(q.userId).avatar} size={30} />
          <Text style={{ color: '#fff', flex: 1 }}>
            <Text style={{ fontWeight: '700' }}>{q.userId === 'me' ? 'Sen' : userById(q.userId).name}: </Text>
            {q.text}
          </Text>
          {canManage && !q.picked && (
            <Pressable onPress={() => onPick(q.id)} style={styles.small}>
              <Text style={styles.smallText}>Seç</Text>
            </Pressable>
          )}
          {q.picked && <Text style={{ color: colors.gold, fontWeight: '800' }}>🎤</Text>}
        </View>
      ))}
    </Sheet>
  );
}

// --- Personal sound settings ------------------------------------------------------------
type SetFn = <K extends keyof Settings>(k: K, v: Settings[K]) => void;

function Volume({ settings, set, k, label }: { settings: Settings; set: SetFn; k: 'voiceVolume'; label: string }) {
  return (
    // 44 tall: Android drops a touch outside the row's bounds, so the buttons' hitSlop only reaches this far.
    <View style={[styles.row, { minHeight: 44 }]}>
      <Text style={{ color: '#fff', flex: 1 }}>{label}</Text>
      {[0.3, 0.6, 1].map((v) => (
        <Pressable key={v} onPress={() => set(k, v)} hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }} style={[styles.vol, settings[k] === v && { backgroundColor: colors.primary }]} accessibilityLabel={`${label} yüzde ${Math.round(v * 100)}`}>
          <Text style={styles.smallText}>%{Math.round(v * 100)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

type ToggleKey = 'micDenoise' | 'micRaw' | 'effectsOff' | 'giftFx' | 'bigGiftsOnly' | 'entryFx' | 'micAnim' | 'seatReactions' | 'roomSwipe' | 'reduceMotion' | 'lowData';
const NOTE_COLOR: Record<DenoiseLine['tone'], string> = { ok: semantic.live, wait: colors.textDim, bad: colors.gold };
/** A switch with its name, what it does and, when there is one, how it stands on this phone right now. */
function SwitchRow({ label, hint, note, value, onChange, off = false }: { label: string; hint?: string; note?: DenoiseLine | null; value: boolean; onChange: (v: boolean) => void; off?: boolean }) {
  return (
    <View style={[styles.row, off && { opacity: 0.45 }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: '#fff' }}>{label}</Text>
        {hint ? <Text style={styles.dim}>{hint}</Text> : null}
        {note ? <Text style={[styles.dim, { color: inMyTone(NOTE_COLOR[note.tone]) }]}>{note.text}</Text> : null}
      </View>
      <Switch value={value} disabled={off} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  );
}
function SoundToggle({ settings, set, k, label, hint, note, off = false }: { settings: Settings; set: SetFn; k: ToggleKey; label: string; hint?: string; note?: DenoiseLine | null; off?: boolean }) {
  return <SwitchRow label={label} hint={hint} note={note} value={settings[k]} onChange={(v) => set(k, v)} off={off} />;
}
// The AI noise cleaning is in Android builds only; elsewhere the voice engine's own suppression is all there is, always on.
const AI_DENOISE = aiDenoiseAvailable();

/** Efektler ve ses: what I hear in the room, how my mic sounds, and which room effects play (this phone only;
 *  gift payments and records never change). */
export function EffectsSheet({
  visible,
  onClose,
  settings,
  set,
  soundOff,
  setSoundOff,
  isOwner,
  roomFx,
  setRoomFx,
  entryFx,
  setEntryFx,
}: {
  visible: boolean;
  onClose: () => void;
  settings: Settings;
  set: SetFn;
  /** "Oda sesi" for this visit (lib/room-session), the same switch as the speaker button in the room's bar. */
  soundOff: boolean;
  setSoundOff: (off: boolean) => void;
  /** My own room (prototype): its gift effects can be switched off for everyone. */
  isOwner: boolean;
  roomFx: { giftEffects: boolean };
  setRoomFx: (p: Partial<{ giftEffects: boolean }>) => void;
  /** Giriş efektleri in the room (the owner's choice): all, the banner only, none. */
  entryFx?: 'all' | 'light' | 'off';
  setEntryFx?: (v: 'all' | 'light' | 'off') => void;
}) {
  const all = settings.effectsOff;
  // Read every second while the sheet is open: whether the AI cleaning runs right now (real voice only). The count of
  // cleaned frames only grows, so "working" is it growing since the last read (güncelleme 6: a one-off read kept
  // saying "working" from a mic that was on minutes ago).
  const denoiseNote = useDenoiseNote(visible && AI_DENOISE && engineInfo().capabilities.realAudio, settings.micDenoise);
  if (sheetClosed(visible)) return closedFrame(onClose);
  return (
    <Sheet visible={visible} onClose={onClose} title="Efektler ve ses" art={ROOM_ICON_ART.sound}>
      <Text style={styles.dim}>Yalnızca bu telefonda geçerlidir. Odadakilerin duyduğu, hediyeler ve kayıtlar aynı kalır.</Text>
      <Text style={styles.label}>Ses</Text>
      <SwitchRow
        label="Oda sesini kapat"
        hint="Konuşanları ve odanın müziğini duymazsın; mikrofonun açıksa seni duymaya devam ederler. Odadan çıkmadığın sürece kapalı kalır, uygulama arka plandayken de. Odaya yeniden girince ses açık gelir."
        value={soundOff}
        onChange={setSoundOff}
      />
      <Volume settings={settings} set={set} k="voiceVolume" label="Konuşma sesi" />
      {AI_DENOISE && (
        <SoundToggle
          settings={settings}
          set={set}
          k="micDenoise"
          label="Gürültü Engelleme"
          hint="Arka plan gürültüsünü (fan, trafik, klavye) yapay zekâyla temizler. Kapatsan da temel temizleme açık kalır (Ham mikrofon hariç)."
          note={settings.micRaw ? null : denoiseNote}
          off={settings.micRaw}
        />
      )}
      <SoundToggle
        settings={settings}
        set={set}
        k="micRaw"
        label="Ham mikrofon (şarkı modu)"
        hint="Gürültü engelleme, yankı giderme ve otomatik ses ayarı tamamen kapanır; sesin olduğu gibi gider. Kulaklık tak: yoksa odadakiler kendi seslerini yankı olarak duyar."
      />
      <Text style={styles.label}>Efektler</Text>
      <SoundToggle settings={settings} set={set} k="effectsOff" label="Tüm efektleri kapat" hint="Aşağıdakilerin hepsini birden kapatır." />
      <Text style={styles.label}>Hediyeler</Text>
      <SoundToggle settings={settings} set={set} k="giftFx" off={all} label="Hediye efektleri" hint="Tam ekran gösteri ve koltuğa uçan hediye." />
      <SoundToggle settings={settings} set={set} k="bigGiftsOnly" off={all || !settings.giftFx} label="Sadece büyük hediyeler" hint="100 jeton altındaki hediyeler sohbette yazıyla görünür." />
      <Text style={styles.label}>Oda</Text>
      <SoundToggle settings={settings} set={set} k="entryFx" off={all} label="Giriş efektleri" hint="Odaya girenlerin karşılama gösterisi." />
      <SoundToggle settings={settings} set={set} k="micAnim" off={all} label="Mikrofon efekti" hint="Konuşurken koltuğundaki efekt." />
      <SoundToggle settings={settings} set={set} k="seatReactions" label="Koltuk tepkileri" hint="Koltukların üstünde beliren emojiler." />
      <SoundToggle settings={settings} set={set} k="roomSwipe" label="Kaydırarak oda değiştirme" hint="Koltukları yukarı ya da aşağı kaydırınca oda değişir." />
      <Text style={styles.label}>Performans</Text>
      <SoundToggle settings={settings} set={set} k="reduceMotion" label="Animasyonları azalt" hint="Hareketli efektler durağan gösterilir." />
      <SoundToggle settings={settings} set={set} k="lowData" label="Hafif efektler" hint="Daha az veri ve pil harcayan sade sürüm." />
      {isOwner && (
        <>
          <Text style={styles.label}>Oda geneli (sahip)</Text>
          <View style={styles.row}>
            <Text style={{ color: '#fff', flex: 1 }}>Odada hediye efektleri</Text>
            <Switch value={roomFx.giftEffects} onValueChange={(v) => setRoomFx({ giftEffects: v })} />
          </View>
          {entryFx && setEntryFx && (
            <>
              <Text style={{ color: '#fff', marginTop: 10 }}>Odada giriş efektleri</Text>
              <Text style={styles.hint}>Odaya girenlerin karşılama gösterisi: hepsi, yalnız hafif bant (tam ekran video yok) ya da hiç.</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }} accessibilityRole="radiogroup">
                {(
                  [
                    ['all', 'Hepsi'],
                    ['light', 'Hafif'],
                    ['off', 'Kapalı'],
                  ] as const
                ).map(([k, label]) => (
                  <Pressable key={k} onPress={() => setEntryFx(k)} style={[styles.entryChoice, entryFx === k && styles.entryChoiceOn]} accessibilityRole="radio" accessibilityState={{ selected: entryFx === k }} accessibilityLabel={`Giriş efektleri: ${label}`}>
                    <Text style={[styles.entryChoiceText, entryFx === k && { color: '#1F0B12' }]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

// --- Moderation -------------------------------------------------------------------------
export function ModerationSheet({
  visible,
  onClose,
  log,
  slowMode,
  setSlowMode,
  words,
  setWords,
  bans,
  sample,
  serverLogRoom,
}: {
  visible: boolean;
  onClose: () => void;
  log: ModLog[];
  /** A server room: the history is the server's log of every staff member (components/room/server-modlog). */
  serverLogRoom?: string;
  slowMode: boolean;
  setSlowMode: (v: boolean) => void;
  words: string[];
  setWords: (w: string[]) => void;
  bans: { userId: string; until: string }[];
  /** The demo build: shows its sample report line. A live build has no room reports to show (they go to Yönetim). */
  sample: boolean;
}) {
  const [word, setWord] = useState('');
  if (sheetClosed(visible)) return closedFrame(onClose);
  return (
    <Sheet visible={visible} onClose={onClose} title="Moderasyon" art={ROOM_ICON_ART.moderation}>
      <View style={styles.row}>
        <Image source={ROOM_ICON_ART.slowMode} style={{ width: 26, height: 26, marginRight: 8 }} />
        <Text style={{ color: '#fff', flex: 1 }}>Yavaş mod (10 sn&apos;de 1 mesaj)</Text>
        <Switch value={slowMode} onValueChange={setSlowMode} />
      </View>
      <Text style={styles.label}>Kelime filtresi</Text>
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
        {words.map((w) => (
          <Pressable key={w} onPress={() => setWords(words.filter((x) => x !== w))} style={styles.chip}>
            <Text style={styles.chipText}>{w} ✕</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.row}>
        <TextInput value={word} onChangeText={setWord} placeholder="Yasaklı kelime ekle" placeholderTextColor={colors.textDim} style={[styles.input, { flex: 1 }]} />
        <Pressable
          style={styles.small}
          onPress={() => {
            if (!word.trim()) return;
            setWords([...words, word.trim().toLowerCase()]);
            setWord('');
          }}
        >
          <Text style={styles.smallText}>Ekle</Text>
        </Pressable>
      </View>
      <Text style={styles.label}>Giriş yasakları</Text>
      {bans.length === 0 ? (
        <Text style={styles.dim}>Aktif yasak yok.</Text>
      ) : (
        bans.map((b) => (
          <Text key={b.userId} style={{ color: '#fff' }}>
            ⛔ {userById(b.userId).name} · {b.until} süreyle
          </Text>
        ))
      )}
      {sample && (
        <>
          <Text style={styles.label}>Raporlar</Text>
          <Text style={styles.dim}>• 2 açık rapor: spam (Onur), hakaret (anonim) — platform moderasyonuna iletildi</Text>
        </>
      )}
      <Text style={styles.label}>Moderasyon geçmişi (denetim kaydı)</Text>
      {serverLogRoom ? (
        <ServerModLog key={serverLogRoom} roomId={serverLogRoom} />
      ) : (
        <>
          {log.length === 0 && <Text style={styles.dim}>Kayıt yok.</Text>}
          {log.map((l) => (
            <Text key={l.id} style={styles.dim}>
              {l.time} · {l.actor} → {l.action} · {l.target} {l.reason ? `(${l.reason})` : ''}
            </Text>
          ))}
        </>
      )}
    </Sheet>
  );
}

// --- Invite friends ---------------------------------------------------------------------
/** One of the share sheet's tiles (Odaya davet et, Aileye paylaş, Ajansta paylaş): an icon on its gradient, a name, a line. */
function ShareTile({ icon, colors: tint, title, sub, done, disabled, onPress, label }: { icon: keyof typeof Ionicons.glyphMap; colors: [string, string]; title: string; sub: string; done: boolean; disabled: boolean; onPress: () => void; label: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled || done} style={[styles.tile, (disabled || done) && { opacity: 0.6 }]} accessibilityRole="button" accessibilityState={{ disabled: disabled || done }} accessibilityLabel={label}>
      <LinearGradient colors={tint} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.tileIcon}>
        <Ionicons name={done ? 'checkmark' : icon} size={22} color="#fff" />
      </LinearGradient>
      <Text style={styles.tileTitle} numberOfLines={2}>
        {title}
      </Text>
      <Text style={styles.tileSub} numberOfLines={2}>
        {sub}
      </Text>
    </Pressable>
  );
}

/** A place the room can be shared to in one tap: my family's chat or my agency's chat group. */
export type ShareTarget = { name: string; sent: boolean; busy: boolean; onSend: () => void };

/**
 * "Paylaş": send the room to in-app friends as a chat invite card, or to other apps (system share sheet). At the top,
 * side by side: "Odaya davet et" (owner and admins: every follower of the room's account, once a day), "Aileye
 * paylaş" (my family's chat) and "Ajansta paylaş" (my agency's chat group), each when I have it.
 */
export function ShareRoomSheet({
  visible,
  onClose,
  friends,
  recentCount = 0,
  sent,
  onSend,
  onExternal,
  followers,
  family = null,
  agency = null,
  showOnline = true,
}: {
  visible: boolean;
  onClose: () => void;
  friends: User[];
  /** The first this many of `friends` are the people I last wrote with: shown on top as "Son mesajlaştıkların". */
  recentCount?: number;
  /** False when nobody's online state is known (a server room's friends): no "çevrimiçi / çevrimdışı". */
  showOnline?: boolean;
  /** Friends this room was already sent to during this visit. */
  sent: Set<string>;
  onSend: (id: string) => void;
  onExternal: () => void;
  /** Managers only: follower count of the room's account and when they were last invited (ms). */
  followers: { count: number; lastAt: number | undefined; onSend: () => void } | null;
  /** My family's chat (null: no family, or not known yet). */
  family?: ShareTarget | null;
  /** My agency's chat group (null: none). */
  agency?: ShareTarget | null;
}) {
  const [query, setQuery] = useState('');
  // Ticks while open so the follower invite's remaining time stays current.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!visible) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [visible, followers?.lastAt]);
  const q = query.trim().toLocaleLowerCase('tr-TR');
  const match = (u: User) => !q || u.name.toLocaleLowerCase('tr-TR').includes(q);
  const recent = friends.slice(0, recentCount).filter(match);
  const others = friends.slice(recentCount).filter(match);
  const friendRow = (u: User) => (
    <View key={u.id} style={styles.row}>
      <Avatar uri={u.avatar} size={36} online={showOnline && u.online} />
      <Text style={{ color: '#fff', flex: 1 }} numberOfLines={1}>
        {u.name} {showOnline && <Text style={styles.dim}>{u.online ? '· çevrimiçi' : '· çevrimdışı'}</Text>}
      </Text>
      {sent.has(u.id) ? (
        <Text style={{ color: colors.green, fontWeight: '700', fontSize: 12 }}>✓ Gönderildi</Text>
      ) : (
        <Pressable onPress={() => onSend(u.id)} style={styles.small} accessibilityRole="button" accessibilityLabel={`${u.name} kişisine oda davetini gönder`}>
          <Text style={styles.smallText}>Gönder</Text>
        </Pressable>
      )}
    </View>
  );
  const left = followers ? followerInviteLeft(followers.lastAt, now) : 0;
  if (sheetClosed(visible)) return closedFrame(onClose);
  return (
    <Sheet visible={visible} onClose={onClose} title="📨 Odayı paylaş">
      {(followers || family || agency) && (
        <View style={styles.tiles}>
          {followers && (
            <ShareTile
              icon="megaphone"
              colors={['#F59E0B', '#EA580C']}
              title="Odaya davet et"
              sub={left > 0 ? `Tekrar ${formatWait(left)} sonra` : `${followers.count.toLocaleString('tr-TR')} kişi`}
              done={false}
              disabled={left > 0}
              onPress={followers.onSend}
              label={left > 0 ? `Odaya davet et. Tekrar ${formatWait(left)} sonra gönderilebilir` : `Odaya davet et: hesabı ya da odayı takip eden ${followers.count} kişiye gönder`}
            />
          )}
          {family && (
            <ShareTile
              icon="home"
              colors={['#EC4899', '#BE185D']}
              title="Aileye paylaş"
              sub={family.sent ? 'Gönderildi' : family.name}
              done={family.sent}
              disabled={family.busy}
              onPress={family.onSend}
              label={family.sent ? 'Aileye paylaşıldı' : `Odayı ${family.name} ailesinin sohbetine gönder`}
            />
          )}
          {agency && (
            <ShareTile
              icon="briefcase"
              colors={['#8B5CF6', '#4F46E5']}
              title="Ajansta paylaş"
              sub={agency.sent ? 'Gönderildi' : agency.name}
              done={agency.sent}
              disabled={agency.busy}
              onPress={agency.onSend}
              label={agency.sent ? 'Ajans sohbetinde paylaşıldı' : `Odayı ${agency.name} ajans sohbetine gönder`}
            />
          )}
        </View>
      )}
      {friends.length > 4 && <TextInput value={query} onChangeText={setQuery} placeholder="Kişi ara" placeholderTextColor={colors.textDim} style={styles.input} />}
      {friends.length === 0 && <Text style={styles.dim}>Henüz arkadaşın yok. Keşfet&apos;ten takip etmeye veya mesajlaşmaya başla.</Text>}
      {recent.length > 0 && <Text style={styles.label}>Son mesajlaştıkların</Text>}
      {recent.map(friendRow)}
      {others.length > 0 && <Text style={styles.label}>{recentCount > 0 ? 'Diğer arkadaşların' : 'Arkadaşlarına gönder'}</Text>}
      {others.map(friendRow)}
      <Pressable onPress={onExternal} style={[styles.row, { paddingVertical: 8 }]} accessibilityRole="button" accessibilityLabel="Diğer uygulamalarla paylaş">
        <Ionicons name="share-social-outline" size={20} color={colors.textDim} />
        <Text style={{ color: colors.textDim, flex: 1 }}>Diğer uygulamalarla paylaş</Text>
      </Pressable>
    </Sheet>
  );
}

// --- Bulk gift results ----------------------------------------------------------------------
export function GiftResults({ visible, onClose, results, reason }: { visible: boolean; onClose: () => void; results: { userId: string; ok: boolean }[]; reason?: string | null }) {
  const ok = results.filter((r) => r.ok).length;
  const why = reason && reason !== 'Yetersiz bakiye.' ? reason : 'Bakiye yetmedi.';
  if (sheetClosed(visible)) return closedFrame(onClose);
  return (
    <Sheet visible={visible} onClose={onClose} title={`🎁 Gönderim sonucu (${ok}/${results.length})`}>
      {ok < results.length && <Text style={{ color: colors.gold }}>Bazı hediyeler gönderilmedi: {why} Sadece teslim edilenler ücretlendirildi.</Text>}
      {results.map((r) => (
        <View key={r.userId} style={styles.row}>
          <Avatar uri={userById(r.userId).avatar} size={30} />
          <Text style={{ color: '#fff', flex: 1 }}>{userById(r.userId).name}</Text>
          <Text style={{ color: r.ok ? colors.green : colors.red, fontWeight: '800' }}>{r.ok ? '✓ Teslim edildi' : '✗ Gönderilmedi'}</Text>
        </View>
      ))}
    </Sheet>
  );
}

const styles = tonedSheet({
  card: { backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 14, padding: 10, gap: 6, marginHorizontal: 12, marginTop: 6 },
  option: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, overflow: 'hidden' },
  optionFill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: 'rgba(255,95,162,0.45)' },
  dim: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
  label: { color: colors.textDim, fontWeight: '700', fontSize: 13, marginTop: 4 },
  input: { backgroundColor: colors.cardAlt, borderRadius: 14, color: '#fff', fontSize: 15, paddingHorizontal: 14, paddingVertical: 11 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.cardAlt, borderWidth: 1.5, borderColor: 'transparent' },
  chipText: { color: '#fff', fontWeight: '600', fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 3 },
  hint: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
  entryChoice: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 999, backgroundColor: colors.cardAlt, borderWidth: 1.5, borderColor: 'transparent' },
  entryChoiceOn: { backgroundColor: '#F5D7A1', borderColor: '#F5D7A1' },
  entryChoiceText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.15)', overflow: 'hidden' },
  followers: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, padding: 12 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 16, paddingVertical: 12, paddingHorizontal: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  tileIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  tileTitle: { color: '#fff', fontWeight: '800', fontSize: 12.5, textAlign: 'center' },
  tileSub: { color: colors.textDim, fontSize: 11, textAlign: 'center' },
  small: { backgroundColor: colors.primary, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  smallText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  vol: { backgroundColor: colors.cardAlt, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 5 },
  picked: { backgroundColor: 'rgba(251,191,36,0.15)', borderRadius: 10, paddingHorizontal: 6 },
});

/** The line under "Gürültü Engelleme", read again every second while `active` (lib/mic-denoise denoiseLine). */
function useDenoiseNote(active: boolean, on: boolean) {
  const [line, setLine] = useState<ReturnType<typeof denoiseLine>>(null);
  useEffect(() => {
    if (!active) return;
    let before: number | undefined;
    const read = () => {
      const status = aiDenoiseStatus();
      setLine(denoiseLine(on, status, before));
      before = status?.frames;
    };
    const first = setTimeout(read, 0);
    const t = setInterval(read, 1_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [active, on]);
  return active ? line : null;
}
