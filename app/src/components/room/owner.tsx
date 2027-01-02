// Room info card ("oda kartı"), full-screen "Oda Ayarları", the boss seat and its sheet.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { type Href } from 'expo-router';
import { router } from '@/lib/router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type HostInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Switch } from '@/components/luxe-switch';
import { SwipeRow } from '@/components/swipe-row';
import { Text, TextInput } from '@/components/text';
import { Art, type ArtName } from '@/components/Art';
import { GiftArt } from '@/components/GiftArt';
import { ArtText, ROOM_ICON_ART, ROOM_THEME_ART, ROOM_TYPE_ART, roomLevelArt } from '@/components/RoomArt';
import type { ModLog } from '@/components/room/community';
import { ServerModLog } from '@/components/room/server-modlog';
import type { RoomLook } from '@/components/room/decor';
import { RoomMembersSection } from '@/components/room/members';
import { PkPoints, SeatReactionOf, type SeatReactions } from '@/components/room/parts';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { VoiceWave } from '@/components/room/voice-wave';
import { Avatar, FramedAvatar } from '@/components/ui';
import { voiceLevel } from '@/lib/live/voice-level';
import {
  LOCK_MIN_LEVEL,
  MIC_COUNT_OPTIONS,
  ROOM_THEMES,
  ROOM_TYPES,
  roomIdText,
  roomThemeInfo,
  type RoomTheme,
  type RoomType,
} from '@/data/catalog';
import { serverRoomCode, userById } from '@/data/mock';
import { RULES, pct } from '@/data/rules';
import { useCell, type ReadCell } from '@/lib/cell';
import { sheetClosed } from '@/lib/closed-sheet';
import { showAlert } from '@/lib/alert';
import { rightLevel } from '@/data/room-level-values';
import { LEVEL_CLOSED, liveBossMinLevel, liveMemberLimit, liveMicMinLevel, liveStaffCapText, liveStaffLimit } from '@/lib/live/catalog-live';
import { roomLevelProgress } from '@/lib/room-level-perks';
import { roomTableOf } from '@/lib/levels-live-core';
import { useLevels } from '@/lib/live/levels-live';
import { CONTACT_TITLE, contactRefusal, refusalTitle } from '@/lib/contact-filter';
import * as api from '@/lib/api';
import type { ServerOwnerStats } from '@/lib/api';
import { message as errorText } from '@/lib/live';
import { useTalking, type Talkers } from '@/lib/live/talkers';
import { WELCOME_VAR, parseWelcomeEditor, previewWelcome, welcomeHelp, welcomeLock, type RoomWelcomeEditor } from '@/lib/room-welcome';
import type { JoinMode, Membership } from '@/lib/room-follow';
import { defaultMicQueue } from '@/lib/room-invites';
import { BOSS_SEAT_DEFAULTS, bossHeadline, bossRules, type BossCfg, type BossMode } from '@/lib/patron-seat';
import type { Result } from '@/lib/room-presence';
import { useSheetMax } from '@/lib/sheet-space';
import { PK_LINE } from '@/lib/seat-fit';
import { compact } from '@/lib/compact';
import { MotionCover } from '@/lib/motion-scope';
import type { MyRoom } from '@/store';
import { SCRIM, colors, edge, tonedSheet } from '@/theme';
import { Photo } from '@/components/photo';
import { ModalSafeArea } from '@/components/modal-safe-area';
import { shown } from '@/lib/i18n';

export type GiftLogRow = { id: string; from: string; to: string; emoji: string; name: string; count: number; coins: number; time: string; giftId?: string };
/**
 * The room's gifts this visit (components/room/live-room): the coins each person sent, and the gifts newest first.
 * Cells, read by the sheets that show them and only while those are open: a gift lands without drawing the room.
 */
export type RoomGifts = { sent: ReadCell<Readonly<Record<string, number>>>; log: ReadCell<readonly GiftLogRow[]> };
const NO_LOG: readonly GiftLogRow[] = [];
const allLog = (v: readonly GiftLogRow[]) => v;
const noLog = () => NO_LOG;
const coinsOf = (sent: Readonly<Record<string, number>>, skip?: string) => Object.entries(sent).reduce((sum, [uid, v]) => (uid === skip ? sum : sum + v), 0);
const allCoins = (sent: Readonly<Record<string, number>>) => coinsOf(sent);
const coinsButMine = (sent: Readonly<Record<string, number>>) => coinsOf(sent, 'me');
const noCoins = () => 0;
type Opt<T> = { value: T; label: string; sub?: string; disabled?: boolean; art?: number };

const fmtMinutes = (m: number) => (m < 60 ? `${m} dk` : `${Math.floor(m / 60)} sa ${m % 60} dk`);

// --- Generic sheets -------------------------------------------------------------
// The modal is edge to edge on Android: the sheet rises above the keyboard as a whole and keeps its last row
// clear of the navigation bar. Over a room a sheet stops at the Balkon line (lib/sheet-space): its body scrolls.
const useSheetBottom = () => Math.max(30, useSafeAreaInsets().bottom + 8);

function BottomSheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const paddingBottom = useSheetBottom();
  const maxHeight = useSheetMax(0.8);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoid style={{ flex: 1 }}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, { maxHeight, paddingBottom }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
            <Text style={[styles.sheetTitle, { flex: 1 }]}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Kapat">
              <Ionicons name="close" size={22} color={colors.textDim} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ gap: 8, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}

export function ChoiceSheet<T extends string | number>({
  visible,
  title,
  desc,
  options,
  value,
  onPick,
  onClose,
}: {
  visible: boolean;
  title?: string;
  desc?: string;
  options: Opt<T>[];
  value: T;
  onPick: (v: T) => void;
  onClose: () => void;
}) {
  const paddingBottom = useSheetBottom();
  const maxHeight = useSheetMax(0.8);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoid style={{ flex: 1 }}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, { maxHeight, paddingHorizontal: 0, paddingBottom }]}>
          {title && <Text style={[styles.sheetTitle, { textAlign: 'center', paddingHorizontal: 16 }]}>{title}</Text>}
          {desc && <Text style={[styles.dim, { textAlign: 'center', paddingHorizontal: 20, marginBottom: 8 }]}>{desc}</Text>}
          <ScrollView>
            {options.map((o) => {
              const on = o.value === value;
              return (
                <Pressable
                  key={String(o.value)}
                  accessibilityLabel={o.label}
                  onPress={() => {
                    if (o.disabled) return showAlert('Kilitli', o.sub ?? 'Bu seçenek henüz açılmadı.');
                    onPick(o.value);
                    onClose();
                  }}
                  style={[styles.choice, on && { backgroundColor: 'rgba(52,211,153,0.12)' }, o.disabled && { opacity: 0.45 }]}>
                  {o.art && <Image source={o.art} style={styles.choiceArt} />}
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15, textAlign: o.sub || o.art ? 'left' : 'center' }}>{o.label}</Text>
                    {o.sub && <Text style={styles.dim}>{o.sub}</Text>}
                  </View>
                  {on && <Ionicons name="checkmark" size={24} color={colors.green} />}
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable onPress={onClose} style={styles.cancel}>
            <Text style={{ color: '#fff', fontSize: 16 }}>İptal et</Text>
          </Pressable>
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}

function Row({
  label,
  labelArt,
  hint,
  value,
  valueArt,
  onPress,
  toggle,
  locked,
}: {
  label: string;
  /** 3D picture drawn before the label. */
  labelArt?: ArtName;
  hint?: string;
  value?: string;
  valueArt?: number;
  onPress?: () => void;
  toggle?: { value: boolean; onChange: (v: boolean) => void };
  locked?: string;
}) {
  const press = () => (locked ? showAlert('Kilitli', locked) : onPress?.());
  return (
    <Pressable style={styles.row} onPress={toggle ? undefined : press} accessibilityLabel={label}>
      <View style={{ flex: 1, gap: 2 }}>
        {labelArt ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Art name={labelArt} size={22} />
            <Text style={[styles.rowLabel, { flexShrink: 1 }]}>{label}</Text>
          </View>
        ) : (
          <Text style={styles.rowLabel}>{label}</Text>
        )}
        {hint && <Text style={styles.hint}>{hint}</Text>}
      </View>
      {toggle ? (
        <Switch
          value={toggle.value}
          onValueChange={(v) => (locked ? showAlert('Kilitli', locked) : toggle.onChange(v))}
          accessibilityLabel={`${label} anahtarı`}
        />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '48%' }}>
          {valueArt && <Image source={valueArt} style={{ width: 24, height: 24 }} />}
          {value !== undefined && <Text style={styles.rowValue}>{value}</Text>}
          <Ionicons name="chevron-forward" size={20} color="#fff" />
        </View>
      )}
    </Pressable>
  );
}

const Section = ({ title }: { title: string }) => <Text style={styles.section}>{title}</Text>;

/**
 * Oda seviyesi as a row (owners, 29 Nov 2026: the level tile became a row that opens its own screen, app/oda-seviye,
 * with the levels to swipe through): the badge, the level, how far to the next one (by Seviye ayarları › Oda's XP, as
 * the server levels the room and as the stats card below counts).
 */
export function RoomLevelRow({ level, xp, onPress }: { level: number; xp: number | null; onPress: () => void }) {
  const table = roomTableOf(useLevels());
  const p = roomLevelProgress(xp ?? table[level - 1] ?? 0, level, table);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Oda seviyesi Lv.${level}, seviyeleri gör`}>
      <LinearGradient colors={['#3B1747', '#231031']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.levelRowCard}>
        <Image source={roomLevelArt(level)} style={{ width: 40, height: 40 }} accessibilityIgnoresInvertColors />
        <View style={{ flex: 1, gap: 5 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={styles.levelRowTitle}>Oda seviyesi</Text>
            <View style={styles.levelRowPill}>
              <Text style={styles.levelRowPillText}>Lv.{level}</Text>
            </View>
          </View>
          {xp !== null && (
            <View style={styles.levelRowTrack}>
              <LinearGradient colors={['#B4237A', '#E53C9A', '#F5C878']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 5, borderRadius: 3, width: `${Math.round(p.pct * 100)}%` }} />
            </View>
          )}
          <Text style={styles.levelRowSub} numberOfLines={1}>
            {p.next === null ? 'En yüksek seviye' : xp !== null ? `Lv.${p.next} için ${p.need.toLocaleString('tr-TR')} XP daha` : 'Seviyeleri ve açılanları gör'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color="#F5C878" />
      </LinearGradient>
    </Pressable>
  );
}
/** Opens the Oda Seviyesi screen for a room (its level, its XP when known, its name and cover for the top card). */
export function openRoomLevels(o: { level: number; xp: number | null; title?: string; cover?: string; id?: string }) {
  router.push({ pathname: '/oda-seviye', params: { level: String(o.level), ...(o.xp !== null && { xp: String(o.xp) }), ...(o.title && { title: o.title }), ...(o.cover && { cover: o.cover }), ...(o.id && { id: o.id }) } });
}

// --- Room info card -------------------------------------------------------------------
export function RoomInfoSheet({
  visible,
  onClose,
  roomId,
  title,
  cover,
  theme,
  roomType,
  level,
  xp,
  owner,
  clan,
  members,
  memberTotal,
  memberJoined,
  applications,
  canManageMembers,
  autoRemoveDays,
  membership,
  joinMode = 'open',
  memberStaff = [],
  memberRank = () => 0,
  inRoom = [],
  membersKey,
  onJoin,
  onLeave,
  onApprove,
  onReject,
  onRemoveMember,
  stats,
  gifts,
  ownRoom = false,
  announcement,
  canEditText = false,
  look,
  onSave,
  onSettings,
  onShare,
  onInvite,
  live = false,
  ownerStats,
  actions = [],
  welcomeRoom = null,
}: {
  visible: boolean;
  onClose: () => void;
  roomId: string;
  title: string;
  cover: string;
  theme: RoomTheme;
  /** The room's type ("Serbest sohbet", "Soru-cevap" …), on the info line under the name (no longer in the header). */
  roomType?: RoomType;
  level: number;
  xp: number | null;
  owner: boolean;
  clan: { label: string; href: Href; art?: number } | null;
  members: string[];
  memberTotal: number;
  /** The members the cap counts (the owner and staff left out). */
  memberJoined: number;
  applications: string[];
  canManageMembers: boolean;
  autoRemoveDays: number;
  membership: Membership;
  /** How the room takes members: at once, by application, or not at all. */
  joinMode?: JoinMode;
  /** The room's staff, the owner first, and everyone's rank (3 owner … 0 anyone else): they lead the member list. */
  memberStaff?: string[];
  memberRank?: (id: string) => number;
  /** Who is in the room now (the demo's "Odada"; a server room asks the server). */
  inRoom?: string[];
  /** Changes whenever a server room's members were read again. */
  membersKey?: unknown;
  onJoin: () => void;
  /** Leaves the room's members, or takes the application back. */
  onLeave: () => void;
  onApprove: (id: string) => void;
  onReject: (id: string) => void;
  onRemoveMember: (id: string) => void;
  stats: { peak: number; minutes: number };
  gifts: RoomGifts;
  /** My own (demo) room: my own gifts in it aren't counted in its gift coins. */
  ownRoom?: boolean;
  announcement: string;
  /** Oda Süslemesi and Oda Kapağı (components/room/decor): two lines here for those who may change them. */
  look?: RoomLook;
  /** Name and bulletin can be edited without the other owner tools (my live-mode server room). */
  canEditText?: boolean;
  /** Resolves false when the server refused it (its sentence is on the screen): the sheet keeps the text. */
  onSave: (p: Partial<Pick<MyRoom, 'title' | 'announcement'>>) => Promise<boolean> | void;
  onSettings: () => void;
  onShare: () => void;
  onInvite: () => void;
  /** A server room: its numbers come from the server, never the demo's. */
  live?: boolean;
  /** A server room's owner: Oda Sahibi Merkezi's numbers from the server (null while they load). */
  ownerStats?: ServerOwnerStats | null;
  /** Shortcuts to the room's sheets; each one opens from here and comes back here. */
  actions?: { key: string; label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void }[];
  /** A server room whose owner or Süper Yönetici I am: its Rütbe karşılama mesajı is mine to edit (null: not). */
  welcomeRoom?: string | null;
}) {
  const [sub, setSub] = useState<null | 'level' | 'traffic' | 'gifts' | 'decor' | 'cover' | 'title' | 'bulletin' | 'welcome'>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const th = roomThemeInfo(theme);
  const type = ROOM_TYPES.find((t) => t.id === roomType);
  const textEditor = owner || canEditText;
  const lookEditor = !!look?.available && look.canEdit;
  const paddingBottom = useSheetBottom();
  const maxHeight = useSheetMax(0.82);
  // This visit's gift coins (the demo's owner numbers) and the gift log, read only while the card is open (the gift log
  // keeps its rows while its sheet slides away).
  const giftCoins = useCell(gifts.sent, visible && owner && !live ? (ownRoom ? coinsButMine : allCoins) : noCoins);
  const giftLog = useCell(gifts.log, visible ? allLog : noLog);
  const editText = (which: 'title' | 'bulletin') => {
    setDraft(which === 'title' ? title : announcement);
    setSub(which);
  };

  if (sheetClosed(visible)) return null;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { maxHeight, paddingTop: 18, paddingBottom }]}>
        <ScrollView contentContainerStyle={{ gap: 16, paddingBottom: 8 }}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Pressable onPress={() => lookEditor && setSub('cover')} accessibilityLabel="Oda kapağı">
              <Photo uri={cover} kind="cover" seed={roomId} style={styles.cover} />
              {lookEditor && <Text style={styles.coverLabel}>Kapak Seç</Text>}
            </Pressable>
            <View style={{ flex: 1, gap: 6 }}>
              <Pressable style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} onPress={() => textEditor && editText('title')} accessibilityLabel="Oda adını düzenle">
                <Text style={styles.bigTitle} numberOfLines={1}>
                  {title}
                </Text>
                {textEditor && <Ionicons name="create-outline" size={18} color={colors.textDim} />}
              </Pressable>
              <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <Art name="ulke-turkiye" size={16} />
                <ArtText art={ROOM_THEME_ART[theme]} size={16} style={styles.dim}>
                  {shown(th.name)}
                </ArtText>
                {type ? (
                  <ArtText art={ROOM_TYPE_ART[type.id]} size={16} style={styles.dim}>
                    {type.name}
                  </ArtText>
                ) : null}
                <Text style={styles.dim}>ID {roomIdText({ id: roomId, code: serverRoomCode(roomId) })}</Text>
              </View>
            </View>
            <Pressable onPress={onSettings} hitSlop={8} accessibilityLabel="Oda ayarlarını aç">
              <Ionicons name="settings-outline" size={26} color="#fff" />
            </Pressable>
          </View>

          {actions.length > 0 && (
            <View style={styles.actions}>
              {actions.map((a) => (
                <Pressable key={a.key} style={styles.action} onPress={a.onPress} accessibilityRole="button" accessibilityLabel={a.label}>
                  <View style={styles.actionIcon}>
                    <Ionicons name={a.icon} size={22} color="#fff" />
                  </View>
                  <Text style={styles.actionText} numberOfLines={3} maxFontSizeMultiplier={1}>
                    {a.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}

          <RoomLevelRow level={level} xp={xp ?? null} onPress={() => (onClose(), openRoomLevels({ level, xp: xp ?? null, title, cover, id: roomId }))} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {/* The owner's family: the server's in a live build (their profile), else the demo's. */}
            <Pressable style={{ flex: 1 }} onPress={() => (clan ? (onClose(), router.push(clan.href)) : owner && (onClose(), router.push('/aile')))} accessibilityLabel="Aile">
              <LinearGradient colors={['#15803D', '#166534']} style={[styles.card, { flexGrow: 1 }]}>
                <Text style={styles.cardLabel}>Aile</Text>
                {clan?.art ? (
                  <ArtText art={clan.art} size={26} style={styles.cardValue}>
                    {clan.label}
                  </ArtText>
                ) : (
                  <Text style={styles.cardValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                    {clan ? clan.label : owner ? '+ Aile kur / katıl' : 'Yok'}
                  </Text>
                )}
              </LinearGradient>
            </Pressable>
          </View>

          {/* The room's members, the membership button and following the room (components/room/members). */}
          <RoomMembersSection
            roomId={roomId}
            title={title}
            live={live}
            level={level}
            owner={owner}
            membership={membership}
            joinMode={joinMode}
            members={members}
            memberTotal={memberTotal}
            memberJoined={memberJoined}
            applications={applications}
            canManage={canManageMembers}
            autoRemoveDays={autoRemoveDays}
            staffIds={memberStaff}
            rankOf={memberRank}
            inRoomIds={inRoom}
            refreshKey={membersKey}
            onJoin={onJoin}
            onLeave={onLeave}
            onApprove={onApprove}
            onReject={onReject}
            onRemove={onRemoveMember}
            onNavigate={onClose}
          />

          {owner && (
            <View style={{ gap: 10 }}>
              <Text style={styles.h2}>Oda Sahibi Merkezi</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {/* A server room pays its owner no share of the gifts (their value goes to the recipient): none shown. */}
                {!live && RULES.roomOwnerBonus > 0 && (
                  <LinearGradient colors={['#C2410C', '#9A3412']} style={[styles.card, { flex: 1, flexDirection: 'row', alignItems: 'center' }]}>
                    <Text style={[styles.cardLabel, { flex: 1 }]}>Oda Sahibi Payı</Text>
                    <Text style={[styles.cardValue, { fontSize: 22 }]}>{pct(RULES.roomOwnerBonus)}</Text>
                  </LinearGradient>
                )}
                <Pressable style={{ flex: 1 }} onPress={() => setSub('traffic')} accessibilityLabel="Trafik paneli izleme">
                  <LinearGradient colors={['#D02E78', '#9C1857']} style={[styles.card, { flexDirection: 'row', alignItems: 'center' }]}>
                    <Text style={[styles.cardLabel, { flex: 1 }]}>Trafik paneli izleme</Text>
                    <Ionicons name="stats-chart" size={20} color="#fff" />
                  </LinearGradient>
                </Pressable>
              </View>
              {live ? (
                <LiveOwnerStats stats={ownerStats ?? null} />
              ) : (
                <>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Stat label="Hediye paraları (bu sefer)" value={compact(giftCoins)} />
                    <Stat label="Çevrimiçi maksimum kişi (bu sefer)" value={stats.peak.toLocaleString('tr-TR')} />
                    <Stat label="Süre (bu sefer)" value={fmtMinutes(stats.minutes)} />
                  </View>
                  <Text style={styles.dim}>
                    Oda sahibi payı, odandaki uygun hediyelerden ayrıca hesaplanır; yayıncının kazancından kesilmez.
                  </Text>
                </>
              )}
            </View>
          )}

          {lookEditor && <Line label="Oda Süslemesi" onPress={() => setSub('decor')} right={<Image source={look.thumb} resizeMethod="resize" style={{ width: 27, height: 48, borderRadius: 6 }} />} />}
          {/* The cover is its own thing (the picture on the room's card in lists), so it has its own line too. */}
          {lookEditor && <Line label="Oda Kapağı" onPress={() => setSub('cover')} right={<Photo uri={cover} kind="cover" seed={roomId} style={{ width: 44, height: 44, borderRadius: 8 }} />} />}
          <Line label="Oda hediye kaydı" onPress={() => setSub('gifts')} />
          {/* Rütbe: Özel oda karşılama mesajı (Kont and above; the server says who may write it and whether it shows). */}
          {welcomeRoom && <Line label="Karşılama mesajı" onPress={() => setSub('welcome')} right={<Ionicons name="hand-left-outline" size={18} color={colors.gold} />} />}
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={[styles.h2, { flex: 1 }]}>Bülten</Text>
              {textEditor && (
                <Pressable onPress={() => editText('bulletin')} hitSlop={8} accessibilityLabel="Bülteni düzenle">
                  <Ionicons name="create-outline" size={20} color="#fff" />
                </Pressable>
              )}
            </View>
            <Text style={styles.dim}>{announcement || 'Henüz bülten yok.'}</Text>
          </View>
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: 12, paddingTop: 10 }}>
          <Pressable style={[styles.bigBtn, { backgroundColor: '#fff' }]} onPress={onShare}>
            <Ionicons name="arrow-redo" size={18} color={colors.primaryText} />
            <Text style={{ color: colors.primaryText, fontWeight: '800', fontSize: 16 }}>Paylaş</Text>
          </Pressable>
          <Pressable style={[styles.bigBtn, { backgroundColor: colors.primary }]} onPress={onInvite}>
            <Ionicons name="add" size={20} color="#fff" />
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>Davet et</Text>
          </Pressable>
        </View>
      </View>


      <BottomSheet visible={sub === 'traffic'} onClose={() => setSub(null)} title="Trafik paneli">
        {live ? <LiveTraffic stats={ownerStats ?? null} /> : <Traffic peak={stats.peak} minutes={stats.minutes} />}
      </BottomSheet>

      <BottomSheet visible={sub === 'gifts'} onClose={() => setSub(null)} title="Oda hediye kaydı">
        {giftLog.length === 0 ? (
          <Text style={styles.dim}>Bu oturumda henüz hediye yok.</Text>
        ) : (
          giftLog.slice(0, 60).map((g) => (
            <View key={g.id} style={styles.listRow}>
              <GiftArt giftId={g.giftId} emoji={g.emoji} size={28} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#fff' }}>
                  {userById(g.from).name} → {userById(g.to).name}
                </Text>
                <Text style={styles.dim}>
                  {g.name} x{g.count} · {g.time}
                </Text>
              </View>
              <Text style={{ color: colors.gold, fontWeight: '700' }}>🪙 {g.coins.toLocaleString('tr-TR')}</Text>
            </View>
          ))
        )}
      </BottomSheet>

      {look?.render(sub === 'decor' || sub === 'cover' ? sub : null, () => setSub(null))}

      {welcomeRoom && <WelcomeSheet visible={sub === 'welcome'} room={welcomeRoom} onClose={() => setSub(null)} />}

      <BottomSheet visible={sub === 'title' || sub === 'bulletin'} onClose={() => setSub(null)} title={sub === 'title' ? 'Oda adı' : 'Bülten'}>
        <TextInput value={draft} onChangeText={setDraft} style={[styles.input, sub === 'bulletin' && { minHeight: 70 }]} multiline={sub === 'bulletin'} maxLength={sub === 'title' ? 30 : 120} />
        <Pressable
          style={[styles.bigBtn, { backgroundColor: colors.primary, flex: 0, opacity: saving ? 0.6 : 1 }]}
          disabled={saving}
          onPress={async () => {
            if (sub === 'title' && draft.trim().length < 3) return showAlert('Oda adı en az 3 karakter olmalı');
            // Contact details never go on the room (lib/contact-filter): the sheet stays open with the text in it.
            const refusal = contactRefusal(draft.trim(), sub === 'title' ? 'room.title' : 'room.announcement');
            if (refusal) return showAlert(CONTACT_TITLE, refusal);
            setSaving(true);
            const saved = await onSave(sub === 'title' ? { title: draft.trim() } : { announcement: draft.trim() });
            setSaving(false);
            if (saved !== false) setSub(null);
          }}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>Kaydet</Text>
        </Pressable>
      </BottomSheet>
    </Modal>
  );
}

/**
 * Özel oda karşılama mesajı (server/api/rank-room-welcome.mjs): write it, turn it on or off, see how it reads, remove
 * it. Writing and turning it on need the Rütbe right (the sheet says which tier opens it); turning it off and removing
 * it never do. A welcome another editor wrote shows with their name.
 */
function WelcomeSheet({ visible, room, onClose }: { visible: boolean; room: string; onClose: () => void }) {
  const [view, setView] = useState<RoomWelcomeEditor | null | 'error'>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [reads, setReads] = useState(0);
  // The switch reads the sheet again while a new text may be half written: that text stays.
  const keepDraft = useRef(false);
  useEffect(() => {
    if (!visible) return void (keepDraft.current = false);
    let on = true;
    api
      .roomWelcome(room)
      .then((x) => {
        if (!on) return;
        const v = parseWelcomeEditor(x);
        setView(v ?? 'error');
        if (!keepDraft.current) setDraft(v?.welcome?.text ?? '');
        keepDraft.current = false;
      })
      .catch(() => on && setView('error'));
    return () => {
      on = false;
    };
  }, [visible, room, reads]);
  const v = view === 'error' ? null : view;
  const lock = v ? welcomeLock(v.right) : null;
  const w = v?.welcome ?? null;
  const act = (fn: () => Promise<unknown>) => {
    setBusy(true);
    fn()
      .then(() => setReads((n) => n + 1))
      .catch((e) => showAlert(refusalTitle(e, 'Kaydedilemedi'), errorText(e)))
      .finally(() => setBusy(false));
  };
  const save = () => {
    const text = draft.trim();
    if (!text) return showAlert('Karşılama mesajı boş olamaz');
    // Contact details never go on the room (lib/contact-filter): the sheet stays open with the text in it.
    const refusal = contactRefusal(text, 'room.welcome');
    if (refusal) return showAlert(CONTACT_TITLE, refusal);
    act(() => api.saveRoomWelcome(room, { text, enabled: true }));
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Karşılama mesajı">
      {view === null ? (
        <Text style={styles.dim}>Yükleniyor…</Text>
      ) : !v ? (
        <Text style={styles.dim}>Karşılama mesajı okunamadı. Biraz sonra tekrar dene.</Text>
      ) : (
        <>
          <Text style={styles.dim}>{welcomeHelp(v.repeatHours)}</Text>
          {lock && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="lock-closed" size={16} color={colors.gold} />
              <Text style={[styles.dim, { flex: 1, color: colors.gold }]}>{lock}</Text>
              <Pressable
                onPress={() => {
                  onClose();
                  router.push({ pathname: '/vip', params: { tab: 'noble' } });
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Rütbe sayfasını aç">
                <Text style={{ color: '#fff', fontWeight: '800' }}>Rütbe</Text>
              </Pressable>
            </View>
          )}
          {w && !w.mine && <Text style={styles.dim}>Yazan: {w.authorName}</Text>}
          {w && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={[styles.h3, { flex: 1, marginTop: 0 }]}>{w.showing ? 'Girenlere görünüyor' : w.enabled ? 'Şu an görünmüyor (yazanın rütbe hakkı yok)' : 'Kapalı'}</Text>
              <Switch
                value={w.enabled}
                disabled={busy}
                onValueChange={(on) => (on && lock ? showAlert('Kilitli', lock) : ((keepDraft.current = true), act(() => api.saveRoomWelcome(room, { enabled: on }))))}
              />
            </View>
          )}
          <TextInput
            value={draft}
            onChangeText={setDraft}
            editable={!lock && !busy}
            style={[styles.input, { minHeight: 70 }, !!lock && { opacity: 0.5 }]}
            multiline
            maxLength={v.maxChars}
            placeholder={`Hoş geldin ${WELCOME_VAR}! Mikrofona çıkmak için sıraya yazıl.`}
            placeholderTextColor={colors.textDim}
            accessibilityLabel="Karşılama mesajı"
          />
          <Text style={[styles.dim, { textAlign: 'right' }]}>
            {draft.length}/{v.maxChars}
          </Text>
          {!!draft.trim() && <Text style={styles.dim}>Önizleme: 👋 {previewWelcome(draft, 'Ayşe')}</Text>}
          {!lock && (
            <Pressable style={[styles.bigBtn, { backgroundColor: colors.primary, flex: 0, opacity: busy ? 0.6 : 1 }]} disabled={busy} onPress={save} accessibilityRole="button">
              <Text style={{ color: '#fff', fontWeight: '800' }}>Kaydet</Text>
            </Pressable>
          )}
          {w && (
            <Pressable style={{ alignItems: 'center', paddingVertical: 10 }} disabled={busy} onPress={() => act(() => api.removeRoomWelcome(room).then(() => setDraft('')))} accessibilityRole="button">
              <Text style={{ color: colors.red, fontWeight: '700' }}>Karşılama mesajını kaldır</Text>
            </Pressable>
          )}
        </>
      )}
    </BottomSheet>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Text>
    </View>
  );
}

function Line({ label, onPress, right }: { label: string; onPress: () => void; right?: React.ReactNode }) {
  return (
    <Pressable style={styles.line} onPress={onPress} accessibilityLabel={label}>
      <Text style={[styles.h2, { flex: 1 }]}>{label}</Text>
      {right}
      <Ionicons name="chevron-forward" size={20} color="#fff" />
    </Pressable>
  );
}

const SOURCES = [
  ['Ana sayfa önerisi', 0.38],
  ['Takip edilenler', 0.24],
  ['Keşfet / arama', 0.17],
  ['Davet ve paylaşım', 0.13],
  ['Diğer', 0.08],
] as const;
const HOURS = [12, 18, 9, 6, 14, 22, 31, 40, 36, 28];

function Traffic({ peak, minutes }: { peak: number; minutes: number }) {
  const visits = Math.max(peak, 1) * 3 + minutes * 4;
  const max = Math.max(...HOURS);
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Stat label="Ziyaret (bu sefer)" value={visits.toLocaleString('tr-TR')} />
        <Stat label="Ort. kalış" value="8 dk" />
        <Stat label="Yeni üye" value={String(Math.ceil(peak / 20))} />
      </View>
      <Text style={styles.h3}>Giriş kaynakları</Text>
      {SOURCES.map(([name, share]) => (
        <View key={name} style={{ gap: 3 }}>
          <View style={{ flexDirection: 'row' }}>
            <Text style={[styles.dim, { flex: 1, color: '#fff' }]}>{shown(name)}</Text>
            <Text style={styles.dim}>%{Math.round(share * 100)}</Text>
          </View>
          <View style={styles.track}>
            <View style={{ height: 8, width: `${share * 100}%`, backgroundColor: colors.primary }} />
          </View>
        </View>
      ))}
      <Text style={styles.h3}>Saatlik dinleyici (son 10 saat)</Text>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 90 }}>
        {HOURS.map((h, i) => (
          <View key={`h${i}`} style={{ flex: 1, height: `${(h / max) * 100}%`, backgroundColor: i === HOURS.length - 1 ? colors.primaryText : colors.primary, borderRadius: 4 }} />
        ))}
      </View>
      <Text style={styles.dim}>Trafik verileri yalnızca oda sahibine görünür; kişisel veri içermez (toplu istatistik).</Text>
    </View>
  );
}

/** How long the numbers of a server room cover: since I came in, or the last 24 hours while I'm not in it. */
const spanOf = (s: ServerOwnerStats | null) => (s && !s.session ? 'son 24 saat' : 'bu sefer');
const num = (n: number) => n.toLocaleString('tr-TR');

/** Oda Sahibi Merkezi of a server room: the server's numbers (no owner share: the server pays none). */
function LiveOwnerStats({ stats }: { stats: ServerOwnerStats | null }) {
  const span = spanOf(stats);
  const show = (f: (s: ServerOwnerStats) => string) => (stats ? f(stats) : '…');
  const progress = !stats ? 0 : stats.nextXp === null ? 1 : Math.max(0, Math.min(1, (stats.xp - stats.levelXp) / Math.max(1, stats.nextXp - stats.levelXp)));
  return (
    <>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Stat label={`Hediye paraları (${span})`} value={show((s) => compact(s.gifts.coins))} />
        <Stat label={`Çevrimiçi maksimum kişi (${span})`} value={show((s) => num(s.peak))} />
        <Stat label="Süre (bu sefer)" value={show((s) => (s.minutes === null ? '—' : fmtMinutes(s.minutes)))} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Stat label={`Ziyaretçi (${span})`} value={show((s) => num(s.visitors))} />
        <Stat label={`Hediye (${span})`} value={show((s) => num(s.gifts.count))} />
        <Stat label="Şu an odada" value={show((s) => num(s.listeners))} />
      </View>
      <View style={{ gap: 4 }} accessibilityLabel={stats ? `Oda seviyesi ${stats.level}${stats.nextXp === null ? ', en üst seviye' : `, ${stats.xp} / ${stats.nextXp} XP`}` : undefined}>
        <View style={{ flexDirection: 'row' }}>
          <Text style={[styles.dim, { flex: 1, color: '#fff' }]}>Oda seviyesi ilerlemesi{stats ? ` · Lv.${stats.level}` : ''}</Text>
          <Text style={styles.dim}>{show((s) => (s.nextXp === null ? 'En üst seviye' : `${compact(s.xp)} / ${compact(s.nextXp)} XP`))}</Text>
        </View>
        <View style={styles.track}>
          <View style={{ height: 8, width: `${Math.round(progress * 100)}%`, backgroundColor: colors.primary }} />
        </View>
      </View>
      <Text style={styles.dim}>
        {stats && !stats.session ? 'Odada değilken son 24 saat gösterilir. ' : ''}Odandaki hediyeler alan kişiye yazılır ve oda seviyeni yükseltir; sayılar sunucudan gelir.
      </Text>
    </>
  );
}

/** Trafik paneli of a server room: what the server knows (visits, stays, new members, people per hour). */
function LiveTraffic({ stats }: { stats: ServerOwnerStats | null }) {
  if (!stats) return <Text style={styles.dim}>Yükleniyor…</Text>;
  const span = spanOf(stats);
  const max = Math.max(1, ...stats.hours.map((h) => h.people));
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Stat label={`Ziyaret (${span})`} value={num(stats.visits)} />
        <Stat label="Ort. kalış" value={`${num(stats.avgStayMin)} dk`} />
        <Stat label="Yeni üye" value={num(stats.newMembers)} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Stat label={`Ziyaretçi (${span})`} value={num(stats.visitors)} />
        <Stat label={`Hediye gönderen (${span})`} value={num(stats.gifts.senders)} />
        <Stat label="Şu an odada" value={num(stats.listeners)} />
      </View>
      <Text style={styles.h3}>Saatlik dinleyici (son 10 saat)</Text>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 90 }}>
        {stats.hours.map((h, i) => (
          <View
            key={h.at}
            accessibilityLabel={`${new Date(h.at).toTimeString().slice(0, 5)}: ${h.people} kişi`}
            style={{ flex: 1, height: `${(h.people / max) * 100}%`, backgroundColor: i === stats.hours.length - 1 ? colors.primaryText : colors.primary, borderRadius: 4 }}
          />
        ))}
      </View>
      <Text style={styles.dim}>Trafik verileri yalnızca oda sahibine görünür; kişisel veri içermez (toplu istatistik).</Text>
    </View>
  );
}

// --- Full-screen "Oda Ayarları" ---------------------------------------------------------
type Picker =
  | null
  | 'decor'
  | 'cover'
  | 'type'
  | 'theme'
  | 'mics'
  | 'layouts'
  | 'micPerm'
  | 'bossMode'
  | 'join'
  | 'manageMembers'
  | 'manageFunctions'
  | 'autoRemove'
  | 'limit'
  | 'blacklist'
  | 'admins'
  | 'log';

export function RoomSettingsScreen({
  visible,
  onClose,
  room,
  update,
  level,
  lockRight,
  maxMics,
  modLog,
  bans,
  botOn,
  setBot,
  layoutLabel,
  classicActive,
  renderLayouts,
  onClassicMics,
  live,
  standard = true,
  sections = [],
  look,
  bossCfg = BOSS_SEAT_DEFAULTS,
  info,
  serverLogRoom,
}: {
  visible: boolean;
  onClose: () => void;
  room: MyRoom;
  /** The room's name, cover and id, for the Oda Seviyesi screen's top card. */
  info?: { id: string; title: string; cover: string };
  update: (p: Partial<MyRoom>) => void;
  level: number;
  /** The `room_password` right from any source (VIP, Rütbe; levels-live-core hasPerkLive), besides a Lv.4 room. */
  lockRight: boolean;
  maxMics: number;
  modLog: ModLog[];
  bans: { userId: string; until: string }[];
  botOn: boolean;
  setBot: (v: boolean) => void;
  /** Current mode and layout ("Sinema Salonu · 4 mikrofon"). */
  layoutLabel: string;
  /** The classic grid is in use (its mic count can be changed here). */
  classicActive: boolean;
  /** The "Sahne Düzeni" sheet, rendered inside this screen so it opens on top of it. */
  renderLayouts: (visible: boolean, onClose: () => void) => ReactNode;
  /** Classic mic count change, validated by lib/room-modes. */
  onClassicMics: (n: number) => Result;
  /** A server room I run: only the rows the server keeps (lock, level, layout, mic count, mic queue) are shown. */
  live?: LiveRoomSettings;
  /** The room's own settings (owner and staff). Off: only `sections`, everyone's own settings for this room. */
  standard?: boolean;
  /** Extra sections after the room's own: room tools for staff, then my own settings (effects, sound…). */
  sections?: SettingsSection[];
  /** Oda Süslemesi and Oda Kapağı (components/room/decor), their screens opened on top of this one. */
  look?: RoomLook;
  /** The Patron koltuğu's numbers (a server room: as the server says; the demo: lib/patron-seat's defaults). */
  bossCfg?: BossCfg;
  /** A server room: Oda günlüğü shows the server's log of every staff member (components/room/server-modlog). */
  serverLogRoom?: string;
}) {
  const [picker, setPicker] = useState<Picker>(null);
  const close = () => setPicker(null);
  const lockLevel = rightLevel('lock', LOCK_MIN_LEVEL);
  const lockOpen = (lockLevel !== null && level >= lockLevel) || lockRight;
  // The levels as the server's catalog says (Canlı ayarlar › Oda seviyeleri), else the app's own.
  const micMin = liveMicMinLevel();
  const bossMin = liveBossMinLevel();
  const micPermOpen = level >= micMin;
  const bossOpen = level >= bossMin;
  const typeInfo = ROOM_TYPES.find((t) => t.id === room.roomType)!;
  const blacklist = [...new Set([...room.blacklist, ...bans.map((b) => b.userId)])];
  const who = { owner: 'Sadece oda sahibi', admins: 'Oda sahibi ve yöneticiler' } as const;
  const joinLabel = { open: 'Başvuru gerekmiyor', apply: 'Katılma başvurusu', closed: 'Başvuruya izin verilmiyor' } as const;
  // A server room: the owner's rows are locked for an admin (the server keeps them and checks who changes them).
  const ownerLock = live && !live.owner ? 'Bu ayarı yalnızca oda sahibi değiştirir.' : undefined;

  if (sheetClosed(visible)) return null;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <MotionCover>
      <ModalSafeArea style={{ flex: 1, backgroundColor: '#1C1B22' }}>
        <View style={styles.topBar}>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Ayarlardan geri">
            <Ionicons name="chevron-back" size={26} color="#fff" />
          </Pressable>
          <Text style={styles.topTitle}>Oda Ayarları</Text>
        </View>
        {/* iPhone: the room password field and its Kaydet stay above the keyboard. */}
        <ScrollView contentContainerStyle={{ paddingBottom: 40 }} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
          {!standard && <Text style={[styles.dim, { paddingHorizontal: 16, paddingTop: 12 }]}>Odanın kendi ayarlarını oda sahibi ve yöneticiler yönetir. Buradaki ayarlar yalnızca senin ekranın içindir.</Text>}
          {standard && (
            <>
          <Section title="Standart" />
          <Row label="Oda tipi" value={typeInfo.name} valueArt={ROOM_TYPE_ART[typeInfo.id]} onPress={() => setPicker('type')} locked={ownerLock} />
          {(!live || live.setTheme) && <Row label="Oda teması" value={shown(roomThemeInfo(live?.theme ?? room.theme).name)} valueArt={ROOM_THEME_ART[roomThemeInfo(live?.theme ?? room.theme).id]} onPress={() => setPicker('theme')} />}
          {live?.canLock ? (
            <LiveLock live={live} lockOpen={lockOpen} lockLevel={lockLevel} level={level} />
          ) : live ? (
            <Row label="Oda kilitli" value={live.locked ? 'Kilitli' : 'Açık'} hint="Yalnız oda sahibi değiştirir" />
          ) : (
            <Row
              label="Oda kilitli"
              hint={lockOpen ? undefined : lockLevel === null ? 'VIP ya da Rütbe ile açılır' : `Lv.${lockLevel}, VIP ya da Rütbe ile açılır`}
              toggle={{ value: room.locked, onChange: (v) => update({ locked: v }) }}
              locked={lockOpen ? undefined : lockLevel === null ? 'Oda kilidi VIP ya da Rütbe ile açılır.' : `Oda kilidi Lv.${lockLevel} odada, VIP ya da Rütbe ile açılır. Şu an Lv.${level}.`}
            />
          )}
          {!live && room.locked && (
            <View style={[styles.row, { paddingTop: 0 }]}>
              <TextInput
                value={room.password}
                onChangeText={(t) => update({ password: t.replace(/\s/g, '') })}
                placeholder="Oda şifresi (4–8 karakter)"
                placeholderTextColor={colors.textDim}
                maxLength={8}
                style={[styles.input, { flex: 1 }]}
              />
            </View>
          )}
          <Row label="Oda Günlüğü" onPress={() => setPicker('log')} />
          <Row label={`Oda seviyesi`} value={`Lv.${level}`} valueArt={roomLevelArt(level)} onPress={() => (onClose(), openRoomLevels({ level, xp: room.xp ?? null, title: info?.title, cover: info?.cover, id: info?.id }))} />

          {look?.available && (
            <>
              <Section title="Görünüm" />
              <Row
                label="Oda Süslemesi"
                value={look.decorLabel}
                onPress={() => setPicker('decor')}
                locked={look.canEdit ? undefined : 'Oda süslemesini oda sahibi veya Süper Yönetici değiştirir.'}
              />
              <Row
                label="Oda Kapağı"
                value={look.coverLabel}
                onPress={() => setPicker('cover')}
                locked={look.canEdit ? undefined : 'Oda kapağını oda sahibi veya Süper Yönetici değiştirir.'}
              />
            </>
          )}

          <Section title="Mikrofon pozisyonu" />
          <Row label="Sahne Düzeni" value={layoutLabel} onPress={() => setPicker('layouts')} />
          {classicActive && <Row label="Klasik düzen mikrofon sayısı" value={`${Math.min(room.micCount, maxMics)} mikrofon`} onPress={() => setPicker('mics')} />}
          <Row
            label="Mikrofon kuyruğu"
            hint={(live ? live.micQueue : room.micQueue) ? 'El kaldıran, onayla çıkar' : 'Herkes doğrudan çıkar'}
            toggle={{ value: live ? live.micQueue : room.micQueue, onChange: (v) => (live ? live.setMicQueue(v) : update({ micQueue: v })) }}
          />
          <Row
            label="Mikrofon izni"
            hint={micPermOpen ? undefined : micMin === LEVEL_CLOSED ? 'Şu an kapalı' : `Lv.${micMin}'te açılır`}
            value={room.micPermission === 'members' ? 'Oda üyeleri' : 'Herkes'}
            onPress={() => setPicker('micPerm')}
            locked={ownerLock ?? (micPermOpen ? undefined : micMin === LEVEL_CLOSED ? 'Mikrofon izni şu an kapalı.' : `Mikrofon izni Lv.${micMin} odada açılır.`)}
          />
          <Row
            label="Patron Koltuğu"
            hint={bossOpen ? (room.bossMode === 'invite' ? 'Oda sahibi oturtur' : `${bossCfg.coins.toLocaleString('tr-TR')} jetonla oturulur`) : bossMin === LEVEL_CLOSED ? 'Şu an kapalı' : `Lv.${bossMin}'te açılır`}
            toggle={{ value: room.bossSeat && bossOpen, onChange: (v) => update({ bossSeat: v }) }}
            locked={ownerLock ?? (bossOpen ? undefined : bossMin === LEVEL_CLOSED ? 'Patron koltuğu şu an kapalı.' : `Patron koltuğu Lv.${bossMin} odada açılır.`)}
          />
          {room.bossSeat && bossOpen && (
            <Row label="Koltuk modu" value={room.bossMode === 'invite' ? 'Davet' : 'Otomatik'} onPress={() => setPicker('bossMode')} locked={ownerLock} />
          )}
          {/* Off (the default since 14 Dec 2026): the crowned mic 1 is anyone's, and the owner coming in moves nobody (lib/crown-seat). */}
          <Row
            label="1. koltuk yalnız bana"
            hint={room.ownerSeatOnly ? 'Taçlı koltuğa yalnız sen oturursun' : 'Herkes oturabilir; sen gelince yerinden kalkmaz'}
            toggle={{ value: !!room.ownerSeatOnly, onChange: (v) => update({ ownerSeatOnly: v }) }}
            locked={ownerLock}
          />

          <Section title="Oda üyeleri" />
          <Row label="Oda üyesi başvurusu" value={joinLabel[room.joinMode]} onPress={() => setPicker('join')} locked={ownerLock} />
          <Row label="Oda üyelerini yönet" value={who[room.manageMembers]} onPress={() => setPicker('manageMembers')} locked={ownerLock} />
          <Row
            label="Otomatik eleme"
            value={room.autoRemoveDays ? `${room.autoRemoveDays} gün gelmeyen` : 'Açılmadı'}
            onPress={() => setPicker('autoRemove')}
            locked={ownerLock}
          />
          <Row label="Oda işlevlerini yönet" value={who[room.manageFunctions]} onPress={() => setPicker('manageFunctions')} locked={ownerLock} />
          {!live && <Row label="Oda yetkilileri" value={`${room.adminIds.length + 1}/${liveStaffLimit(level)}`} onPress={() => setPicker('admins')} />}
          <Row label="Katılımcı limiti" value={`${room.limit.toLocaleString('tr-TR')} kişi`} onPress={() => setPicker('limit')} locked={ownerLock} />

          <Section title="Gizlilik & Güvenlik" />
          <Row label="Oda kara listesi" value={String(blacklist.length)} onPress={() => setPicker('blacklist')} />
          <Row
            label="Profilimde göster"
            toggle={{ value: room.profileVisible, onChange: (v) => update({ profileVisible: v }) }}
            locked={ownerLock}
          />
          <Row
            label="Ekran kaydını engelle"
            hint="Video odasında ekran görüntüsü ve kayıt alınamaz"
            toggle={{ value: room.videoPrivacy, onChange: (v) => update({ videoPrivacy: v }) }}
            locked={ownerLock}
          />
          <Row label="Oda botu (karşılama ve kurallar)" labelArt="oda-oda-botu" toggle={{ value: botOn, onChange: setBot }} locked={ownerLock} />
          <Text style={[styles.dim, { paddingHorizontal: 16, paddingTop: 12 }]}>
            {live
              ? 'Bu ayarlar sunucuda saklanır ve odadaki herkeste aynı anda geçerli olur. Yeni şifre, odaya bir sonraki girişte sorulur.'
              : 'Ayarlar anında uygulanır. Kilit, mikrofon izni ve patron koltuğu gibi haklar canlıda sunucu tarafında kontrol edilir.'}
          </Text>
            </>
          )}
          {sections.map((s) => (
            <View key={s.title}>
              <Section title={s.title} />
              {s.rows.map(({ key, ...r }) => (
                <Row key={key} {...r} />
              ))}
            </View>
          ))}
        </ScrollView>
      </ModalSafeArea>

      <ChoiceSheet
        visible={picker === 'type'}
        title="Oda tipi"
        options={ROOM_TYPES.map((t) => ({ value: t.id, label: t.name, sub: t.desc, art: ROOM_TYPE_ART[t.id] }))}
        value={room.roomType}
        onPick={(v) => update({ roomType: v, micQueue: defaultMicQueue(v) })}
        onClose={close}
      />
      <ChoiceSheet visible={picker === 'theme'} title="Oda teması" options={ROOM_THEMES.map((t) => ({ value: t.id, label: t.name, art: ROOM_THEME_ART[t.id] }))} value={live?.theme ?? room.theme} onPick={(v) => (live?.setTheme ? live.setTheme(v) : update({ theme: v }))} onClose={close} />
      <ChoiceSheet
        visible={picker === 'mics'}
        title="Klasik düzen mikrofon sayısı"
        desc={`En fazla ${maxMics} mikrofon`}
        options={MIC_COUNT_OPTIONS.map((n) => ({ value: n, label: `${n} mikrofon`, disabled: n > maxMics, sub: n > maxMics ? 'Oda seviyesiyle açılır' : undefined }))}
        value={Math.min(room.micCount, maxMics)}
        onPick={(v) => {
          const r = onClassicMics(v);
          if (!r.ok) showAlert('Mikrofon sayısı değiştirilemedi', r.reason);
        }}
        onClose={close}
      />
      <ChoiceSheet
        visible={picker === 'micPerm'}
        title="Mikrofon izni"
        options={[
          { value: 'everyone', label: 'Herkes' },
          { value: 'members', label: 'Oda üyeleri', sub: 'Sadece oda üyeleri mikrofon isteyebilir veya oturabilir' },
        ]}
        value={room.micPermission}
        onPick={(v) => update({ micPermission: v })}
        onClose={close}
      />
      <ChoiceSheet
        visible={picker === 'bossMode'}
        title="Patron koltuğu: koltuk modu"
        desc="Mod değişince koltuk boşalır."
        options={[
          { value: 'auto', label: 'Otomatik', sub: bossRules('auto', bossCfg).join(' ') },
          { value: 'invite', label: 'Davet', sub: bossRules('invite', bossCfg).join(' ') },
        ]}
        value={room.bossMode}
        onPick={(v) => update({ bossMode: v })}
        onClose={close}
      />
      <ChoiceSheet
        visible={picker === 'join'}
        options={[
          { value: 'open', label: joinLabel.open },
          { value: 'apply', label: joinLabel.apply },
          { value: 'closed', label: joinLabel.closed },
        ]}
        value={room.joinMode}
        onPick={(v) => update({ joinMode: v })}
        onClose={close}
      />
      <ChoiceSheet
        visible={picker === 'manageMembers'}
        title="Oda üyelerini kim yönetir?"
        desc="Başvuru onayı ve üyelikten çıkarma"
        options={[
          { value: 'owner', label: who.owner },
          { value: 'admins', label: who.admins },
        ]}
        value={room.manageMembers}
        onPick={(v) => update({ manageMembers: v })}
        onClose={close}
      />
      <ChoiceSheet
        visible={picker === 'manageFunctions'}
        title="Oda işlevlerini kim yönetir?"
        desc="Müzik, anket, hedef ve etkinlik başlatma"
        options={[
          { value: 'owner', label: who.owner },
          { value: 'admins', label: who.admins },
        ]}
        value={room.manageFunctions}
        onPick={(v) => update({ manageFunctions: v })}
        onClose={close}
      />
      <ChoiceSheet
        visible={picker === 'autoRemove'}
        title="Oda üyelerinin otomatik elemesi"
        desc="Her gün 00:00'da; sahip ve yöneticiler hariç"
        options={[
          { value: 0, label: 'Açılmadı' },
          { value: 7, label: 'Odaya giriş yapılmamış (7 gün)', sub: 'Üyeler son 7 gündür bu odaya girmedi' },
          { value: 14, label: 'Odaya giriş yapılmamış (14 gün)', sub: 'Üyeler son 14 gündür bu odaya girmedi' },
          { value: 30, label: 'Odaya giriş yapılmamış (30 gün)', sub: 'Üyeler son 30 gündür bu odaya girmedi' },
        ]}
        value={room.autoRemoveDays}
        onPick={(v) => update({ autoRemoveDays: v })}
        onClose={close}
      />
      <ChoiceSheet
        visible={picker === 'limit'}
        title={`Katılımcı limiti (Lv.${level} sınırı: ${liveMemberLimit(level).toLocaleString('tr-TR')})`}
        options={[50, 100, 200, 300, 500, 1_200, 2_000, 5_000].map((n) => ({ value: n, label: `${n.toLocaleString('tr-TR')} kişi`, disabled: n > liveMemberLimit(level), sub: n > liveMemberLimit(level) ? 'Daha yüksek oda seviyesi gerekir' : undefined }))}
        value={room.limit}
        onPick={(v) => update({ limit: v })}
        onClose={close}
      />

      {renderLayouts(picker === 'layouts', close)}
      {look?.render(picker === 'decor' || picker === 'cover' ? picker : null, close)}

      <BottomSheet visible={picker === 'blacklist'} onClose={close} title={`Oda kara listesi (${blacklist.length})`}>
        {blacklist.length === 0 && <Text style={styles.dim}>Kara listede kimse yok.</Text>}
        {blacklist.map((id) => {
          const ban = bans.find((b) => b.userId === id);
          const lift = () => (live ? live.unban(id) : update({ blacklist: room.blacklist.filter((x) => x !== id) }));
          return (
            <SwipeRow key={id} trailing={room.blacklist.includes(id) ? [{ label: 'Yasağı kaldır', tone: 'grey', onPress: lift }] : undefined}>
            <View style={styles.listRow}>
              <Avatar uri={userById(id).avatar} size={36} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#fff' }}>{userById(id).name}</Text>
                <Text style={styles.dim}>{room.blacklist.includes(id) ? 'Kalıcı · odaya giremez' : `Geçici yasak · ${ban?.until}`}</Text>
              </View>
              {room.blacklist.includes(id) && (
                <Pressable onPress={lift} hitSlop={{ top: 13, bottom: 13, left: 8, right: 8 }}>
                  <Text style={{ color: colors.green, fontWeight: '700' }}>Kaldır</Text>
                </Pressable>
              )}
            </View>
            </SwipeRow>
          );
        })}
        <Text style={styles.dim}>Koltuktaki birine dokunup &quot;Kara listeye ekle&quot; diyerek kalıcı olarak engelleyebilirsin.</Text>
      </BottomSheet>

      <BottomSheet visible={picker === 'admins'} onClose={close} title={`Oda yetkilileri (${room.adminIds.length + 1}/${liveStaffLimit(level)})`}>
        <Text style={styles.dim}>{liveStaffCapText(level)}. Sayıya sen de dahilsin.</Text>
        {room.adminIds.length === 0 && <Text style={styles.dim}>Koltuktaki birine dokunup &quot;Yönetici yap&quot; diyebilirsin.</Text>}
        {room.adminIds.map((id) => (
          <View key={id} style={styles.listRow}>
            <Avatar uri={userById(id).avatar} size={34} />
            <Text style={{ color: '#fff', flex: 1 }}>🛡️ {userById(id).name}</Text>
            <Pressable onPress={() => update({ adminIds: room.adminIds.filter((x) => x !== id) })} hitSlop={{ top: 13, bottom: 13, left: 8, right: 8 }}>
              <Text style={{ color: colors.red, fontWeight: '600' }}>Kaldır</Text>
            </Pressable>
          </View>
        ))}
        <Text style={styles.dim}>Yöneticiler susturabilir ve mikrofondan indirebilir; oda sahibine müdahale edemez, ajans gelirlerini göremez.</Text>
      </BottomSheet>

      <BottomSheet visible={picker === 'log'} onClose={close} title="Oda günlüğü">
        {serverLogRoom ? (
          visible && picker === 'log' && <ServerModLog key={serverLogRoom} roomId={serverLogRoom} />
        ) : (
          <>
            {modLog.length === 0 && <Text style={styles.dim}>Bu oturumda kayıt yok. Susturma, indirme, çıkarma, yönetici atama ve ayar değişiklikleri burada görünür.</Text>}
            {modLog.map((l) => (
              <Text key={l.id} style={styles.dim}>
                {l.time} · {l.actor} · {l.action} → {l.target}
                {l.reason ? ` (${l.reason})` : ''}
              </Text>
            ))}
          </>
        )}
      </BottomSheet>

      </MotionCover>
    </Modal>
  );
}

/**
 * A server room I run. The lock (owner only, `canLock`): the password goes to the server when saved and never
 * stays on the phone. The mic queue (owner and admins): the server keeps it and tells every phone in the room.
 */
export type LiveRoomSettings = {
  locked: boolean;
  canLock: boolean;
  setPassword: (password: string | null) => Promise<void>;
  micQueue: boolean;
  setMicQueue: (on: boolean) => void;
  /** The owner only: the room's theme, kept on the server so every phone draws it. */
  theme?: RoomTheme;
  setTheme?: (t: RoomTheme) => void;
  /** I own the room: the owner's rows can be changed (an admin sees them locked). */
  owner: boolean;
  /** Takes someone off the room's blacklist (a permanent ban kept on the server). */
  unban: (userId: string) => void;
};

/** A section of rows the room screen adds to the settings (room tools, my own settings). */
export type SettingsSection = {
  title: string;
  rows: { key: string; label: string; hint?: string; value?: string; onPress?: () => void; toggle?: { value: boolean; onChange: (v: boolean) => void } }[];
};

function LiveLock({ live, lockOpen, lockLevel, level }: { live: LiveRoomSettings; lockOpen: boolean; /** null: no level opens it */ lockLevel: number | null; level: number }) {
  const [on, setOn] = useState(live.locked);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const save = (password: string | null) => {
    setBusy(true);
    live
      .setPassword(password)
      .then(() => {
        setPw('');
        setOn(password !== null);
      })
      .catch(() => setOn(live.locked))
      .finally(() => setBusy(false));
  };
  const ok = pw.length >= 4;
  return (
    <>
      <Row
        label="Oda kilitli"
        hint={live.locked ? 'Girişte şifre sorulur' : undefined}
        toggle={{
          value: on,
          onChange: (v) => {
            if (busy) return;
            if (!v && live.locked) save(null);
            else setOn(v);
          },
        }}
        locked={lockOpen ? undefined : lockLevel === null ? 'Oda kilidi VIP ya da Rütbe ile açılır.' : `Oda kilidi Lv.${lockLevel} odada, VIP ya da Rütbe ile açılır. Şu an Lv.${level}.`}
      />
      {on && (
        <View style={[styles.row, { paddingTop: 0, gap: 10 }]}>
          <TextInput
            value={pw}
            onChangeText={(t) => setPw(t.replace(/\s/g, ''))}
            placeholder={live.locked ? 'Yeni şifre (4–8 karakter)' : 'Oda şifresi (4–8 karakter)'}
            placeholderTextColor={colors.textDim}
            maxLength={8}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.input, { flex: 1 }]}
          />
          <Pressable
            onPress={() => ok && !busy && save(pw)}
            disabled={!ok || busy}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Şifreyi kaydet"
            style={{ opacity: ok && !busy ? 1 : 0.4 }}
          >
            <Text style={{ color: colors.green, fontWeight: '700' }}>Kaydet</Text>
          </Pressable>
        </View>
      )}
    </>
  );
}

// --- Boss seat ("Patron Koltuğu") ---------------------------------------------------------
export function BossSeat({
  userId,
  talkers,
  onPress,
  mini,
  reactions,
  still,
  anchor,
  pkPoints,
  dress,
}: {
  userId: string | null;
  /** Who talks in the room now (lib/live/talkers). */
  talkers: Talkers;
  onPress: () => void;
  /** Küçült: a small gold ring in the mic strip (`size` its avatar, `width` its slot). */
  mini?: { size: number; width: number };
  /** The holder's emoji, played over their photo like on any mic. */
  reactions?: SeatReactions;
  still?: boolean;
  /** The ring's view, for what flies to or from this seat (measured like the numbered mics). */
  anchor?: (v: HostInstance | null) => void;
  /** The running event's theme worn on the mics (data/event-dress eventDressId): its frame in the gold ring's place. */
  dress?: string;
  /** A PK runs and the holder is in it (a speaking seat): their points under the name, like on any mic. */
  pkPoints?: number;
}) {
  const speaking = useTalking(talkers, userId);
  const u = userId ? userById(userId) : null;
  const rim = speaking && dress && userId ? (disc: number) => <VoiceWave wave={dress} size={disc} color="#FFFFFF" level={voiceLevel(userId)} still={still} inside /> : undefined;
  if (mini) {
    const ring = mini.size + 6;
    return (
      <Pressable onPress={onPress} style={{ alignItems: 'center', gap: 4, width: mini.width }} accessibilityLabel={u ? `Patron koltuğu: ${userId === 'me' ? 'sen' : u.name}` : 'Patron koltuğu, boş'}>
        <View ref={anchor} collapsable={false}>
        <LinearGradient colors={speaking ? ['#FDE68A', '#FF6576'] : ['#FDE68A', '#B45309']} style={{ width: ring, height: ring, borderRadius: ring / 2, alignItems: 'center', justifyContent: 'center' }}>
          {u ? (
            <Photo uri={u.avatar} kind="face" style={{ width: mini.size, height: mini.size, borderRadius: mini.size / 2 }} />
          ) : (
            <View style={[styles.bossEmpty, { width: mini.size, height: mini.size, borderRadius: mini.size / 2 }]}>
              <Image source={ROOM_ICON_ART.bossSeat} style={{ width: mini.size * 0.72, height: mini.size * 0.72 }} />
            </View>
          )}
          {reactions && u && userId && <SeatReactionOf reactions={reactions} userId={userId} size={mini.size} room={mini.width} still={still} />}
        </LinearGradient>
        </View>
        <Text style={[styles.bossTag, { fontSize: 9, paddingHorizontal: 2 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          PATRON
        </Text>
      </Pressable>
    );
  }
  return (
    <Pressable onPress={onPress} style={{ alignItems: 'center', gap: 4, width: 96 }} accessibilityLabel="Patron koltuğu">
      <View ref={anchor} collapsable={false}>
      <LinearGradient colors={u && dress ? ['transparent', 'transparent'] : speaking ? ['#FDE68A', '#FF6576'] : ['#FDE68A', '#B45309']} style={styles.bossRing}>
        {u && dress ? (
          <FramedAvatar uri={u.avatar} size={62} frameId={dress} artScale={1.5} rim={rim} />
        ) : u ? (
          <Photo uri={u.avatar} kind="face" style={{ width: 62, height: 62, borderRadius: 31 }} />
        ) : (
          <View style={styles.bossEmpty}>
            <Image source={ROOM_ICON_ART.bossSeat} style={{ width: 46, height: 46 }} />
          </View>
        )}
        {reactions && u && userId && <SeatReactionOf reactions={reactions} userId={userId} size={62} room={96} still={still} />}
      </LinearGradient>
      </View>
      <Text style={styles.bossTag}>PATRON</Text>
      <Text style={{ color: '#fff', fontSize: 12, maxWidth: 90 }} numberOfLines={1}>
        {u ? (userId === 'me' ? 'Sen' : u.name) : 'Patron Koltuğu'}
      </Text>
      {/* Its points line is kept like every mic's (lib/seat-fit PK_LINE): a PK starting moves nothing. */}
      <View style={{ height: PK_LINE, marginTop: -4, alignItems: 'center' }}>{u && pkPoints !== undefined && <PkPoints value={pkPoints} still={still} width={96} />}</View>
    </Pressable>
  );
}

/** Someone the owner may seat on the Patron koltuğu (Davet mode): in the room now. */
export type BossPick = { id: string; name: string; avatar: string };

/**
 * Patron koltuğu's sheet: the seat as I see it (empty and waiting, mine, someone else's), what one send must be,
 * how long the sitting has left, the rules in our own words, and a button to the gift sheet. In Davet mode the owner
 * picks who sits from the people in the room, or takes the holder off; the holder can get up in either mode.
 */
export function BossSeatSheet({
  visible,
  onClose,
  mode,
  holder,
  until,
  spent,
  cfg,
  holdSeconds,
  onGift,
  picks,
  onSeat,
  onClear,
  onLeave,
  onSitBack,
  onProfile,
}: {
  visible: boolean;
  onClose: () => void;
  mode: BossMode;
  /** The holder's local id ('me' when it is me), or null. */
  holder: string | null;
  /** When the sitting ends (ms, this phone's clock); null without an end. */
  until: number | null;
  spent: number;
  cfg: BossCfg;
  holdSeconds?: number;
  onGift: () => void;
  /** Davet mode, for the owner: the people they may seat. */
  picks?: BossPick[];
  onSeat?: (uid: string) => void;
  onClear?: () => void;
  onLeave?: () => void;
  /** The seat is mine and I sit on a numbered mic: back to the Patron seat. */
  onSitBack?: () => void;
  onProfile?: (uid: string) => void;
}) {
  const paddingBottom = useSheetBottom();
  // The Patron row itself takes stage room: its sheet still gets 400, so the seat and every button fit on a short phone.
  const sheet = useSheetMax(0.8);
  const { height: screenH } = useWindowDimensions();
  const maxHeight = typeof sheet === 'number' ? Math.max(sheet, Math.min(400, Math.round(screenH * 0.8))) : sheet;
  const [rules, setRules] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!visible || until === null) return;
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 15_000);
    return () => clearInterval(t);
  }, [visible, until]);
  const u = holder ? userById(holder) : null;
  const left = until === null ? null : Math.max(0, Math.round((until - now) / 1000));
  const head = bossHeadline({ mode, holder, name: u?.name ?? '', left, spent, cfg });
  if (sheetClosed(visible)) return null;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { maxHeight, paddingBottom, gap: 12 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Pressable onPress={() => setRules((v) => !v)} hitSlop={10} accessibilityRole="button" accessibilityLabel={rules ? 'Kuralları gizle' : 'Patron koltuğu nasıl işler?'}>
            <Ionicons name={rules ? 'help-circle' : 'help-circle-outline'} size={24} color={colors.textDim} />
          </Pressable>
          <View style={{ flex: 1 }} />
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Kapat">
            <Ionicons name="close" size={22} color={colors.textDim} />
          </Pressable>
        </View>
        {/* The seat, its rules and the people to seat scroll in one list; the buttons under it stay in sight. */}
        <ScrollView contentContainerStyle={{ gap: 12 }}>
          <View style={{ alignItems: 'center', gap: 8 }}>
            <LinearGradient colors={['#FDE68A', '#B45309']} style={styles.bossRing}>
              {u ? (
                <Photo uri={u.avatar} kind="face" style={{ width: 62, height: 62, borderRadius: 31 }} />
              ) : (
                <View style={styles.bossEmpty}>
                  <Image source={ROOM_ICON_ART.bossSeat} style={{ width: 46, height: 46 }} />
                </View>
              )}
            </LinearGradient>
            <Text style={styles.bossTitle} accessibilityRole="header">
              {head.title}
            </Text>
            <Text style={[styles.dim, { textAlign: 'center', fontSize: 14, lineHeight: 20 }]}>{head.text}</Text>
          </View>
          {rules && (
            <View style={styles.bossRules}>
              <Text style={styles.cardLabel}>{mode === 'invite' ? 'Davet modu' : 'Otomatik mod'}</Text>
              {bossRules(mode, cfg, holdSeconds).map((line, i) => (
                <Text key={i} style={styles.dim}>
                  {i + 1}. {line}
                </Text>
              ))}
            </View>
          )}
          {picks && onSeat && (
            <View style={{ gap: 4 }}>
              <Text style={styles.cardLabel}>Koltuğa oturt</Text>
              {picks.length === 0 && <Text style={styles.dim}>Odada oturtulacak kimse yok.</Text>}
              {picks.map((p) => (
                <Pressable key={p.id} style={styles.listRow} onPress={() => onSeat(p.id)} accessibilityRole="button" accessibilityLabel={`${p.name} kişisini patron koltuğuna oturt`}>
                  <Avatar uri={p.avatar} size={34} />
                  <Text style={{ color: '#fff', flex: 1 }} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Ionicons name="arrow-up-circle-outline" size={22} color={colors.gold} />
                </Pressable>
              ))}
            </View>
          )}
        </ScrollView>
        {onSitBack && <SheetButton label="Patron koltuğuna otur" icon="arrow-up-circle-outline" onPress={onSitBack} />}
        {/* A gift moves the seat only in Otomatik mode: to sit, to take it, or to stay longer. */}
        {mode === 'auto' && <SheetButton label="Hediye gönder" icon="gift" onPress={onGift} primary />}
        {holder && holder !== 'me' && onProfile && <SheetButton label="Profili gör" icon="person-outline" onPress={() => onProfile(holder)} />}
        {onLeave && <SheetButton label="Koltuktan kalk" icon="arrow-down-circle-outline" onPress={onLeave} />}
        {onClear && <SheetButton label="Koltuktan indir" icon="arrow-down-circle-outline" onPress={onClear} danger />}
      </View>
    </Modal>
  );
}

function SheetButton({ label, icon, onPress, primary, danger }: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; onPress: () => void; primary?: boolean; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[styles.bigBtn, { flex: 0, backgroundColor: primary ? '#FBBF24' : 'rgba(255,255,255,0.1)' }]}>
      <Ionicons name={icon} size={18} color={primary ? '#1C1B22' : danger ? colors.red : '#fff'} />
      <Text style={{ color: primary ? '#1C1B22' : danger ? colors.red : '#fff', fontWeight: '800', fontSize: 15 }}>{label}</Text>
    </Pressable>
  );
}

const styles = tonedSheet({
  backdrop: { flex: 1, backgroundColor: SCRIM },
  // maxHeight from lib/sheet-space (useSheetMax), set by each sheet.
  sheet: { backgroundColor: '#24232B', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, paddingBottom: 30, ...edge.sheet },
  sheetTitle: { color: '#fff', fontWeight: '800', fontSize: 17, marginBottom: 4 },
  dim: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  tiny: { color: '#fff', fontSize: 12, marginTop: 4, maxWidth: 70 },
  h2: { color: '#fff', fontWeight: '800', fontSize: 17 },
  h3: { color: '#fff', fontWeight: '700', fontSize: 14, marginTop: 4 },
  choice: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  cancel: { alignItems: 'center', paddingVertical: 16, marginTop: 8, borderTopWidth: 6, borderTopColor: 'rgba(0,0,0,0.3)' },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingVertical: 12 },
  topTitle: { color: '#fff', fontWeight: '800', fontSize: 20 },
  section: { color: '#fff', backgroundColor: '#34333B', paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.08)' },
  rowLabel: { color: '#fff', fontSize: 16 },
  rowValue: { color: '#fff', fontSize: 14, textAlign: 'right', flexShrink: 1 },
  hint: { color: '#FACC15', fontSize: 12, lineHeight: 17 },
  input: { backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 12, color: '#fff', fontSize: 15, paddingHorizontal: 14, paddingVertical: 10 },
  track: { height: 8, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 4, overflow: 'hidden' },
  levelRow: { borderWidth: 1, borderColor: 'transparent', borderRadius: 10, padding: 6, gap: 2 },
  cover: { width: 76, height: 76, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
  coverLabel: { position: 'absolute', bottom: 0, left: 0, right: 0, textAlign: 'center', color: '#fff', fontSize: 12, backgroundColor: 'rgba(0,0,0,0.5)', borderBottomLeftRadius: 10, borderBottomRightRadius: 10, paddingVertical: 2, overflow: 'hidden' },
  bigTitle: { color: '#fff', fontWeight: '900', fontSize: 20, flexShrink: 1 },
  card: { borderRadius: 12, padding: 12, gap: 6, minHeight: 64 },
  levelRowCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: 'rgba(245,200,120,0.45)' },
  levelRowTitle: { color: '#FFF4F8', fontSize: 15, fontWeight: '800' },
  levelRowPill: { backgroundColor: '#E53C9A', borderRadius: 7, paddingHorizontal: 6, paddingVertical: 1 },
  levelRowPillText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  levelRowTrack: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  levelRowSub: { color: '#D7B9CB', fontSize: 12 },
  cardLabel: { color: '#fff', fontSize: 13, fontWeight: '600' },
  cardValue: { color: '#fff', fontSize: 16, fontWeight: '900' },
  bell: { backgroundColor: colors.red, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2, marginRight: 6 },
  joinBtn: { backgroundColor: colors.primary, borderRadius: 999, paddingVertical: 10, alignItems: 'center' },
  choiceArt: { width: 40, height: 40, marginRight: 12 },
  stat: { flex: 1, backgroundColor: 'rgba(0,0,0,0.3)', borderRadius: 10, padding: 10, gap: 8, justifyContent: 'space-between' },
  statLabel: { color: colors.textDim, fontSize: 12 },
  statValue: { color: '#fff', fontWeight: '900', fontSize: 18 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
  bigBtn: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 999, paddingVertical: 13 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 },
  action: { width: '25%', alignItems: 'center', gap: 6 },
  actionIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  actionText: { color: '#fff', fontSize: 11.5, fontWeight: '600', textAlign: 'center' },
  pill: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  pillText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  bossRing: { width: 70, height: 70, borderRadius: 35, alignItems: 'center', justifyContent: 'center' },
  bossEmpty: { width: 62, height: 62, borderRadius: 31, backgroundColor: 'rgba(30,20,10,0.85)', alignItems: 'center', justifyContent: 'center' },
  bossTag: { color: '#1C1B22', backgroundColor: '#FBBF24', fontSize: 9, fontWeight: '900', borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1, marginTop: -10, overflow: 'hidden' },
  bossTitle: { color: '#FDE68A', fontWeight: '900', fontSize: 18, textAlign: 'center' },
  bossRules: { backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 12, padding: 12, gap: 6 },
});
