import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { type Href } from 'expo-router';
import { router } from '@/lib/router';
import * as ScreenCapture from 'expo-screen-capture';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Keyboard, Platform, Pressable, View, useWindowDimensions, type HostInstance } from 'react-native';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { useKeyboardOpen } from '@/lib/keyboard-open';
import { useKeepScreenOn } from '@/lib/keep-awake-focus';
import { sheetSpace, steadyBox, steadyNext } from '@/lib/room-split';
import { RoomSheetSpace } from '@/lib/sheet-space';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { MAX_FONT_SCALE, Text, type TextInput } from '@/components/text';
import { ActionSheet, type SheetOption } from '@/components/ActionSheet';
import { useReport } from '@/components/report-sheet';
import { LineReportSheet, type LineReport } from '@/components/line-report-sheet';
import { PICK_LIST_MAX, personLines } from '@/lib/line-report';
import { keepRoomLines } from '@/lib/room-lines';
import { messagePreview } from '@/components/ReactionArt';
import { liveReport, reportsToServer } from '@/lib/live/account';
import { useRoomMute } from '@/components/room/room-mute';
import { EmojiPanel } from '@/components/EmojiPanel';
import {
  MusicSheet,
  PasswordGate,
  RequestsModal,
  type MusicState,
} from '@/components/room/panels';
import {
  EventsSheet,
  GiftResults,
  GoalCard,
  GoalCreate,
  ModerationSheet,
  PollCard,
  PollCreate,
  QuestionsSheet,
  ShareRoomSheet,
  EffectsSheet,
  type Goal,
  type ModLog,
  type Poll,
  type Question,
  type RoomEvent,
} from '@/components/room/community';
import { eventDressId } from '@/data/event-dress';
import { EventRoomBanner, EventThemeLayer, RoomEventsSheet, type RoomEvents } from '@/components/events/room-events';
import { useBeautyOffered } from '@/components/beauty/gate';
import { BeautyStudio } from '@/components/beauty/studio';
import { RoomMenuSheet, type MenuSection } from '@/components/room/menu';
import { TableStrip, useTableOfRoom } from '@/components/tables/room-table';
import { TableScreen } from '@/components/tables/screen';
import { RoomGames } from '@/components/room/room-games';
import { ContribBoard } from '@/components/room/contrib-board';
import { RoomShortcuts } from '@/components/room/room-shortcuts';
import { RocketPill, RocketSheet } from '@/components/room/room-rocket';
import { RoomFollowHeart } from '@/components/room/members';
import { BossSeat, BossSeatSheet, RoomInfoSheet, RoomSettingsScreen, type BossPick, type GiftLogRow, type SettingsSection } from '@/components/room/owner';
import { GiftSheet } from '@/components/room/gift-sheet';
import { ComboWheel, GiftAir, LuckyAir, RoomFeed, StageFx, appAway, bigFxOn, onAppChange, type Combo, type ComboSpec, type StagePlay } from '@/components/room/room-air';
import { STRIP_HOLD_MS, rollMs, type LuckyStrip } from '@/components/room/lucky-banner';
import { luckyGift, type LuckyRecord } from '@/lib/lucky';
import type { RoomGame } from '@/lib/api-games-core';
import { refreshApiGames, useGamesOn, useGamesShown, useRoomGame } from '@/lib/live/api-games';
import { liveLuckySend, refreshLucky } from '@/lib/live/lucky';
import { noteLuckyIcon } from '@/lib/lucky-art';
import { SeatMenu, type Rect, type SeatMenuItem } from '@/components/room/seat-menu';
import { PersonCard } from '@/components/room/person-card';
import { newDraft } from '@/lib/room-draft';
import { formerNames, noteName } from '@/lib/former-names';
import { insertMention, mentions, renameMentions, seenName, stripMentions } from '@/lib/room-mention';
import { newCell, useCell } from '@/lib/cell';
import { addMention, seenMentions, type MentionMark } from '@/lib/mention-chip';
import { useMusicBar } from '@/lib/music-bar';
import { EntryEffect, type EntryFx, type EntryShow } from '@/components/fx/entry';
import { entryShowOfPlan } from '@/components/fx/entry-show';
import { storeArtOf } from '@/components/StoreArt';
import { ROOM_ICON_ART } from '@/components/RoomArt';
import { Art, artSource } from '@/components/Art';
import { AnimLayer, type FullscreenAnim } from '@/components/fx/anim-layer';
import { NewsBanner, newsTop } from '@/components/fx/news-banner';
import { type Burst, type Flight, type Point } from '@/components/fx/gift-flight';
import { PlateName, VideoFx, entryClipOf, entryVideoOf, giftVideoOf } from '@/components/fx/video-fx';
import { giftShowOf } from '@/data/gift-shows';
import { ROOM, addCue, emptyStage, endCue, resumeCue, type Cue, type Stage } from '@/lib/fx-queue';
import { stageRocket } from '@/lib/rocket-stage';
import { bondParts, gridBeside, type Beside, type SeatCouple } from '@/lib/bond-link';
import { BAR_BTN, ChatLine, MicBtn, REACTION_MS, RESULT_MS, RoomSoundBtn, RoundBtn, Seat, linePeople, seatFace, type ChatMsg, type RoomRole, type SeatReactionData } from '@/components/room/parts';
import { isRankMicFx, micFxWave } from '@/components/room/voice-wave';
import { type StaffMark } from '@/components/room/role-mark';
import { CrossPkInvitePrompt, PkBoard, PkSetupSheet, SoloPkPill, TeamArena, TeamBoard, nameOf, type ArenaSlot } from '@/components/room/pk';
import { CrownScreen, PkResultScreen } from '@/components/room/pk-result';
import { BalconyBar, MicInvitePrompt, ParticipantsSheet, type ParticipantActions } from '@/components/room/balcony';
import { SessionBanner, SessionTestSheet, closeRoomScreen } from '@/components/room/session-ui';
import { danceUpLine, type Dance, type DanceNews } from '@/lib/dance-core';
import { useDanceSmall } from '@/lib/dance-pref';
import { DraftField, DraftMentions, DraftSend } from '@/components/room/chat-draft';
import { getChatShare, isLargeChat } from '@/lib/room-chat-size';
import { topThreeKey } from '@/lib/room-contrib';
import { InboxSheet, useInboxUnread } from '@/components/room/inbox-sheet';
import { LayoutPickerSheet } from '@/components/room/layout-picker';
import { RoomScreen } from '@/components/room/room-screen';
import { cameraSize } from '@/data/room-layouts';
import { FullCamera } from '@/components/room/full-camera';
import { StageBackdrop } from '@/components/room/stage-backdrop';
import { DanceBackdrop, DanceStage, type FloorNow } from '@/components/room/dance-floor';
import { DanceSheet } from '@/components/room/dance-sheet';
import { useRoomLook } from '@/components/room/decor';
import { CamSeat, type CamLook } from '@/components/room/cam-seat';
import { CameraStage } from '@/components/room/camera-stage';
import { StageLayout } from '@/components/room/stage-layout';
import { FitStage } from '@/components/room/fit-stage';
import { bondGiftRefused, useRoomBonds } from '@/components/room/room-bonds';
import { BOND_KINDS, bondTint, bubbleBondOf, jointEntries, roomBondKey, type BondKind, type JointState, type RoomBond } from '@/data/bonds';
import { liveRequestBond } from '@/lib/live/bonds';
import { Avatar, vipShown } from '@/components/ui';
import { AGENCIES } from '@/data/agency';
import { COSMETICS, MUSIC_CATALOG, STANDARD_EMOJI, cosmeticById, djCapacity, micCapacity, roomIdText, roomLevel, type RoomTheme, type Track } from '@/data/catalog';
import { FAMILIES, INCOMING_GIFT_POOL, vipTier } from '@/data/economy';
import { GATES, nobleInfo } from '@/data/status';
import { RULES } from '@/data/rules';
import { BOT_LINES, GIFTS, ME, ROOMS, USERS, isServerId, roomById, serverRoomCode, userById, type Gift } from '@/data/mock';
import { stageSwipes, swipeRoom } from '@/lib/room-picks';
import { roomPassword } from '@/lib/live/room-password';
import * as api from '@/lib/api';
import { isLiveRoom, isLockedRoom, isMarkRefusal, isUnsure, liveGift, liveMode, liveRoomAnimation, message as errorText, myServerId, putRoomAnswer, refreshServerRoom, rememberUser, serverRoomsNow, toLocal, toServer, updateServerRoom, useServerRoomRow } from '@/lib/live';
import { liveBackpackGift } from '@/lib/live/backpack';
import { giftById, liveAdminLimit, liveBossMinLevel, liveMemberLimit, liveStaffCapText, liveStaffLimit, liveSuperCap, refreshLiveCatalog, useLiveCatalog } from '@/lib/live/catalog-live';
import { levelUpText } from '@/lib/room-level-perks';
import { liveRoomLevelRules } from '@/lib/room-level-live';
import { isStageSticker, liveSticker, stageStayOf } from '@/lib/live/emoji-live';
import { useLiveRoomSync } from '@/lib/live/room';
import { newPeerBudget } from '@/lib/live/peer-budget';
import { peerName } from '@/lib/live/peer-name';
import { newTalkers } from '@/lib/live/talkers';
import { useRoomTop } from '@/lib/live/room-contrib';
import { useRoomRocket } from '@/lib/live/room-rocket';
import { closingLine, onServerAfk, onServerClosing, onServerOwnerSeat, onServerChatClear, onServerCouple, onServerDance, onServerLook, onServerRoom, sendSignal, useBossNews, useLivePeers, type LuckySignal, type RocketNews, type RoomSignal, type ServerCouple } from '@/lib/live/room-bus';
import { answerLiveCrossPk, refreshRoomPkSoon, useIncomingCrossPk, useRoomPkJoin, useRoomPkSync } from '@/lib/live/pk';
import { clearChatForAll, resetCilve, setCilve, useRoomCilve } from '@/lib/live/cilve';
import { cilveLeaders } from '@/lib/cilve';
import { QuickControlsSheet, type QuickControl } from '@/components/room/quick-controls';
import { useOwnerStats } from '@/lib/live/owner-stats';
import { banLeft, roomBan, roomQueue, roomSeat, roomSetAdmin, roomSetDj, roomUnban, useRoomStaff, type QueueAction, type SeatAction } from '@/lib/live/room-staff';
import { TALK_LEVEL, lowerTap, roomLevelOf, roomMusicAction, type MusicAction } from '@/lib/live/music';
import { useFollowerInvite, useServerMicInvites, useServerPoll } from '@/lib/live/room-social';
import { everyWhileActive } from '@/lib/live/while-active';
import { useShareTargets } from '@/lib/live/share-targets';
import { followerInviteAt, inviteSeat as pickInviteSeat, roomShareText, serverInviteId } from '@/lib/room-social';
import { bumpMic, crownBumpLine, crownBumpNotice, entryMic, freeMic } from '@/lib/crown-seat';
import { liveDm } from '@/lib/live/messages';
import { FloatingMusicBar } from '@/components/room/music-float';
import { useSongFeeder } from '@/components/room/my-music';
import { LiveMusicSheet, useRoomMusicPlayer } from '@/components/room/room-music';
import { DjLiveBar, DjLiveSheet } from '@/components/room/dj-live';
import { PhoneSoundBar, usePhoneSoundEnd } from '@/components/room/phone-sound';
import { liveDjsOf, phonesOf, useDjState } from '@/lib/live/dj-live';
import { SeatColorSheet } from '@/components/room/seat-color-sheet';
import { useSeatCouples } from '@/components/room/couple-links';
import { roomSeatColorShown, seatColorName } from '@/data/seat-colors';
import { rawMessage, roomUnmute } from '@/lib/api';
import { showAlert } from '@/lib/alert';
import { checkText, messageRefusal, noteSent, refusalTitle } from '@/lib/contact-filter';
import { checkSwear } from '@/lib/swear-filter';
import { ContactNote } from '@/components/contact-note';
import { animById, getAnimations, isLive, isSentAnim, newAnimRequestId, playRoomAnim, sendAnimation, simulateRemoteSend, subscribeRoom } from '@/lib/animations';
import { loadLooks, lookOf, putLook, useLooks, type Look } from '@/lib/live/looks';
import { onCameraOffOutside, useCamAway } from '@/lib/cam-away-phone';
import { focusCam, useRoomCams } from '@/lib/live/room-cams';
import { giftGather } from '@/lib/gift-batch';
import type { GlobalGift } from '@/lib/global-gift-core';
import { useGlobalGiftLines } from '@/lib/live/global-gift';
import { emptyEntryLine, pushEntry, shiftEntry, type EntryItem, type EntryLine } from '@/lib/entry-queue';
import { birthdayArrivalLine, entranceView, entryEffectDue, entryPlanOf, rankArrivalLine, rankEntryOf, roomEntryFxOf, type RoomEntryFx } from '@/lib/room-entrance';
import { parseTakenWelcome, welcomeLine } from '@/lib/room-welcome';
import { currentLevels } from '@/lib/live/levels-live';
import { hasPerkLive, nobleTiersOf } from '@/lib/levels-live-core';
import { followLine, followedHere } from '@/lib/follow-room';
import { getPk, joinRoomPk, markPkSeen, modeLabel, pkPointsFor, recordGift, reportMismatch, teamOf, usePk } from '@/lib/pk';
import { endedPkFor, pkTicking } from '@/lib/pk-clock';
import { pkResultLine } from '@/lib/pk-result-line';
import {
  KICK_BAN_MIN,
  activeBans,
  answerInvite,
  deriveView,
  enterRoom,
  dropScreen,
  exitRoom,
  forceLeaveSeat,
  freeSeat,
  getRoom,
  inviteToMic,
  isOnline,
  join as joinPresence,
  kick,
  leave as leavePresence,
  leaveSeat,
  newGuest,
  resize as resizeSeats,
  seatBy,
  seedRoom,
  setBlacklist,
  setBoss,
  setConnection,
  setLocks,
  setMicMute,
  setMutedList,
  setRoles,
  setServerBans,
  takeSeat,
  useLatched,
  useRoomLive,
  type InviteStatus,
  type Result,
} from '@/lib/room-presence';
import { kindOf, mergeFeed, type FeedMsg } from '@/lib/chat-feed';
import { blockedFeature, featureOff, remoteConfig, useRemoteConfig } from '@/lib/remote-control';
import { ALL_FEATURES, applyServerStage, applyServerVideo, changeLayout, classicRefusal, layoutById, layoutRefusal, modeById, seedStage, setClassicCapacity, setStageInfo, slotStates, stagePermission, useStages, type PlaybackState, type StageInfo } from '@/lib/room-modes';
import { shareVideo, videoPlayback } from '@/lib/live/room-video';
import { MIC_BLOCK_LABEL, endRoom, getSession, micBlock, micSending, reportRoomState, setLeaving, setMicWant, setPlaybackVolume, setRoomCamera, setRoomSound, useRoomSession, type MicBlock } from '@/lib/room-session';
import { countRoomMinutes } from '@/lib/room-minutes';
import { useUnderWindow } from '@/lib/motion-scope';
import { clearRoomPeople, setRoomPeople } from '@/lib/room-people-now';
import { shareLink } from '@/lib/links';
import { balconyOnly, canInviteFollowers, defaultMicQueue, followerCount, followerInviteWho, knownFollowers, shareFriendIds, roomInviteText, seatAccess } from '@/lib/room-invites';
import { demoJoinMode, membershipOf, roomPeopleCount, type Membership } from '@/lib/room-follow';
import { BUSY_DEVICES, getMedia, leaveRoom, reportRoom, useMedia } from '@/lib/media';
import { errorHaptic, micHaptic, successHaptic, tapHaptic } from '@/lib/haptics';
import { DUET_LATE_MS, DUET_WAIT_MS, STAGE_GAP_MS, duetOf, type Duet, type DuetSignal } from '@/lib/stage-emoji';
import { stickerIdOf, stickerToken } from '@/lib/stickers';
import { hasRankEmoji, isRankEmojiId } from '@/lib/rank-emoji-core';
import { sendRankEmoji } from '@/lib/live/rank-emoji';
import { atTableOf } from '@/lib/live/tables';
import { useApp, type MyRoom } from '@/store';
import { rankOfServer, useMyFrame, useMyRankMicFx, useMyRankLook, useMyRankWave } from '@/components/rank/use-rank-look';
import { playEntryMusic } from '@/components/rank/entry-music';
import { refreshRank, useMyRank } from '@/lib/live/rank';
import { similarity } from '@/lib/similarity';
import { useSteady } from '@/lib/use-steady';
import { roomRow } from '@/lib/tables/room-row';
import { ROW_GAP, STAGE_PAD_TOP, fitGrid, fitLayout, layoutPlan, type FitOpts, type Fitted } from '@/lib/seat-fit';
import { bigShape, cameraShape, fitCameras, isCameraStage, teamShape } from '@/lib/camera-stage';
import { gridPlace, stageTop } from '@/lib/stage-rows';
import { BOSS_SEAT_DEFAULTS, bossLine, bossStep, patronOnSeat, type BossSitting } from '@/lib/patron-seat';
import { RPS, isMovePick, moveArt, moveLine, moveOfPick, moveShuffle, needsMic, sideTarget, throwFlight, type Move, type Rect as MicRect, type Throw } from '@/lib/room-moves';
import { colors, fonts, gradient, semantic, tonedSheet } from '@/theme';
import { MuteBanner, useStopped } from '@/components/sanction-screen';
import { refreshSanctions, showSanction } from '@/lib/sanctions';
import { demoMarkGift, useMarkLines } from '@/lib/live/marks-live';
import { holdMarks } from '@/lib/mark-store';
import { keptAfterLine, parseMarkNote } from '@/lib/profile-marks';
import { SEAT_FX_MAX, type Box } from '@/lib/seat-fx';
import { GlyphIcon } from '@/components/UiIcon';
import { markRoomOpen } from '@/lib/open-chat';
import { afterSheet, useSheetBeside, useSheetState } from '@/lib/sheet-gap';

// Short: the rules are the chat's first line already (ROOM_RULES_NOTICE), the bot doesn't repeat them.
const BOT_TIPS = ['Mikrofona geçmek için boş bir koltuğa dokun.', 'Hediyeler oda seviyesini yükseltir.'];
/** How often the room's bot says a tip: rarely, so the chat stays the people's. */
const BOT_EVERY_MS = 5 * 60_000;
const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
const rollDie = () => 1 + Math.floor(Math.random() * 6);
const msgId = () => String(Date.now() + Math.random());
/** A gift id this phone's catalog doesn't know: the catalog is read again for it at most once a minute. */
const unknownGifts = new Map<string, number>();
const unknownGiftOnce = (id: string) => {
  const at = Date.now();
  if (at - (unknownGifts.get(id) ?? -Infinity) < 60_000) return false;
  unknownGifts.set(id, at);
  return true;
};
const nowMs = () => Date.now();
const isOpen = (c: Combo | null) => !!c;
const stageFree = (s: Stage<StagePlay>) => !s.now && !s.next.length;
/** A server room has no demo three (lib/room-contrib topThreeKey). */
const noTop = () => '';
const reactionKey = () => Date.now() + Math.random();
/** A server room's slow mode: one chat line per 10 seconds for everyone but its staff (server/api/room-rules.mjs). */
const SLOW_MS = 10_000;
/** Own server room: how long after connecting the owner takes mic 1 (the voice server's list drawn first). */
const OWNER_ENTRY_WAIT_MS = 1_500;
/** Room the chat leaves on its right for the sliding shortcut (room-shortcuts, styles.wheelBtn: 54 wide, 10 from the edge). */
const WHEEL_ROOM = 68;
/** The header's small buttons: 44 px tall to the finger, without reaching their neighbours across the 8 px gaps. */
const HEAD_SLOP = { top: 12, bottom: 12, left: 4, right: 4 };
/** The header's name line and the PK / rocket pill line under it (the rocket pill is 20 px tall). */
const TITLE_LINE = 20;
const PILL_LINE = 20;
/** How long they play, for the stage's backlog bound: the gift clips are 5 s; the pop is parts' GiftAnimation. */
const VIDEO_MS = 5_000;
const POP_MS = 2_500;
const sameCombo = (a: ComboSpec, b: ComboSpec) => !!a.lucky === !!b.lucky && a.giftId === b.giftId && a.each === b.each && a.to.join() === b.to.join();
/** Taps on the wheel while its send is on the way wait for it; past this many more, a tap is not kept. */
const COMBO_MORE = 10;
/** Şanslı combo taps one request can carry (server/api/lucky.mjs MAX_TIMES). */
const LUCKY_TIMES_MAX = 50;
/** The most gifts one Şanslı request draws in all, count × taps × people (server/api/lucky.mjs MAX_DRAWS). */
const LUCKY_DRAWS_MAX = 16_000;
/** SimilarClub's own community rules, the first line of the chat on every entry (my screen only): short and plain.
 *  The server's text wins (Canlı ayarlar › Odalar › Odaya girişte SimilarClub uyarısı); this one without an answer. */
const ROOM_RULES_NOTICE = 'Müstehcen, şiddet içeren ve yasa dışı içerik yasak. Görürsen kişinin kartından şikâyet et.';
/** Arrival time of a room event (called from handlers and effects, never while rendering). */
const stamp = () => Date.now();
const QUESTIONS = ['Türkiye\'nin en kalabalık şehri?', 'En sevdiğiniz film hangisi?', 'Yarın etkinlik var mı?', 'Hangi şarkıyı çalalım?', 'Nasıl yönetici olunur?'];
const clock = () => new Date().toTimeString().slice(0, 5);
const pad = (s: (string | null)[], n: number) => (s.length >= n ? s.slice(0, n) : [...s, ...Array<string | null>(n - s.length).fill(null)]);

/** Actions need the server: while offline nothing is sent, charged or changed. */
const offlineBlocked = () => {
  if (isOnline()) return false;
  showAlert('Bağlantı yok', 'Bağlantı gelince tekrar dene. Jeton düşülmedi.');
  return true;
};

// Bots send what the emoji panel's Emoji tab has (the animated faces).
const BOT_REACTIONS = ['duygu-kahkaha', 'duygu-asik', 'duygu-alkis', 'duygu-alev', 'duygu-havali', 'duygu-parti', 'duygu-kalbim', 'duygu-super', 'duygu-afalladim', 'duygu-yerlere-yattim'].map(stickerToken);
/** How long after the room appears my own entrance plays (see the entries' state). */
const MY_ENTRY_DELAY_MS = 1000;
const BOT_ENTRY_FX: EntryFx[] = ['dragon', 'vip'];
const NO_BONDS: RoomBond[] = [];
const NO_COUPLES: SeatCouple[] = [];
/** Someone's entry show in a server room, from their own shop look (lib/room-entrance entryPlanOf); null: none. */
const entryShowOf = (look: Look | undefined, name: string, avatar: string): EntryShow | null => entryShowOfPlan(entryPlanOf(look), name, avatar);
// What another phone may put over its seat: a sticker of a known pack, or a standard emoji an older app's panel had
// (no free text, no unknown art).
const SEAT_EMOJI = new Set(STANDARD_EMOJI.flatMap((g) => g.emojis));
// A sticker the phone knows: the app's own, or one Yönetim › Emojiler added (lib/live/emoji-live).
const seatEmojiOk = (e: string) => {
  const sticker = stickerIdOf(e);
  return sticker ? !!liveSticker(sticker) : SEAT_EMOJI.has(e);
};
/** Lv8 joint entrance banner: both photos, the bond named ("Çift Lv8"); me first when I am one of the two. */
function jointShowOf(b: RoomBond, myAvatar: string): EntryShow {
  const [x, y] = b.b === 'me' ? [b.b, b.a] : [b.a, b.b];
  const face = (uid: string) => (uid === 'me' ? myAvatar : userById(uid).avatar);
  const [, c2] = bondTint(b.kind);
  return {
    name: userById(x).name,
    avatar: face(x),
    partner: { name: userById(y).name, avatar: face(y) },
    fx: 'bond',
    colors: b.kind === 'cift' ? undefined : ['#0E1F4D', c2],
    // İlişki: its Kalp Seviyesi only (nothing when the partners hide it), never the bond's own level.
    badge: b.rel ? (b.heart ? `Kalp Lv${b.heart}` : 'İlişki') : `${BOND_KINDS[b.kind].label} Lv${b.level}`,
  };
}
const BOT_RIDES = COSMETICS.filter((c) => c.kind === 'ride');

/** Short mic-button captions for a mic that is on but not sending (lib/room-session micBlock). */
const HELD_CAPTION: Record<Exclude<MicBlock, null>, string> = {
  not_seated: 'KAPALI',
  sanctioned: 'SUSTURMA',
  members_only: 'ÜYELERE',
  mod_muted: 'SUSTURULDU',
  in_app_call: 'GÖRÜŞMEDE',
  permission: 'İZİN YOK',
  phone_call: 'ARAMADA',
  call_ended: 'ARAMA BİTTİ',
  focus_loss: 'DURAKLADI',
  background: 'DURAKLADI',
  connection: 'BAĞLANTI',
};

/** Reads a server room again and puts its layout and classic mic count (as the server keeps them) on this phone. */
const syncServerStage = (id: string) =>
  refreshServerRoom(id).then((r) => {
    const max = micCapacity(!!r.agency, r.level ?? 1);
    applyServerStage(id, { layoutId: r.layoutId ?? null, classicCapacity: Math.min(r.micCount ?? max, max) });
  });

/**
 * The live room. Rendered once by RoomHost for the session's room and kept mounted while the user is
 * elsewhere in the app (`full` false): the chat, mic, PK and timers keep going, but nothing is drawn,
 * no sheet stays open and no visual-only loop runs. Connection, mic and leaving belong to lib/room-session.
 */
/** Room menu items that only switch something on or off (or leave the room): nothing to come back from. */
const MENU_TOGGLES = new Set(['queue']);

export function LiveRoom({ id, via, full }: { id: string; via?: string; full: boolean }) {
  const isOwn = id === 'yeni';
  // The screen never dims or locks while I'm in a room (owners, 11 Dec 2026: "hiç kapanmaması lazım"); leaving the room
  // lets the phone's own sleep time count again.
  useKeepScreenOn('oda');
  // A room on our server (live mode, lib/live): real people only, no demo bots or demo gifts.
  const real = isLiveRoom(id);
  // While it is on screen, its own news shows no push banner (lib/open-chat quietInApp).
  useEffect(() => (real && full ? markRoomOpen(id) : undefined), [real, full, id]);
  // Server room moderation (lib/live/room-staff): admins, bans and voice mutes as the server keeps them; locked
  // mics, layout, mic count and the mic queue from the LiveKit room's metadata, which only the server writes.
  const staff = useRoomStaff(id, real);
  const roomMeta = useLivePeers(id);
  const liveState = roomMeta.state;
  const app = useApp();
  // Live mode: reporting a real room or person goes to the moderators (components/report-sheet).
  const reporting = useReport();
  const myFrame = useMyFrame();
  const myRankMicFx = useMyRankMicFx();
  const myRankWave = useMyRankWave();
  const { coins, spendCoins, spendBlock, addCoins, receiveDiamonds, bump, vipLevel, svipLevel, nobleTier, blocked, settings, setSetting, equipped, myRoom, updateMyRoom, addRoomXp, agencyId, createTicket, visitRoom, addFanPoints, following, notify, familyId, ownedAgency, conversations, sendMessage, followerInvites, markFollowerInvite } = app;

  const base = isOwn ? null : roomById(id);
  const [, setRoomEdits] = useState(0);
  // Etkinlik Merkezi (server/api/events.mjs): the room's running, coming and recent events; replaces the old
  // activities above in a server room.
  const [centreEvents, setCentreEvents] = useState<RoomEvents | null>(null);
  const hostId = isOwn ? 'me' : base!.hostId;
  const title = isOwn ? myRoom.title : base!.title;
  const cover = isOwn ? myRoom.cover : base!.cover;
  const announcement = isOwn ? myRoom.announcement : base!.announcement;
  const password = isOwn ? '' : (base!.password ?? '');
  // The classic grid's mic count (room settings; a server room: as the server keeps it, none = the level's most);
  // a selected layout (lib/room-modes) replaces it. A server room takes it from the voice room's metadata first:
  // it reaches every phone the moment it changes, while the room read can be older.
  const roomMics = isOwn ? myRoom.micCount : real && liveState ? liveState.micCount : base!.micCount;
  const level = isOwn ? roomLevel(myRoom.xp) : (base!.level ?? 1);
  const agencyRoom = isOwn ? !!agencyId : !!base!.agency;
  const maxMics = micCapacity(agencyRoom, level);
  const theme = isOwn ? myRoom.theme : (base!.theme ?? 'chat');
  const bossOn = isOwn ? myRoom.bossSeat && level >= liveBossMinLevel() : !!base!.bossSeat;
  // Patron koltuğu's mode and numbers: a server room's as the server reads them (server/api/boss-seat.mjs), the
  // demo's own (lib/patron-seat).
  const bossMode = isOwn ? myRoom.bossMode : real ? (base!.bossInfo?.mode ?? base!.rules?.bossMode ?? 'auto') : 'auto';
  const bossCfg = real && base!.bossInfo ? { coins: base!.bossInfo.minCoins, minutes: base!.bossInfo.minutes } : BOSS_SEAT_DEFAULTS;
  const micPermission = isOwn ? myRoom.micPermission : (base!.micPermission ?? 'everyone');
  // The locked mics as the room read has them (read here, as text, so nothing later can touch the room read).
  const readLocks = base?.lockedSeats?.join(',') ?? null;
  // "Mikrofon kuyruğu" (room settings): on = members ask for a mic and the owner/admins approve. A server room:
  // as the server keeps it (the room metadata says it at once, the room read is the fallback).
  const micQueue = isOwn ? myRoom.micQueue : real ? (liveState?.micQueue ?? !!base!.micQueue) : (base!.micQueue ?? defaultMicQueue(base!.roomType));
  // Who waits in a server room's mic queue (local ids, first asked first).
  const serverQueue = useMemo(() => (real ? (liveState?.queue ?? []).map(toLocal) : []), [real, liveState]);
  // A server room's rules (Oda ayarları, Moderasyon), kept on the server and the same on every phone.
  const liveRules = real ? (base!.rules ?? null) : null;
  // "1. koltuk yalnız bana" (lib/crown-seat): a server that sends none kept mic 1 for the owner.
  const ownerSeatOnly = real ? (liveRules?.ownerSeatOnly ?? true) : isOwn ? !!myRoom.ownerSeatOnly : false;
  // Giriş efektleri (the owner's choice, Rütbe şartnamesi §9): all, the banner only (no full-screen clip), none. The
  // demo keeps it on this screen.
  const [demoEntryFx, setDemoEntryFx] = useState<RoomEntryFx>('all');
  const roomEntryFx = real ? roomEntryFxOf(liveRules?.entryEffects) : demoEntryFx;
  // My Rütbe as others see it (badge, name style, entrance).
  const myRankLook = useMyRankLook();
  const functionsBy = isOwn ? myRoom.manageFunctions : (liveRules?.manageFunctions ?? 'admins');
  // What the stage server (lib/room-modes) is told: my room's own choice; a server room's tools are checked here.
  const stageFunctionsBy = isOwn ? myRoom.manageFunctions : 'admins';
  const adminIds = isOwn ? myRoom.adminIds : real ? staff.admins : (base!.adminIds ?? []);
  // What the stage server knows about the room: level, theme, who manages room functions, the classic mic count.
  // Görüntülü mikrofonlar off in Canlı ayarlar: the Video layouts lose their camera seats (Yakında on the cards).
  const videoSeats = useRemoteConfig().videoSeats;
  const stageInfo: StageInfo = useMemo(
    () => ({ level, theme, manageFunctions: stageFunctionsBy, classicCapacity: Math.min(roomMics ?? maxMics, maxMics), classicMax: maxMics, features: videoSeats ? ALL_FEATURES : ALL_FEATURES.filter((f) => f !== 'camera') }),
    [level, theme, stageFunctionsBy, roomMics, maxMics, videoSeats],
  );
  const classicCapacity = stageInfo.classicCapacity;
  const myRole: RoomRole = hostId === 'me' ? 'owner' : adminIds.includes('me') ? 'admin' : 'member';
  const roleOf = (uid: string): RoomRole => (uid === hostId ? 'owner' : adminIds.includes(uid) ? 'admin' : 'member');
  // Ranks (the server checks them, server/api/rooms.mjs): owner 3 > Süper Yönetici 2 > Yönetici 1 > member 0.
  // Nobody acts on their own rank or higher; the Süper Yönetici also edits the name, bulletin and events.
  const superIds = real ? staff.superAdmins : [];
  // DJs (server rooms, server/api/music.mjs): the owner names them; they play music in the room and nothing else.
  const djIds = real ? staff.djs : [];
  // DJ modu (components/room/dj-live, server/api/dj-live.mjs): the owner and the DJs send a mixer live from their mic.
  const mayDj = real && (hostId === 'me' || djIds.includes('me'));
  const rankOf = (uid: string) => (uid === hostId ? 3 : superIds.includes(uid) ? 2 : adminIds.includes(uid) ? 1 : 0);
  // The mark on a staff member's mic (components/room/role-mark), each role its own; a DJ's only without a higher one.
  const staffOf = (uid: string): StaffMark | null => (uid === hostId ? 'owner' : superIds.includes(uid) ? 'super' : adminIds.includes(uid) ? 'admin' : djIds.includes(uid) ? 'dj' : null);
  const myRank = rankOf('me');
  const rankLabel = (uid: string) => ['Üye', 'Yönetici', 'Süper Yönetici', 'Oda sahibi'][rankOf(uid)];
  const canManage = myRole !== 'member';
  // "Oda işlevlerini yönet": music, polls, goals, events can be limited to the owner.
  const canFunctions = myRole === 'owner' || (myRole === 'admin' && functionsBy === 'admins');
  const botOn = real ? !!liveRules?.bot : isOwn ? settings.roomBot : true;
  // Hidden entry is the demo's only: a server room doesn't hide anyone yet, so its note ("others won't see you") would
  // be false there (güncelleme 6; the Rütbe page no longer lists it).
  const invisible = !real && settings.invisibleEntry && GATES.invisibleEntry(nobleTier);
  const roomType = isOwn ? myRoom.roomType : (base!.roomType ?? 'free');
  // Seat locks: saved for my own room; in a server room the server keeps them; in other rooms I moderate they
  // last for this session.
  const [localLocks, setLocalLocks] = useState<number[]>([]);
  // Before the voice connection reads the metadata (or from an older server), the room read has the locks.
  const metaLocks = roomMeta.lockedSeats;
  const liveLocks = useMemo(() => (liveState || readLocks === null ? metaLocks : readLocks.split(',').filter(Boolean).map(Number)), [liveState, readLocks, metaLocks]);
  const lockedSeats = isOwn ? myRoom.lockedSeats : real ? liveLocks : localLocks;
  // Personal effect preferences never change the gift transaction itself.
  // The owner can turn gift effects off for the whole room (my room: here; a server room: on the server, for every phone).
  const roomGiftFx = isOwn ? myRoom.giftEffects : !real || base!.giftEffects !== false;
  const showFx = (price: number) => !settings.effectsOff && settings.giftFx && !settings.reduceMotion && roomGiftFx && (!settings.bigGiftsOnly || price >= 100);
  // Entry banners (mine, a bond pair's, a joiner's): Efekt ayarları › Giriş efektleri.
  const entryOn = !settings.effectsOff && settings.entryFx && roomEntryFx !== 'off';

  // Entry effect from cosmetics (ride/entry) or VIP level.
  const entryInfo = useMemo(() => {
    const tier = vipTier(vipLevel);
    // One taken out of the shop (data/catalog `retired`) plays no more, even while it is still on.
    const worn = cosmeticById(equipped.entry);
    // The team's own (Yönetim › Mağaza) still plays for whoever has it after it left the shelf.
    const entryItem = worn && (!worn.retired || worn.remote?.video) ? worn : undefined;
    const ride = cosmeticById(equipped.ride);
    // My Rütbe's entrance unless I turned it off (Rütbe Ayrıcalıklarım) or the server says it doesn't show.
    const rankTier = myRankLook && !myRankLook.entry ? 0 : nobleTier;
    const noble = nobleInfo(rankTier);
    // One taken out of the shop still brings the plain banner, as on everyone else's phone (lib/room-entrance).
    if (worn?.kind !== 'entry' && !ride && !GATES.entryBanner(svipLevel, rankTier)) return null;
    const who = `${noble ? `${noble.emoji} ${noble.name} ` : ''}${svipLevel ? `VIP ${svipLevel} · ` : ''}${ME.name}`;
    const text = `${entryItem?.emoji ?? '✨'} ${ride ? `${ride.emoji} ${ride.name} ile ` : ''}${who} odaya girdi!`;
    const badge = [noble?.emoji, svipLevel ? `VIP ${svipLevel}` : ''].filter(Boolean).join(' ') || undefined;
    const fx = (entryItem?.fx as EntryFx | undefined) ?? 'vip';
    const clip = entryItem?.remote?.video ? { clip: entryItem.id, plate: entryItem.remote.plate ?? null } : {};
    const show: EntryShow = { name: ME.name, avatar: app.me.avatar, fx, ...clip, ride: ride?.emoji, rideArt: storeArtOf(ride?.id), colors: entryItem ? undefined : (tier?.color ?? gradient), badge };
    return { text, show };
  }, [vipLevel, svipLevel, nobleTier, myRankLook, equipped.entry, equipped.ride, app.me.avatar]);

  // Already in this room (the screen mounted again after Android rebuilt the app's window): no password again.
  const [unlocked, setUnlocked] = useState(() => !password || (getSession().session?.roomId === id && !!getSession().session?.joined));
  // Entering a room while a one-to-one call is live: join as a listener, never on a mic (lib/media).
  const [joinedInCall] = useState(() => !!getMedia().call);
  // Room stage (lib/room-modes): mode, mic layout and the shared YouTube player. Seeded once, like the presence;
  // it is module state, so minimizing the room or opening the Balkon never resets it.
  useState(() => seedStage(id, { layoutId: isOwn ? myRoom.layoutId : base!.layoutId, info: stageInfo }));
  useEffect(() => setStageInfo(id, stageInfo), [id, stageInfo]);
  const stages = useStages();
  const stage = stages.stages[id];
  const layout = layoutById(stage?.layoutId);
  const capacity = layout ? layout.microphoneCapacity : classicCapacity;
  // Room presence (lib/room-presence): who is in the room and on which mic. One model for the mics, the
  // Balkon and every counter. Seeded the first time the room is opened (silent, before the first read).
  useState(() =>
    seedRoom(id, {
      ownerId: hostId,
      adminIds,
      seats: isOwn ? (joinedInCall ? [] : ['me']) : real ? [] : base!.seatUserIds,
      capacity,
      total: isOwn ? 7 : real ? 0 : base!.listeners,
      regulars: real ? [] : USERS.filter((u) => u.id !== hostId).map((u) => u.id).slice(0, isOwn ? 6 : USERS.length),
      blacklist: isOwn ? myRoom.blacklist : [],
    }),
  );
  const { room: live, offline } = useRoomLive(id);
  // A server room's mic invites and poll (lib/live/room-social): the server's, the same on every phone, drawn with
  // the demo's prompt, marks and card.
  const reloadInvites = useServerMicInvites(id, real && unlocked, canManage);
  const serverPoll = useServerPoll(id, real && unlocked);
  // The mic an invite I accepted is putting me on: the server moves me there, and this phone says so as the invite's.
  const acceptedSeat = useRef<number | null>(null);
  const view = useMemo(() => deriveView(live), [live]);
  // Roles come from the presence server (seeded above), so this reads the real role from the first render on.
  const stageDeny = stagePermission(id, 'me');
  const canStage = stageDeny === null;
  const [layoutsOpen, setLayoutsOpen] = useState(false);
  // "Konuşma sesi" (Efektler ve ses): how loud the others play on this phone. "Oda sesi" (on or off) is kept
  // by the session (lib/room-session soundOff) for this visit: every entry opens with it on.
  useEffect(() => setPlaybackVolume(settings.voiceVolume), [settings.voiceVolume]);
  // My own room keeps its layout across app restarts (saved with the room settings).
  const stageLayoutId = stage?.layoutId ?? null;
  useEffect(() => {
    if (isOwn && stageLayoutId !== myRoom.layoutId) updateMyRoom({ layoutId: stageLayoutId });
  }, [isOwn, stageLayoutId, myRoom.layoutId, updateMyRoom]);
  // A server room's level, mics and layout live on the server: read once on entry and again whenever the server
  // says they changed (the owner or an admin picked a layout, a gift raised the level), so every phone matches.
  useEffect(() => {
    if (!real) return;
    const sync = () => {
      api.eventsOfRoom(id).then(setCentreEvents, () => {});
      return syncServerStage(id)
        .then(() => setRoomEdits((n) => n + 1))
        .catch(() => {});
    };
    sync();
    // A lost packet can't leave a phone behind for long: read again every minute too.
    const stop = everyWhileActive(sync, 60_000);
    const off = onServerRoom(id, sync);
    return () => (stop(), off());
  }, [id, real]);
  // The voice room's metadata (the server writes it on every change; it arrives the moment it changes and on
  // joining) also carries the layout and mic count: every phone switches at once, without reading the room.
  const metaLayout = liveState?.layoutId ?? null;
  const metaMics = liveState?.micCount ?? null;
  useEffect(() => {
    if (!real || !liveState) return;
    applyServerStage(id, { layoutId: metaLayout, classicCapacity: Math.min(metaMics ?? maxMics, maxMics) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, real, !!liveState, metaLayout, metaMics, maxMics]);
  // The shared YouTube screen of a server room (lib/live/room-video): the server's video, from the metadata, on every
  // phone. My own change goes to the server; refused, the screen goes back to what the server has.
  const metaVideo = real ? (liveState?.video ?? null) : null;
  // The empty mics' color the owner bought for the room (Koltuk rengi); null: the default (silver). While the voice
  // room's state is read again (joining, a dropped connection coming back) the last one seen, not a flash of silver.
  const seatColor = real ? roomSeatColorShown(id, liveState?.seatColor) : null;
  const metaVideoKey = metaVideo ? `${metaVideo.videoId}:${metaVideo.status}:${metaVideo.position}:${metaVideo.updatedAt}` : 'none';
  useEffect(() => {
    if (real && liveState) applyServerVideo(id, metaVideo && videoPlayback(metaVideo), metaVideoKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, real, !!liveState, metaVideoKey]);
  const shareScreen = (p: PlaybackState | null) =>
    shareVideo(id, p).catch((e) => {
      showAlert(refusalTitle(e, 'Yapılamadı'), errorText(e));
      applyServerVideo(id, metaVideo && videoPlayback(metaVideo), `${metaVideoKey}:${Date.now()}`);
    });
  const seats = live.seats;
  const mutedUsers = useMemo(() => new Set(live.micMuted), [live.micMuted]);
  // People who can't be in the room right now (running kick ban or blacklist); expired bans don't count.
  const kicked = new Set(activeBans(live));
  // The mic is the session's (lib/room-session): what the user asked for, and whether audio really goes out.
  const sessionNow = useRoomSession().session;
  const session = sessionNow?.roomId === id ? sessionNow : null;
  const micOn = session?.micWant ?? false;
  const setMicOn = (v: boolean | ((m: boolean) => boolean)) => setMicWant(typeof v === 'function' ? v(getSession().session?.micWant ?? false) : v);
  const sending = micSending(session);
  const block = micOn ? micBlock(session) : null;
  // Mutes from the server (lib/sanctions): a server room only; the voice token already enforces them.
  const textStopped = useStopped('room_text', id);
  const voiceStopped = useStopped('room_voice', id);
  const chatMuted = real ? textStopped : null;
  const voiceMuted = real ? voiceStopped : null;
  const sanctionMic = session?.sanctionMuted ?? false;
  const sanctionChat = session?.sanctionChat ?? false;
  // The connection's own word counts too, before the list has loaded.
  const chatBlocked = !!chatMuted || (real && sanctionChat);
  // Ask the server again when the room opens and whenever it changes what this connection may do.
  useEffect(() => {
    if (real) void refreshSanctions().catch(() => {});
  }, [real, id, sanctionMic, sanctionChat]);
  // A voice mute turns my mic off on this phone too, not only through the voice server's permission.
  useEffect(() => {
    if (voiceMuted && getSession().session?.micWant) setMicWant(false);
  }, [voiceMuted]);
  // Visual-only work (talk indicators, seat reactions, effects) runs only while the room is on screen.
  const visible = full && session?.appState !== 'background';
  // Read by the room's timers, which outlive a single render.
  const visibleRef = useRef(visible);
  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);
  // The room has closed: what its timers and reads started (an arrival's line, entrance and tune) has nothing to do.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  // Room camera. Only on a video seat of the layout: on when I take one, off when I leave it or a one-to-one
  // call takes the devices; I can still switch it off from my own seat's menu.
  const [camOn, setCamOn] = useState(false);
  /** My camera looks at my face (else the phone's back one). */
  const [camFront, setCamFront] = useState(true);
  const flipCam = useSteady(() => setCamFront((f) => !f));
  /** Whose camera this phone enlarged. */
  const [bigCam, setBigCam] = useState<string | null>(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const inboxUnread = useInboxUnread();
  // Who is talking: each seat follows its own person, so talking never draws the whole room again (lib/live/talkers).
  const [talkers] = useState(() => newTalkers(appAway, onAppChange));
  // Entry banners on screen, one at a time (lib/entry-queue): mine when I come in, then the entrances I see while I'm
  // here, each with the entering person's own look (or a bonded pair's joint banner), never mine.
  const [entries, setEntries] = useState<EntryLine<EntryShow>>(() => emptyEntryLine());
  // My own entrance plays once the room has settled on the screen: its first second is the busiest (the stage, the
  // voice connection, the people's looks), and an entry video started then froze the opening and showed up halfway.
  useEffect(() => {
    if (invisible || !entryOn || !entryInfo) return;
    const show = entryInfo.show;
    // Minimized or sent to the background in that second: none kept for the way back, as with queueEntry.
    const t = setTimeout(() => {
      if (visibleRef.current) setEntries((l) => pushEntry(l, { id: 'mine', who: ['me'], show }));
    }, MY_ENTRY_DELAY_MS);
    return () => clearTimeout(t);
    // Once, as I come in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Minimized or in the background the room shows no entrances: one kept then would play on the way back, long after
  // the arrival, and an entry's video (Ejderha) would hold the room's gift effects behind it.
  const queueEntry = (item: EntryItem<EntryShow>) => {
    if (visibleRef.current) setEntries((l) => pushEntry(l, item));
  };
  // When each person came in (a server room: the voice server's clock; the demo: this phone's), for the joint entrance.
  // A mutable map kept in state (never replaced), filled by the join handlers.
  const [arrivals] = useState(() => new Map<string, number>());
  // When each person's entry effect last showed on my phone (this visit), for the once-a-minute rule.
  const [entryShownAt] = useState(() => new Map<string, number>());
  // When each person's Rütbe entry tune last played here (this visit), for its own wait (a look's musicWait).
  const [musicPlayedAt] = useState(() => new Map<string, number>());
  const [openedAt] = useState(() => Date.now());
  // Not a state of the room: a line that comes in draws only the chat (components/room/room-air).
  // Gifts from the other phones, a send to many people put back together (lib/gift-batch; drawn after showGift below).
  const [gather] = useState(giftGather);
  useEffect(() => () => gather.clear(), [gather]);
  const [feed] = useState(() => newCell<ChatMsg[]>([
    // Every entry, on my own screen only: the community rules first.
    { id: 'w', system: true, notice: true, text: remoteConfig().roomRules ?? ROOM_RULES_NOTICE },
    ...(announcement ? [{ id: 'ann', system: true, text: `📢 ${announcement}` }] : []),
    ...(botOn ? [{ id: 'bot0', bot: true, text: `Merhaba ${ME.name}! ${BOT_TIPS[0]}` }] : []),
    ...(entryInfo && !invisible ? [{ id: 'vip', system: true, text: entryInfo.text }] : []),
    ...(joinedInCall ? [{ id: 'incall', system: true, text: '📞 Görüşmedesin: odada dinleyicisin.' }] : []),
    // Arrived by following someone from a profile / agency / tribe chat.
    ...(via && !invisible ? [{ id: 'via', system: true, text: `👣 ${followLine(ME.name, userById(via).name)}` }] : []),
    ...(invisible ? [{ id: 'inv', system: true, text: '👻 Gizli girdin; seni yalnız moderasyon görür.' }] : []),
  ]));
  // Rütbe: Özel oda karşılama mesajı (lib/room-welcome): asked once as I come in; the server says whether there is one
  // for me now (it shows each person once in a while), with my name in it. A system line on my own screen only.
  useEffect(() => {
    if (!real) return;
    let on = true;
    api
      .takeRoomWelcome(id)
      .then((x) => {
        const w = parseTakenWelcome(x);
        if (on && w) feed.set((l) => (l.some((m) => m.id === 'welcome') ? l : [...l, { id: 'welcome', system: true, text: welcomeLine(w) }]));
      })
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [real, id, feed]);
  // Not a state of the room: a letter typed draws only the field and what follows it (components/room/chat-draft).
  const [draft] = useState(newDraft);
  // Why the line in the input did not go out (contact details, lib/contact-filter); cleared when it is edited.
  const [chatRefused, setChatRefused] = useState<string | null>(null);
  const editDraft = (next: string | ((d: string) => string)) => {
    draft.set(next);
    setChatRefused(null);
  };
  const [emojiOpen, setEmojiOpen] = useState(false);
  // Kept: the chat (memoised) takes it while the panel is open.
  const closeEmoji = useCallback(() => setEmojiOpen(false), []);
  // Typing in the room chat: the keyboard is up for this field (not for a sheet's field over the room). The room is
  // two parts (lib/room-split): the keyboard takes its room from the chat alone, whose last lines stay in sight between
  // the Balkon bar and the field; the header, the mics and the Balkon bar don't move.
  const [inputFocused, setInputFocused] = useState(false);
  const keyboardUp = useKeyboardOpen();
  const typing = keyboardUp && inputFocused;
  // The keyboard came up for this field: the controls stay over it until it has gone (the field may lose its focus
  // first, as when the emoji panel takes the keyboard's place). A sheet's keyboard leaves the room as it is.
  const [ownKeyboard, setOwnKeyboard] = useState(false);
  if (typing && !ownKeyboard) setOwnKeyboard(true);
  if (!keyboardUp && ownKeyboard) setOwnKeyboard(false);
  // The room measured with no keyboard up (lib/room-split): its height between the status and navigation bars, the
  // header, the controls under the chat, and the Balkon line inside the stage part. The mics are sized from these and
  // a sheet over the room rises at most to the line (lib/sheet-space).
  const insets = useSafeAreaInsets();
  const [roomH, setRoomH] = useState(0);
  const [headerH, setHeaderH] = useState(0);
  const [controlsH, setControlsH] = useState(0);
  const [balkonLine, setBalkonLine] = useState(0);
  // The notes over the controls (a mute, a refused line, @ names): what floats over the chat's corner stays above them.
  const [notesH, setNotesH] = useState(0);
  const sheetRoom = sheetSpace(roomH, insets.bottom, headerH, balkonLine);
  // Seat emoji reactions currently playing, by user id.
  const [reactions] = useState(() => newCell<Record<string, SeatReactionData>>({}));
  // The first row of mics as a full-screen table shows it (components/tables/screen MicRow).
  const [tableMics] = useState(() => newCell<ReactNode>(null));
  // The room's emoji panel while it is open inside that window.
  const [tableEmoji] = useState(() => newCell<ReactNode>(null));
  const [giftOpen, setGiftOpen] = useState(false);
  const [giftTo, setGiftTo] = useState<string | null>(null);
  // The stage (lib/fx-queue): gift videos, big gift shows, the other gifts' pop and full-screen Hareketli take the
  // middle of the screen one at a time, in the order they came, each to its end; mine wait in the same line.
  const [fxStage] = useState(() => newCell<Stage<StagePlay>>(emptyStage()));
  // An entry's full-screen video holds the stage while it plays (set with the entry below; read by these handlers).
  const entryVideoOn = useRef(false);
  const pushFx = (cue: Omit<Cue<StagePlay>, 'key' | 'last'>) => {
    const next = { ...cue, key: `fx-${msgId()}`, last: nowMs() };
    const held = entryVideoOn.current;
    fxStage.set((s) => addCue(s, next, held));
  };
  const endFx = (key: string) => {
    const t = nowMs();
    const held = entryVideoOn.current;
    fxStage.set((s) => endCue(s, key, t, held));
  };
  /** The big effect for a gift (`from` sent `count` to each of `toIds`): its banner says who sent it to whom. */
  const playGiftFx = (gift: Gift, from: string, toIds: string[], count: number) => {
    const media = giftVideoOf(gift.id);
    const show = giftShowOf(gift.id);
    pushFx({
      from,
      what: gift.id,
      to: Object.fromEntries(toIds.map((u) => [u, count])),
      each: count,
      price: gift.price,
      ms: media ? VIDEO_MS + (media.open?.ms ?? 0) : (show?.durationMs ?? POP_MS),
      small: !media && !show,
      payload: media ? { kind: 'video', gift, media } : show ? { kind: 'show', gift, show } : { kind: 'pop', gift },
    });
  };
  // Şanslı hediyelerin şeritleri (components/room/lucky-banner, the owners' sample videos): a strip shows at a send's
  // first gift and counts every later one of the same person, gift and recipients; it leaves once they stop.
  const [luckyStrips] = useState(() => newCell<LuckyStrip[]>([]));
  // Who is still sending: person|gift|recipients → the strip's key, its total so far and its leave timer.
  const stripsLive = useRef(new Map<string, { key: string; count: number; timer: ReturnType<typeof setTimeout> }>());
  const stripSeq = useRef(0);
  useEffect(() => {
    const live = stripsLive.current;
    return () => live.forEach((w) => clearTimeout(w.timer));
  }, []);
  /**
   * A Şanslı package's own video (panel › Şanslı hediye, the catalog's lucky=1 clips) on the stage, in line with the
   * gifts; true when there is one on the phone to play. None: the flight and the strip show the send.
   */
  const playLuckyFx = (gift: Gift, from: string, toIds: string[], count: number) => {
    const media = giftVideoOf(gift.id);
    if (!media) return false;
    pushFx({ from, what: gift.id, to: Object.fromEntries(toIds.map((u) => [u, count])), each: count, price: gift.price, ms: media.ms || VIDEO_MS, payload: { kind: 'video', gift, media } });
    return true;
  };
  /**
   * A global gift sent in another room (lib/live/global-gift): the same effect here, without sound. It waits in the same
   * line, never joins this room's own sends, and is the first dropped when the line is long (its value counts as 0).
   */
  const playAwayGift = (g: GlobalGift, again = true) => {
    if (!visibleRef.current || g.from.id === myServerId()) return;
    const gift = giftById(g.gift.id);
    if (!gift) {
      if (again && unknownGiftOnce(g.gift.id)) void refreshLiveCatalog().then(() => awayGift.current(g, false));
      return;
    }
    if (!showFx(gift.price)) return;
    const media = giftVideoOf(gift.id);
    const show = giftShowOf(gift.id);
    const away = { from: g.from.name, to: g.to.name };
    pushFx({
      from: g.from.id ?? 'global',
      what: `global:${g.id}`,
      to: { [g.to.id ?? 'global']: g.count },
      each: g.count,
      price: 0,
      ms: media ? VIDEO_MS + (media.open?.ms ?? 0) : (show?.durationMs ?? POP_MS),
      payload: media ? { kind: 'video', gift, media, away } : show ? { kind: 'show', gift, show, away } : { kind: 'pop', gift, away },
    });
  };
  // The latest one, for a catalog answer that comes after a few renders.
  const awayGift = useRef(playAwayGift);
  useEffect(() => {
    awayGift.current = playAwayGift;
  });
  /**
   * A full-screen Hareketli (fx/anim-layer) waits in the same line as the gifts (not one due after the room went away).
   * Not with effects off or "Animasyonları azalt" (one already on its way when it was turned on). The picture on the
   * sender's mic doesn't hang on this: it shows while "Koltuk tepkileri" is on, still only with "Animasyonları azalt".
   */
  const playAnimFx = ({ anim, origin, from }: FullscreenAnim) => {
    if (!visibleRef.current || settings.effectsOff || settings.reduceMotion) return;
    pushFx({ from, what: anim.animation_id, to: { [ROOM]: 1 }, each: 1, price: anim.coin_price, ms: anim.duration_ms, payload: { kind: 'anim', anim, origin } });
  };
  /**
   * The Oda roketi's launch and winners (lib/rocket-stage, Güncelleme 7 madde 5b): in the same line, after the gift on
   * screen and the ones waiting; the gifts after it wait for it. Not while the room is minimized, nor with effects off.
   */
  const playRocketFx = (news: RocketNews) => {
    if (!visibleRef.current || settings.effectsOff) return;
    const at = nowMs();
    const held = entryVideoOn.current;
    const key = `fx-${msgId()}`;
    fxStage.set((s) => stageRocket(s, news, { at, held, key }, (r) => r, (p) => (p.kind === 'rocket' ? p : null)));
  };
  // The repeat wheel (components/room/gift-combo): after a send from the gift sheet, the same gift to the same people
  // with the same count, one tap per repeat (×1, ×2, ×3 …).
  const [combo] = useState(() => newCell<Combo | null>(null));
  const comboOpen = useCell(combo, isOpen);
  const bigFx = useCell(fxStage, bigFxOn);
  // Gifts flying to seats: seat avatar views by user id, measured when a gift is sent.
  // A mutable map kept in state (never replaced), so ref callbacks can fill it during commit.
  const [seatViews] = useState(() => new Map<string, HostInstance>());
  const [seatSlots] = useState(() => new Map<number, HostInstance>());
  // One function per seat and person, kept: a seat's props stay the same from draw to draw (parts Seat).
  const [seatRefs] = useState(() => new Map<string, { uid: string | null; ref: (v: HostInstance | null) => void }>());
  // The same for the first row over an open table (lib/tables/room-row): while it shows, those mics are there.
  const [rowViews] = useState(() => new Map<string, HostInstance>());
  const [rowSlots] = useState(() => new Map<number, HostInstance>());
  const viewOf = (uid: string) => rowViews.get(uid) ?? seatViews.get(uid);
  const seatAnchor = (uid: string | null, index: number, row = false) => {
    const key = `${row ? 'r' : ''}${index}`;
    const [slots, views] = row ? [rowSlots, rowViews] : [seatSlots, seatViews];
    const had = seatRefs.get(key);
    if (had && had.uid === uid) return had.ref;
    const ref = (v: HostInstance | null) => {
      if (v) slots.set(index, v);
      else slots.delete(index);
      if (!uid) return;
      if (v) views.set(uid, v);
      else views.delete(uid);
    };
    seatRefs.set(key, { uid, ref });
    return ref;
  };
  const [flights] = useState(() => newCell<Flight[]>([]));
  // The show in the middle before a send's copies fly to the seats (components/fx/gift-flight GiftBursts).
  const [bursts] = useState(() => newCell<Burst[]>([]));
  const burstSeq = useRef(0);
  const win = useWindowDimensions();
  const listeners = view.total;
  const [peak, setPeak] = useState(view.total);
  if (view.total > peak) setPeak(view.total);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const beautyOffered = useBeautyOffered();
  const [beautyOpen, setBeautyOpen] = useState(false);
  const [seatMenu, setSeatMenu] = useState<{ anchor: Rect; title: string; items: SeatMenuItem[] } | null>(null);
  // The person card (components/room/person-card): someone tapped on a mic, on the balcony list or in the chat.
  // `manage`: room staff's actions on them (the seat menu), when there are any.
  const [person, setPerson] = useState<{ uid: string; note?: string; manage?: () => void } | null>(null);
  const openPerson = useCallback((uid: string) => {
    if (uid !== 'me') setPerson({ uid });
  }, [setPerson]);
  const [moving, setMoving] = useState<string | null>(null);
  // The Oda roketi shortcut (owners, 25 Nov 2026): over the chat's right side while the room's rocket is on; it steps
  // aside while the emoji panel, the keyboard or a refusal note is up.
  const [inviteSeat, setInviteSeat] = useState<number | null>(null);
  const [msgFilter, setMsgFilter] = useState({ joins: true, gifts: true, bot: true });
  // Each panel is its own sheet: on iPhone one closes before the next opens (lib/sheet-gap).
  const [panel, setPanel] = useSheetState<'menu' | 'msgSettings' | 'info' | 'settings' | 'quick' | 'music' | 'contrib' | 'requests' | 'poll' | 'goal' | 'events' | 'qa' | 'effects' | 'mod' | 'invite' | 'results' | 'session' | 'seatColor' | 'rocket' | 'dj' | 'dance' | 'phone'>();
  // Beside the panels, each a modal window of its own: on iPhone one opens only after the other has closed (lib/sheet-gap).
  const [sheet, setSheet, dropSheet, sheetWaiting] = useSheetBeside<{ title: string; options: SheetOption[] }>(panel);
  const [poll, setPoll] = useState<Poll | null>(null);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [events, setEvents] = useState<RoomEvent[]>(() =>
    roomType === 'event' ? [{ id: 'ev0', title: 'Doğruluk mu Cesaret mi', desc: 'Haftalık oyun gecesi', when: 'Bugün 22:00', type: 'Oyun', by: hostId, going: false, reminder: false, attendees: 37, cancelled: false }] : [],
  );
  const [questions, setQuestions] = useState<Question[]>([]);
  const loadEvents = () => {
    if (real) api.eventsOfRoom(id).then(setCentreEvents, () => {});
  };
  // A server room's events are Etkinlik Merkezi's (centreEvents); the old activities stay for the demo rooms.
  const shownEvents: RoomEvent[] = real ? [] : events;
  // In the room while its event runs: I count as come (the server checks I am in the voice room).
  // While it runs, its theme dresses the mics and the chat in this room only (data/event-dress): nothing is saved.
  const eventDress = real ? eventDressId(centreEvents?.running?.theme) : undefined;
  const runningEventId = real && full ? (centreEvents?.running?.id ?? null) : null;
  useEffect(() => {
    if (runningEventId !== null) api.eventHere(runningEventId).catch(() => {});
  }, [runningEventId]);
  const [modLog, setModLog] = useState<ModLog[]>([]);
  const [slowMode, setSlowMode] = useState(false);
  const [words, setWords] = useState<string[]>(['spam', 'reklam']);
  const [bans, setBans] = useState<{ userId: string; until: string }[]>([]);
  // Friends I sent the room to during this visit (Paylaş).
  const [sharedTo, setSharedTo] = useState<Set<string>>(() => new Set());
  const [localQueuePos, setMyQueuePos] = useState<number | null>(null);
  // A server room: my place in its mic queue as the server keeps it (null = not waiting).
  const myQueuePos = real ? (serverQueue.includes('me') ? serverQueue.indexOf('me') : null) : localQueuePos;
  const [giftResults, setGiftResults] = useState<{ rows: { userId: string; ok: boolean }[]; reason: string | null }>({ rows: [], reason: null });
  const [musicRequests, setMusicRequests] = useState<{ track: Track; by: string }[]>([]);
  // PK (lib/pk is the PK server: clock, score and result live there). While the connection is down the
  // room keeps showing the last PK state it received, like the presence data.
  const pkStore = useLatched(usePk(), offline);
  const pk = pkStore.sessions.find((x) => ['invite', 'prep', 'active'].includes(x.status) && (x.roomId === id || x.opponentRoomId === id)) ?? null;
  const lastPk = pkStore.sessions.find((x) => x.roomId === id || x.opponentRoomId === id);
  // The PKs this visit saw running: only their end is shown here (lib/pk-clock endedPkFor). Leaving the room unmounts
  // it, so a PK that ends while someone is away is never shown to them.
  const [watchedPks, setWatchedPks] = useState<ReadonlySet<string>>(() => new Set());
  if (pk && !watchedPks.has(pk.id)) setWatchedPks(new Set([...watchedPks, pk.id]));
  const [pkSetup, setPkSetup] = useState(false);
  // Something opened from the room menu (a panel, a list) goes back to the menu when it is closed
  // (back, X or a tap outside), not straight to the room. The same for a sheet opened from the room settings or
  // the room card, at any depth: card → settings → Moderasyon goes back to the settings, then to the card. A stack:
  // each opener pushes where to return, each close pops one; cleared once nothing is open.
  const menuReturn = useRef<('menu' | 'settings' | 'info')[]>([]);
  const backToMenu = () => {
    const to = menuReturn.current.pop();
    if (!to) return;
    setPanel(to);
  };
  const closePanel = () => (menuReturn.current.length ? backToMenu() : setPanel(null));
  useEffect(() => {
    if (panel === null && !layoutsOpen && !peopleOpen && !pkSetup && !sheet && !sheetWaiting()) menuReturn.current = [];
  }, [panel, layoutsOpen, peopleOpen, pkSetup, sheet, sheetWaiting]);
  // The way back is taken at once and followed when the sheet has gone (iPhone, lib/sheet-gap useSheetBeside).
  const closeSheet = () => {
    const to = menuReturn.current.pop();
    dropSheet(to && (() => setPanel(to)));
  };
  // A menu, card or settings item that opens another screen (Günlük görev, Hemen Tanış, Süsler, a profile): back on
  // the room, the sheet it was opened from opens again (kept when the room leaves the screen, used when it returns).
  const [reopenOnReturn, setReopenOnReturn] = useState<null | 'menu' | 'settings' | 'info'>(null);
  const teamPk = pk?.kind === 'room' && pk.mode === 'team' && pk.status !== 'invite' ? pk : null;
  // Normal PK has no board over the mics: a small timer pill in the header (components/room/pk SoloPkPill).
  const soloPk = pk?.kind === 'room' && pk.mode === 'solo' ? pk : null;
  const teamColorOf = (uid: string | null) => (uid && teamPk ? teamOf(teamPk, uid)?.color : undefined);
  // Mic 1 is the owner's crowned seat, except where the stage draws it as a plain mic (a team PK, or a layout with
  // no host slot: team rooms, Düğün). There anyone takes it like any other mic.
  const hostSeat = !teamPk && (!layout || layout.layoutSchema.slots.some((x) => x.index === 0 && x.host));
  // The crowned mic kept for the owner ("1. koltuk yalnız bana"); else it is anyone's, the owner first (lib/crown-seat).
  const crownKept = hostSeat && ownerSeatOnly;
  /**
   * PK points under a seat, only for people in the PK: team members in Takım PK, everyone on a mic in Normal /
   * cross PK. A server room's Normal PK scores the people in it (server/api/pk.mjs): those it started with and
   * everyone who took a mic since, whose phones join it at once (lib/live/pk useRoomPkJoin). Until then the seat
   * shows no count instead of a 0 that doesn't move.
   */
  const pkPointsOf = (uid: string | null) => {
    if (!uid || !pk || pk.status === 'invite') return undefined;
    if (teamPk) return teamOf(teamPk, uid) ? pkPointsFor(pk, id, uid) : undefined;
    if (real && pk.kind === 'room' && pk.mode === 'solo' && !pk.participants.includes(uid)) return undefined;
    return pkPointsFor(pk, id, uid);
  };
  // Profiles opened from the PK end screens: the room minimizes while away and shows them again on return.
  const openProfileFromPk = (uid: string) => router.push(`/kullanici/${uid}`);
  // Gifts score in a PK only through the PK server, once per transaction id. In a server room the server scored
  // the gift when it was paid (server/api/pk.mjs): read the new score.
  const scorePk = (txId: string, senderId: string, recipientId: string, giftId: string, coins: number) => {
    if (real) {
      if (pk) refreshRoomPkSoon(id);
      return null;
    }
    const r = recordGift(id, txId, senderId, recipientId, giftId, coins);
    if (!r.ok && !r.duplicate && pk?.status === 'active' && r.reason.includes('aktif değil')) reportMismatch(txId, 'Hediye alındı ama PK puanı yazılamadı');
    return r;
  };
  // This visit's gifts: the coins each person sent (`sent`) and the gifts, newest first (`log`). Cells, read by what
  // shows them (the top bar's demo three, the room card and the Katkı sıralaması while open, the hooks that read the
  // server's lists again after a gift): a gift, mine or one another phone announced, doesn't draw the whole room.
  // Boss-seat rooms start with an existing top gifter so the seat can be competed for.
  const [gifts] = useState(() => {
    const rival = isOwn || real || !base!.bossSeat ? undefined : USERS.find((u) => u.id !== hostId && !base!.seatUserIds.includes(u.id));
    return { sent: newCell<Record<string, number>>(rival ? { [rival.id]: 30_000 } : {}), log: newCell<GiftLogRow[]>([]) };
  });
  // The demo's Patron koltuğu, by the server's rule (lib/patron-seat bossStep): that gifter sits on it for a while,
  // so it can be taken. A server room's holder is the server's.
  const [demoBoss, setDemoBoss] = useState<BossSitting | null>(() => {
    const first = gifts.sent.get();
    const rival = Object.keys(first)[0];
    const now = Date.now();
    return rival ? { holder: rival, since: now - 60_000, until: now + 7 * 60_000, spent: first[rival] } : null;
  });
  const [bossSheet, setBossSheet] = useState(false);
  const [membership, setMembership] = useState<Membership>(isOwn ? 'owner' : 'none');
  const [memberApps, setMemberApps] = useState<string[]>(() => (isOwn ? ['u2', 'u9', 'u11'] : []));
  // The demo's application to a sample room, accepted a moment later unless it is taken back first.
  const demoApproval = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A server room's members (server/api/rooms.mjs): read when the room opens and again after each change.
  const [serverMembers, setServerMembers] = useState<{ ids: string[]; total: number; joined: number; canManage: boolean } | null>(null);
  // The room owner's family (their profile: server/api families.mjs familyOf), read when the room card opens.
  const [ownerFamily, setOwnerFamily] = useState<{ id: string; name: string } | null>(null);
  const hostServerId = real ? toServer(hostId) : null;
  const infoOpen = panel === 'info';
  // Oda Sahibi Merkezi of a server room I own: the server's numbers, read while the card is open.
  const ownerStats = useOwnerStats(id, real && hostId === 'me' && infoOpen);
  useEffect(() => {
    if (!infoOpen || !hostServerId) return;
    let on = true;
    api.userProfile(hostServerId).then(
      (p) => on && setOwnerFamily(p.family ? { id: p.family.id, name: p.family.name } : null),
      () => undefined,
    );
    return () => {
      on = false;
    };
  }, [infoOpen, hostServerId]);
  const loadMembers = useCallback(() => {
    if (!real) return;
    api.roomMembers(id).then(
      (r) => {
        r.members.forEach((m) => rememberUser(m));
        r.pending.forEach((m) => rememberUser(m));
        setServerMembers({ ids: r.members.map((m) => toLocal(m.id)), total: r.total, joined: r.joined ?? r.total, canManage: r.canManage });
        setMemberApps(r.pending.map((m) => toLocal(m.id)));
        setMembership(membershipOf(r.mine));
      },
      () => {},
    );
  }, [real, id]);
  useEffect(() => loadMembers(), [loadMembers]);
  const [minutes, setMinutes] = useState(0);
  const [requests, setRequests] = useState<string[]>([]);
  // Room music on this phone: on/off and how loud (a server room plays its music here, components/room/room-music).
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [musicVolume, setMusicVolume] = useState(0.65);
  const [music, setMusic] = useState<MusicState>(() => {
    const t = MUSIC_CATALOG.find((m) => m.id === base?.track);
    return { queue: t ? [t, ...MUSIC_CATALOG.filter((m) => m.id !== t.id).slice(0, 2)] : [], playing: !!t, position: 0 };
  });
  const xpRef = useRef(myRoom.xp);

  const allSeats = pad(seats, capacity);
  // A server room: the server names the holder (boss-seat.mjs), so every phone shows the same; the demo keeps its own.
  const bossHolder = real ? (bossOn && base!.bossId ? toLocal(base!.bossId) : null) : bossOn && demoBoss && !kicked.has(demoBoss.holder) ? demoBoss.holder : null;
  // One person, one place: the holder is drawn on the Patron seat only while in the room and on no numbered mic.
  // On a numbered mic they are drawn there and the Patron seat waits empty for them (a tap takes them back).
  const bossId = patronOnSeat(bossHolder, allSeats, live.members);
  // The boss seat is a speaking seat: the presence server counts its holder as on a mic (PK, lists, counts).
  useEffect(() => setBoss(id, bossId), [id, bossId]);
  const mySeat = allSeats.indexOf('me');
  // Who is live as DJ now, by the `dj` attribute, only people the room lets (a phone can write its own attribute).
  const djMe = useDjState();
  const liveDjNames = real ? liveDjsOf(roomMeta.peers, (identity) => toLocal(identity) === hostId || djIds.includes(toLocal(identity))).map((p) => p.name) : [];
  // Whose phone's sound the room hears now (Telefon sesi): the people who may play music here.
  const phoneNames = real ? phonesOf(roomMeta.peers, (identity) => rankOf(toLocal(identity)) > 0 || djIds.includes(toLocal(identity))).map((p) => p.name) : [];
  const amSeated = mySeat >= 0 || bossId === 'me';
  // Landing on a mic (by myself, by an invite, moved by the staff): one firm tick, so it is felt as well as seen.
  const wasSeated = useRef(amSeated);
  useEffect(() => {
    if (amSeated && !wasSeated.current) micHaptic();
    wasSeated.current = amSeated;
  }, [amSeated]);
  const seatedOthers = allSeats.filter((s): s is string => !!s && s !== 'me');
  // "%82 benzer" for everyone else on a mic: the seat menu title and what a screen reader says on their seat
  // (a handful of small set lookups, cheap enough to redo each render). Not in a server room: the server keeps
  // no interests, so everyone would get about the same score.
  const simScores = new Map(real ? [] : seatedOthers.map((u) => [u, similarity(app.me, userById(u)).score]));

  // --- Mic/camera arbitration with one-to-one calls (Hemen Tanış spec §3–4, lib/media) -----------------
  const media = useMedia();
  const callActive = !!media.call;
  // "Oda sesi" off: nothing the room plays is heard here (voices, music, the shared screen, effects).
  const soundOff = !!session?.soundOff;
  // Nor during an outside call or a voice message (lib/room-session phoneCall, audioFocus); the button and the setting go on showing "Oda sesi" itself.
  const quiet = soundOff || session?.interruption === 'phone_call' || session?.interruption === 'focus_loss';
  // The video gifts and entries play their sound unless the room's sound or gift sounds are off, or a call is on.
  const fxMuted = quiet || !settings.giftSounds || callActive;
  useEffect(() => {
    reportRoom({ roomId: id, title, seated: amSeated, micOn: amSeated && micOn, camOn: amSeated && camOn });
  }, [id, title, amSeated, micOn, camOn]);
  useEffect(() => () => leaveRoom(id), [id]);
  // Oyun masası (components/tables): the room's free game table.
  useTableOfRoom(id, real);
  const [tableOpen, setTableOpen] = useState(false);
  // Oyunlar (owners, 12 Dec 2026): the ⋯ menu's games over the lower half of the room, while the server has them on.
  const gamesOn = useGamesShown();
  const [gamesOpen, setGamesOpen] = useState(false);
  // The game whose icon stands over the rocket, and the one opened from it: that game alone.
  const roomGame = useRoomGame();
  const [iconGame, setIconGame] = useState<RoomGame | null>(null);
  const closeGames = () => {
    setGamesOpen(false);
    setIconGame(null);
  };
  // Opening the ⋯ menu reads the list again (at most every 20 seconds): a read that failed as the room opened, or a level
  // reached meanwhile, doesn't keep Oyunlar away for the whole visit.
  const gamesLive = useGamesOn();
  const menuOpen = panel === 'menu';
  useEffect(() => {
    if (menuOpen && real && gamesLive) void refreshApiGames();
  }, [menuOpen, real, gamesLive]);
  // Ludo and Fiske lie over the room's upper part, down to here on the screen (0: no table over the room).
  const [tableEnd, setTableEnd] = useState(0);
  const openTable = useCallback(() => (setEmojiOpen(false), setTableOpen(true)), []);
  /** Okey, Pişti, Batak: the table has a window of its own over the room. */
  const inWindow = tableOpen && !tableEnd;
  const underWindow = useUnderWindow();
  const closeTable = useSteady(() => {
    setTableOpen(false);
    if (inWindow) setEmojiOpen(false);
  });
  // A game is open over the room: no effect is drawn over it (owners, 22 Dec 2026).
  const overGame = gamesOpen || tableEnd > 0;
  // My emoji plays over my photo: on my mic, or at the game table I am playing at (owners, 22 and 27 Dec 2026), mic or not.
  const faceShown = () => amSeated || (tableOpen && atTableOf(id));
  /** The table window's emoji button (false: put the panel away); the reason when my face isn't shown anywhere. */
  const onTableEmoji = useSteady((open: boolean): string | null => {
    if (!open) return setEmojiOpen(false), null;
    if (!faceShown()) return 'Emojin görünsün diye önce bir mikrofona ya da masaya otur.';
    if (!amSeated && chatBlocked) return 'Sohbete yazman kısıtlı';
    setEmojiOpen(true);
    return null;
  });
  // Own server room: mic 1 still to take once the voice server says who sits where (the effect after sitMe below).
  const ownerEntry = useRef(false);
  // Enter the room (presence) once past the password, and leave it when the screen closes. Own room: the host takes mic 1.
  useEffect(() => {
    if (!unlocked) return;
    const r = enterRoom(id, 'me', { hidden: invisible });
    if (!r.ok) {
      showAlert('Odaya girilemedi', r.reason);
      endRoom('denied');
      return;
    }
    reportRoomState(id, { joined: true });
    // Own room: the host takes mic 1 with the mic on, except after a restart (the mic always starts off then).
    // Back in a room that still has me on a mic (left and came straight back): the mic is on again too.
    const seats = getRoom(id)?.seats ?? [];
    const back = seats.includes('me');
    if (!joinedInCall && (back || (hostId === 'me' && !seats[0]))) {
      // A server room: not yet. Mic 1 is anyone's since 14 Dec 2026, and before the voice server's list comes in this
      // phone draws it empty: writing it here put whoever sat there (agency owners too) on the Balkon each time the
      // owner came in (owners, 15 Dec 2026). The server takes it once connected (ownerEntry below).
      if (!back && real) ownerEntry.current = true;
      else {
        if (!back) takeSeat(id, 'me', 0);
        if (!getSession().session?.recovered) setMicWant(true);
      }
    }
    return () => {
      // Still in this room (the session goes on): only the screen went, Android rebuilt the app's window.
      const s = getSession().session;
      if (s?.roomId === id && s.status !== 'ended') dropScreen(id, 'me');
      else exitRoom(id, 'me');
      setConnection('online');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, unlocked]);
  // Keep the presence server's room roles, mic locks and mic count in step with the room settings.
  const adminKey = adminIds.join(',');
  useEffect(() => setRoles(id, hostId, adminKey ? adminKey.split(',') : []), [id, hostId, adminKey]);
  const lockKey = lockedSeats.join(',');
  useEffect(() => setLocks(id, lockKey ? lockKey.split(',').map(Number) : []), [id, lockKey]);
  // Server room: mics a room voice mute switched off, as the server lists them for the owner and admins.
  const voiceMuteKey = real ? [...staff.voiceMutes.keys()].sort().join(',') : '';
  const memberKey = real ? live.members.join(',') : '';
  useEffect(() => {
    if (!real) return;
    const here = new Set(memberKey.split(','));
    setMutedList(id, voiceMuteKey ? voiceMuteKey.split(',').filter((uid) => here.has(uid)) : []);
  }, [real, id, voiceMuteKey, memberKey]);
  // Server room, owner and admins: who is kept out follows the server's list (a lifted ban lets them show again).
  const serverBans = real ? staff.bans : null;
  useEffect(() => {
    if (serverBans) setServerBans(id, serverBans);
  }, [id, serverBans]);
  useEffect(() => resizeSeats(id, capacity), [id, capacity]);
  const blacklistKey = isOwn ? myRoom.blacklist.join(',') : '';
  useEffect(() => {
    if (isOwn) setBlacklist(id, blacklistKey ? blacklistKey.split(',') : []);
  }, [id, isOwn, blacklistKey]);
  // A call takes the devices: get off the mic (the presence server is updated after this render).
  useEffect(() => {
    if (!callActive) return;
    const t = setTimeout(() => {
      leaveSeat(id, 'me');
      setMicWant(false);
    }, 0);
    return () => clearTimeout(t);
  }, [callActive, id]);
  // The session learns what only the room knows: am I on a mic, muted by the room, in a call.
  const modMuted = live.micMuted.includes('me');
  useEffect(() => {
    reportRoomState(id, { seated: amSeated, modMuted, inAppCall: callActive });
  }, [id, amSeated, modMuted, callActive]);
  // Not being let to speak here is then the room's rule, not a mute (lib/room-session micBlock).
  const micForMembers = real && myRole === 'member' && micPermission === 'members' && membership !== 'member' && !voiceMuted;
  useEffect(() => {
    reportRoomState(id, { micForMembers });
  }, [id, micForMembers]);
  // Removed from the room by its managers (the presence server dropped me): the session ends, it says why.
  const joined = !!session?.joined;
  const inRoom = live.members.includes('me');
  // Read again here: when this screen is mounted again for a room I am in (Android rebuilt the app's window), the first
  // drawing is from before the enter effect above put me back, which is not a removal.
  useEffect(() => {
    if (joined && !inRoom && !offline && !getRoom(id)?.members.includes('me')) endRoom('kicked');
  }, [joined, inRoom, offline, id]);
  // Derived transition when a call starts or ends: I stay in the room, but the call owns mic and camera.
  const [sawCall, setSawCall] = useState(callActive);
  // Its line in the chat, written once the change is on the screen (the chat is never set while drawing).
  const [callLine, setCallLine] = useState<{ n: number; text: string } | null>(null);
  if (callActive !== sawCall) {
    setSawCall(callActive);
    if (callActive) {
      const wasSeated = amSeated;
      const hadCam = camOn;
      if (bossId === 'me' && !real) setDemoBoss(null);
      setCamOn(false);
      setMyQueuePos(null); // the queue must not put me back on a mic during or after the call
      setCallLine((l) => ({ n: (l?.n ?? 0) + 1, text: `📞 Görüşmedesin${wasSeated ? ', mikrofondan indin' : ''}${hadCam ? ', kameran kapandı' : ''}; odada dinleyicisin.` }));
    } else {
      setCallLine((l) => ({ n: (l?.n ?? 0) + 1, text: '✅ Görüşme bitti.' }));
    }
  }
  useEffect(() => {
    if (callLine) feed.set((m) => mergeFeed(m, [{ id: msgId(), system: true, at: Date.now(), text: callLine.text }]));
  }, [callLine, feed]);
  /** Room mic/seat/camera controls are locked while a call holds the devices. */
  const devicesBusy = () => {
    if (!getMedia().call) return false;
    showAlert('Görüşmedesin', BUSY_DEVICES);
    return true;
  };
  const cameraAllowed = async () => {
    if (Platform.OS === 'web') return true;
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) showAlert('Kamera izni gerekli', 'Video odasında görüntünü paylaşmak için cihaz ayarlarından kamera izni ver.');
    return perm.granted;
  };
  const toggleCam = async () => {
    if (devicesBusy()) return;
    if (!camOn && !(await cameraAllowed())) return;
    // Off the camera seat, or in a call, while the phone asked: a later seat must not start with the camera on.
    if (!camOn && (!camSeat.current || getMedia().call)) return;
    setCamOn(!camOn);
    // It always opens on my face: the room around me is never shown by surprise.
    setCamFront(true);
    addMsg({ system: true, text: camOn ? `${ME.name} kamerasını kapattı` : `📹 ${ME.name} kamerasını açtı` });
  };
  // A video seat (görüntülü yuva) only lets its holder turn their camera on (their own press; owners,
  // 1 Jan 2027: it opened by itself on whoever came to such a seat). Leaving it, or a layout without that slot,
  // switches the camera off in the same render.
  const camAllowed = mySeat >= 0 && layout?.layoutSchema.slots.find((x) => x.index === mySeat)?.kind === 'video';
  const [sawCamAllowed, setSawCamAllowed] = useState(camAllowed);
  if (camAllowed !== sawCamAllowed) {
    setSawCamAllowed(camAllowed);
    if (!camAllowed) setCamOn(false);
  }
  const camSeat = useRef(false);
  useEffect(() => {
    camSeat.current = camAllowed;
  }, [camAllowed]);
  // Server room: my camera goes out from a camera seat while the room is on screen in the app (a 1v1 call takes it), and
  // goes on when the app is left (lib/cam-away); every live camera fills its seat's tile (lib/live/room-cams).
  const roomCams = useRoomCams();
  const camOf = (uid: string | null) => (real && uid ? (roomCams.get(uid === 'me' ? 'me' : (toServer(uid) ?? '')) ?? null) : null);
  const camSize = cameraSize(layout);
  const camWanted = real && full && camOn && camAllowed && !callActive;
  const camLive = useCamAway(camWanted, session?.appState === 'background', session?.interruption === 'phone_call');
  useEffect(() => {
    if (real) setRoomCamera(camLive, { size: camSize, front: camFront });
  }, [real, camLive, camSize, camFront]);
  useEffect(() => () => void (real && setRoomCamera(false)), [real]);
  const seatedKey = [...seatedOthers, bossId && bossId !== 'me' ? bossId : ''].join(',');
  // Balkon: people in the room who are not on a mic (from the presence model, never a separate list).
  const audience = useMemo(() => view.balconyIds.filter((u) => u !== 'me' && !blocked.has(u)).map(userById), [view.balconyIds, blocked]);
  // Mağaza hediyesi's "Odadakiler" (lib/room-people-now): who is here now, for the shop's gift sheet.
  const peopleKey = [...allSeats.filter((x): x is string => !!x && x !== 'me'), ...audience.map((u) => u.id)].join(',');
  useEffect(() => {
    setRoomPeople(id, peopleKey ? peopleKey.split(',') : []);
  }, [id, peopleKey]);
  useEffect(() => () => clearRoomPeople(id), [id]);
  // A server room: everyone's shop look (frame, bubble, mic effect, entry) from the server, for the people shown.
  const lookIds = real ? [...seatedOthers, ...audience.map((u) => u.id), ...(bossId && bossId !== 'me' ? [bossId] : [])].map((u) => toServer(u) ?? '').filter(Boolean) : [];
  const looksVersion = useLooks(lookIds, real);
  const lookFor = (uid: string): Look | undefined => (real && uid !== 'me' ? lookOf(toServer(uid)) : undefined);
  // A worn mic effect drawn as the seat's ring (voice-wave micFxWave); off with the "Mikrofon efekti" setting.
  // A Rütbe tier's own effect (mf-rutbe-N) is its own ring; a shop effect is drawn as the ring its motion is.
  const micWave = (fx: string | null | undefined) => (settings.micAnim && !settings.effectsOff && fx ? (isRankMicFx(fx) ? fx : micFxWave(animById(fx)?.motion)) : null);
  // Someone here puts on or takes off a frame, buys an item or changes their photo: the server tells the room at once,
  // and their mic and Balkon face are drawn with it (lib/live/looks), with no leaving and coming back.
  useEffect(() => (real ? onServerLook(id, putLook) : undefined), [real, id]);
  // İlişki Lv5 Çift giriş animasyonu (Faz 5): the server saw two partners come in within its window and both want it
  // played; once, in the entries' own lane, under this phone's entry-effect setting.
  const coupleIn = useRef<(c: ServerCouple) => void>(() => {});
  useEffect(() => (real ? onServerCouple(id, (c) => coupleIn.current(c)) : undefined), [real, id]);

  // A server room: the owner, its admins and its DJs play (the server checks it); the demo keeps the functions rule.
  const canControlMusic = real ? myRole !== 'member' || djIds.includes('me') : canFunctions;
  // A server room's music, as the room metadata has it, played on this phone at the room's clock.
  const liveMusic = real ? (liveState?.music ?? null) : null;
  // Played on in the background only when this phone's music bar says so (lib/music-bar).
  const musicBar = useMusicBar();
  /** The room's level before I turned it down with the bar (0–100). */
  const musicBefore = useRef<number | null>(null);
  // My own list plays on in the room with its window closed.
  const songFeeder = useSongFeeder(real && canControlMusic ? id : null, liveMusic);
  const nowMusic = useRoomMusicPlayer(liveMusic, real && musicEnabled && !callActive && !quiet, musicVolume, musicBar.background);
  // Dans Pisti (docs/DANS_PISTI.md): a gift's packet moves the floor at once; the room's metadata, when it changes, is newer.
  const metaDance = liveState?.dance ?? null;
  const [giftDance, setGiftDance] = useState<{ base: Dance; dance: Dance } | null>(null);
  const dance = metaDance && giftDance?.base === metaDance ? giftDance.dance : metaDance;
  const danceGift = useRef<(from: string, news: DanceNews) => void>(() => {});
  /** The floor as of the last packet, before it is drawn (two gifts can come between two renders). */
  const danceNow = useRef<Dance | null>(null);
  useEffect(() => (real ? onServerDance(id, (from, news) => danceGift.current(from, news)) : undefined), [real, id]);
  // The team has it on (its clips are in the catalog): who plays music sees its songs.
  const danceOn = !!useLiveCatalog()?.fx?.some((v) => v.kind === 'dance');
  const danceSmall = useDanceSmall();
  const shownMusic: MusicState = real
    ? {
        queue: nowMusic && liveMusic ? liveMusic.tracks.slice(nowMusic.index).map((t) => ({ id: t.key, title: t.title, artist: t.byName || 'Oda müziği', seconds: t.seconds })) : [],
        playing: !!nowMusic && !nowMusic.paused,
        position: nowMusic?.position ?? 0,
      }
    : music;

  // The room's forbidden words become *** (a server room's own list, the same on every phone; the server keeps only
  // letters, digits and spaces in it, so a word is safe in a pattern).
  // (Kept as plain values: the rules object itself must not travel into the voice hooks below.)
  const liveWords = real ? (base!.wordsText ?? '') : null;
  const liveSlow = real && !!liveRules?.slowMode;
  // The room's staff as plain text, for the voice handlers (slow mode never holds back the owner or admins).
  const staffIdsKey = [hostId, ...superIds, ...adminIds].join('\n');
  // Names seen in the room since I came (lib/room-mention seenName): kept for the visit, at most SEEN_NAMES_MAX.
  const [seenNames, setSeenNames] = useState<string[]>([]);
  const noteSeen = (name: string | null | undefined) => setSeenNames((l) => seenName(l, name));
  // @bahset: the names of the people in the room and mine, so a mention of one of them is no @handle to the contact
  // filter (lib/room-mention stripMentions), on the way out and on the way in. Any other "@word" is still refused.
  // Sorted: someone moving from the Balkon to a mic is no new list (the chat's "@" lines draw with it).
  // Also everyone seen in the room since I came (came in, wrote, left: owners, 21 Dec 2026, "@GARİPP hoşgeldiniz" was
  // refused as a handle because GARİPP had just left, and people were muted for welcoming).
  const roomNamesKey = [...new Set([...view.micIds, ...view.balconyIds])]
    .filter((u) => u !== 'me')
    .map((u) => userById(u).name)
    .concat(app.me.name, seenNames)
    .sort()
    .join('\n');
  const roomNames = useMemo(() => roomNamesKey.split('\n'), [roomNamesKey]);
  // Someone who changed their name while I was here: a line's "@former name" reads as their name now. As text, so the
  // lines draw again only when one of these changes.
  useEffect(() => noteName('me', app.me.name), [app.me.name]);
  const formerKey = JSON.stringify(formerNames(['me', ...view.micIds, ...view.balconyIds].filter((u, i, l) => l.indexOf(u) === i), roomNames));
  const former = useMemo(() => JSON.parse(formerKey) as [string, string][], [formerKey]);
  // Someone wrote my name (@bahset): a short buzz and a note over the chat, so I don't miss it.
  const [mentionNote, setMentionNote] = useState<{ name: string; n: number } | null>(null);
  // The lines naming me not seen yet (lib/mention-chip): the chat's "Senden bahsedildi" chip goes to them. Kept here, so
  // they outlive minimizing the room (its chat list goes away then).
  const [unseenMentions, setUnseenMentions] = useState<MentionMark[]>([]);
  useEffect(() => {
    if (!mentionNote) return;
    const t = setTimeout(() => setMentionNote(null), 4_000);
    return () => clearTimeout(t);
  }, [mentionNote]);
  const mask = (text: string) => (liveWords !== null ? (liveWords ? liveWords.split('\n') : []) : words).reduce((t, w) => t.replace(new RegExp(w, 'gi'), '***'), text);
  // Room events arrive once by id (lib/chat-feed). While the connection is down they wait in a buffer and
  // are merged, in time order and without duplicates, when it comes back.
  const offlineFeed = useRef<FeedMsg[]>([]);
  const addMsg = (msg: Omit<ChatMsg, 'id'> & { id?: string }) => {
    const m: ChatMsg = { ...msg, text: msg.userId ? mask(msg.text) : msg.text, id: msg.id ?? msgId(), at: stamp() };
    if (msg.userId && msg.userId !== 'me') noteSeen(userById(msg.userId).name);
    if (msg.about) noteSeen(userById(msg.about).name);
    if (!isOnline()) offlineFeed.current.push(m);
    else feed.set((list) => mergeFeed(list, [m]));
  };
  usePhoneSoundEnd((text) => addMsg({ system: true, text }));
  // "Kamerayı kapat" on the room's notification: off here too, as with the seat's own button.
  const camOffOutside = useSteady(() => {
    if (!camOn) return;
    setCamOn(false);
    addMsg({ system: true, text: `${ME.name} kamerasını kapattı` });
  });
  useEffect(() => onCameraOffOutside(camOffOutside), [camOffOutside]);
  // The floor's gift (onServerDance above) with this render's floor, names and chat.
  useEffect(() => {
    danceNow.current = dance;
    danceGift.current = (from, news) => {
      const before = danceNow.current;
      if (!metaDance || !before) return;
      // Packets of two gifts can come in the other order: the older one doesn't turn the floor back.
      if (before.dropsAt === null || news.dance.dropsAt === null || news.dance.dropsAt >= before.dropsAt) {
        danceNow.current = news.dance;
        setGiftDance({ base: metaDance, dance: news.dance });
      }
      if (!news.up) return;
      const who = toLocal(from);
      addMsg({ id: `dance:${id}:${news.dance.level}:${news.dance.coins}`, system: true, text: danceUpLine(who === 'me' ? ME.name : blocked.has(who) ? 'Bir hediye' : userById(who).name, Math.min(before.level, news.dance.level - 1), news.dance) });
    };
  });
  // The couple's entrance (onServerCouple above) with this render's names, chat and entry lane.
  useEffect(() => {
    coupleIn.current = (c) => {
      if (invisible || !entryOn) return;
      const [x, y] = [toLocal(c.a), toLocal(c.b)];
      if (blocked.has(x) || blocked.has(y)) return;
      const [p, q] = y === 'me' ? [y, x] : [x, y];
      const face = (uid: string) => (uid === 'me' ? app.me.avatar : userById(uid).avatar);
      const nameOf = (uid: string) => (uid === 'me' ? app.me.name : userById(uid).name);
      addMsg({ system: true, text: `💗 Birlikte gelen iki kalp aramızda! ${nameOf(p)} & ${nameOf(q)}` });
      queueEntry({
        id: `couple:${c.a}:${c.b}:${nowMs()}`,
        who: [p, q],
        show: { name: nameOf(p), avatar: face(p), partner: { name: nameOf(q), avatar: face(q) }, fx: 'bond', colors: ['#9E0A62', '#FF5FA2'], badge: `💗 Kalp Lv${c.level}` },
      });
    };
  });
  // Profil izleri: a mark left or cleaned here (lib/live/marks-live), one line per gift.
  useMarkLines(id, (text, key, icon) => addMsg({ id: key, system: true, text, ...(icon ? { icon } : {}) }));
  // A room note after a server call went through (so online), straight into the feed.
  const sysNote = (text: string) => feed.set((list) => mergeFeed(list, [{ system: true, text, id: msgId(), at: stamp() }]));
  /** Sohbeti temizle: the chat empties, one line says who did it. */
  const wipeChat = (who: string | null) => {
    offlineFeed.current = [];
    feed.set([{ system: true, text: who ? `🧹 Sohbet ${who} tarafından temizlendi` : '🧹 Sohbet temizlendi', id: msgId(), at: stamp() }]);
  };
  // The room's staff cleared the chat for everyone (server/api/cilve.mjs announces it; no phone can send it).
  useEffect(() => {
    if (!real) return;
    return onServerChatClear(id, (by) => wipeChat(by ? userById(toLocal(by)).name : null));
  // It only touches cells and refs, which are kept for good.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, real]);
  // The owner took the crowned mic 1 back (lib/crown-seat): a line in the room, a notice on the phone that sat there.
  useEffect(() => {
    if (!real) return;
    return onServerOwnerSeat(id, (n) => {
      const who = toLocal(n.user);
      if (who === 'me') showAlert('Oda sahibi 1. koltuğa geçti', crownBumpNotice(n.seat));
      addMsg({ system: true, text: crownBumpLine(who === 'me' ? null : userById(who).name, n.seat) });
    });
    // The room's add-line and the alert read the latest state each time (as the effects below).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, real]);
  // The room's owner and admins are all away (server/api/room-autoclose.mjs): the chat says when the room closes.
  useEffect(() => {
    if (!real) return;
    return onServerClosing(id, (minutes) => addMsg({ system: true, text: closingLine(minutes) }));
    // The room's add-line reads the latest state each time (as the effects around it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, real]);
  // Mikrofonda AFK: until when I may not take a mic after the server moved me (the server checks it too).
  const afkHoldUntil = useRef(0);
  const afkHoldMin = () => Math.max(0, Math.ceil((afkHoldUntil.current - Date.now()) / 60_000));
  const showAfkHold = () =>
    showAlert('Şu an mikrofona çıkamazsın', `Uygulamada olmadığın için sistem tarafından mikrofondan indirildin. ${Math.max(1, afkHoldMin())} dakika sonra mikrofona çıkabilirsin.`);
  // Mikrofonda AFK (server/api/afk-seat-rules.mjs): my warning before the move (a touch keeps me on the mic), and the
  // room's line when someone was moved to the Balkon.
  useEffect(() => {
    if (!real) return;
    return onServerAfk(id, (n) => {
      const who = toLocal(n.user);
      if (n.kind === 'warn') {
        if (who === 'me') showAlert('Hâlâ burada mısın?', `Mikrofonun kapalı ve uzun süredir ekrana dokunmadın. ${n.left} dakika içinde Balkon'a alınacaksın; kalmak için ekrana dokunman yeterli.`, [{ text: 'Buradayım' }]);
        return;
      }
      if (who === 'me' && n.until) afkHoldUntil.current = n.until;
      // Taken off again during the wait (an older build took a mic): no second line in the room.
      if (n.again) return who === 'me' ? showAfkHold() : undefined;
      addMsg({ system: true, text: who === 'me' ? "Uzun süre hareketsiz kaldığın için Balkon'a alındın" : `${userById(who).name} uzun süre hareketsiz kaldığı için Balkon'a alındı` });
    });
    // The room's add-line and the alert read the latest state each time (as the effects above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, real]);
  // Global hediye (lib/live/global-gift): a global gift sent in another room gets a line here, and its animation.
  useGlobalGiftLines(id, blocked, addMsg, playAwayGift);
  // Room staff's timed mutes (server room only); the note shows on my screen.
  const roomMute = useRoomMute(id, myRole === 'owner', (text) => {
    addMsg({ system: true, text });
    staff.reload();
  });
  // Server room: people, mics, talking rings, chat lines and gifts come from the other phones (lib/live/room).
  // Server room: who switched their own mic off, from the voice connection (drawn like my own mic-off badge).
  const peersMicOff = useLiveRoomSync(id, real && unlocked, mySeat >= 0 ? mySeat : null, {
    onJoin: (uid, name, j) => {
      arrivals.set(uid, j.at);
      // Only an entrance I saw (lib/room-entrance): nothing for the people already inside when I came; the line again
      // for someone back; their own entry effect (their shop look from the server, whatever their or my role in the
      // room) for a new entrance only.
      const v = entranceView(j, { blocked: blocked.has(uid), effectsOn: entryOn });
      const sid = toServer(uid);
      // Came following someone still here (their voice token's `via`, lib/follow-room): "Kaan, Artemis’i takip ederek geldi".
      const followed = j.fresh && j.away === null && sid ? followedHere(roomMeta.peers, sid, myServerId()) : null;
      // The line: someone whose Rütbe's entrance shows is greeted ("🛡️ Kont Ada aramıza katıldı", Rütbe şartnamesi §9),
      // once their look is read; it never waits longer than 2 s for it (then the plain line).
      let lined = !v.line;
      const writeLine = () => {
        if (lined || gone.current) return;
        lined = true;
        const tier = followed ? 0 : rankEntryOf(sid ? lookOf(sid) : undefined);
        const tierName = tier ? nobleTiersOf(currentLevels()).find((t) => t.tier === tier)?.name : undefined;
        // Their name as known now: the look just read brings the server's (lib/live/peer-name), not their connection's.
        const who = sid ? peerName(sid, name) : name;
        // Doğum günü: their birthday today (their look) colours the line and says so.
        const birthday = !followed && !!sid && lookOf(sid)?.birthday === true;
        // A tap on the arrival line opens the newcomer's person card (owners, 11 Dec 2026).
        const about = sid ? toLocal(sid) : undefined;
        if (birthday) return addMsg({ system: true, join: true, tone: 'birthday', about, text: birthdayArrivalLine(who, tier ? rankArrivalLine(tier, who, tierName) : undefined) });
        addMsg({ system: true, join: !followed && !tier, about, text: followed ? `👣 ${followLine(who, userById(toLocal(followed)).name)}` : tier ? rankArrivalLine(tier, who, tierName) : `${who} odaya girdi` });
      };
      if (!sid) return writeLine();
      if (!v.line && !v.effect) return;
      // Read now, not from a copy of a few minutes ago: what they wear may be new. A read that fails is tried once more.
      const playEntry = () => {
        if (gone.current) return;
        writeLine();
        // Minimized or in the background: no entrance and no tune (queueEntry), and the once-a-minute rule isn't used up.
        if (!v.effect || !visibleRef.current) return;
        // Oda giriş müziği (components/rank/entry-music): their picked tune, soft, with sound effects on and the room's
        // entry effects at "Hepsi", at most once every musicWait seconds for the same person here.
        const tune = rankOfServer(sid);
        if (tune?.music && !fxMuted && roomEntryFx === 'all' && nowMs() - (musicPlayedAt.get(uid) ?? -Infinity) >= tune.musicWait * 1000) {
          musicPlayedAt.set(uid, nowMs());
          playEntryMusic(tune.music, 0.6 * musicVolume);
        }
        // The same person's entry effect at most once a minute on my phone (in and out again is no show).
        const now = nowMs();
        if (!entryEffectDue(entryShownAt.get(uid), now)) return;
        const show = entryShowOf(lookOf(sid), name, userById(uid).avatar);
        if (!show) return;
        entryShownAt.set(uid, now);
        queueEntry({ id: `in:${uid}:${j.at}`, who: [uid], show });
      };
      const asked = nowMs();
      setTimeout(writeLine, 2_000);
      void loadLooks([sid], asked).then(() => {
        if (lookOf(sid)) return playEntry();
        setTimeout(() => void loadLooks([sid], asked).then(playEntry), 1_500);
      });
    },
    onLeave: (uid, name) => {
      arrivals.delete(uid);
      const sid = toServer(uid);
      const left = sid ? peerName(sid, name) : name;
      noteSeen(left);
      addMsg({ system: true, text: `${left} odadan ayrıldı` });
    },
    setSpeaking: talkers.set,
    onSignal: (from, msg: RoomSignal) => {
      if (blocked.has(from)) return;
      // A sender past their budget (a modified app flooding the room, lib/live/peer-budget): dropped before anything is drawn.
      if (!peerBudget(from, msg.t, nowMs())) return;
      // Room chat goes phone to phone and the server never reads it, so a line with contact details from an older
      // or modified app is dropped here. Not counted: the refusal would be mine, and I only received it.
      if (msg.t === 'chat') {
        if (!checkText(stripMentions(renameMentions(msg.text, former), roomNamesKey.split('\n'))).ok) return;
        // Swearing from an older app is dropped the same way (lib/swear-filter; owners, 20 Dec 2026).
        if (!checkSwear(msg.text)) return;
        // A Rütbe emoji only comes from the server, which checked the sender's Rütbe ('rankEmoji' below): a phone's own is dropped.
        if (hasRankEmoji(msg.text)) return;
        // Slow mode: a line from someone who isn't staff, sooner than the room allows after their last one, is dropped.
        if (liveSlow && !staffIdsKey.split('\n').includes(from)) {
          if (nowMs() - (lastLineFrom.current.get(from) ?? 0) < SLOW_MS - 1_500) return;
          lastLineFrom.current.set(from, nowMs());
        }
        const line = msgId();
        if (mentions(renameMentions(msg.text, former), app.me.name)) {
          successHaptic();
          setMentionNote((n) => ({ name: userById(from).name, n: (n?.n ?? 0) + 1 }));
          setUnseenMentions((l) => addMention(l, { id: line, from }));
        }
        return addMsg({ id: line, userId: from, text: mask(msg.text) });
      }
      // An emoji over their seat: only one from this phone's own emoji and sticker lists (never free text).
      if (msg.t === 'react') return seatEmojiOk(msg.emoji) && !isRankEmojiId(stickerIdOf(msg.emoji)) ? react(from, msg.emoji) : undefined;
      // A Rütbe emoji the server checked and announced (server/api/rank-emoji.mjs): over their mic, or their chat line.
      if (msg.t === 'rankEmoji') {
        if (!isRankEmojiId(msg.id)) return;
        return msg.seat ? react(from, stickerToken(msg.id)) : addMsg({ id: msgId(), userId: from, text: stickerToken(msg.id) });
      }
      // A Hamle (lib/room-moves): at most one a second from each person.
      if (msg.t === 'duet') return onDuet(from, msg);
      if (msg.t === 'act') {
        if (nowMs() - (lastMoveFrom.current.get(from) ?? 0) < 1_000) return;
        lastMoveFrom.current.set(from, nowMs());
        return playMove(from, msg);
      }
      // Another phone's Hareketli: only a free one (a paid one comes from the server as 'fx').
      if (msg.t === 'anim') {
        if (animById(msg.animationId)?.is_free && freeAnimOk(from)) playRoomAnim(id, from, msg.animationId, `p:${from}:${msgId()}`);
        return;
      }
      if (msg.t === 'fx') {
        const a = animById(msg.animationId);
        if (a && playRoomAnim(id, from, msg.animationId, `fx:${msg.eventId}`)) addMsg({ id: `fx:${msg.eventId}`, system: true, kind: 'gift', text: `✨ ${userById(from).name} ${a.name} efekt hediyesi gönderdi` });
        return;
      }
      // Soru-cevap: anyone's question (never with contact details), a pick only from the room's staff.
      if (msg.t === 'q') {
        if (!checkSwear(msg.text) || !checkText(stripMentions(renameMentions(msg.text, former), roomNamesKey.split('\n'))).ok) return;
        return setQuestions((l) => (l.some((x) => x.id === msg.id) ? l : [...l.slice(-49), { id: msg.id, userId: from, text: msg.text, picked: false }]));
      }
      if (msg.t === 'qpick') {
        if (!staffIdsKey.split('\n').includes(from)) return;
        const q = questions.find((x) => x.id === msg.id);
        setQuestions((l) => l.map((x) => (x.id === msg.id ? { ...x, picked: true } : x)));
        if (q) addMsg({ id: `qpick:${msg.id}`, system: true, text: `🎤 Seçilen soru (${userById(q.userId).name}): ${q.text}` });
        return;
      }
      // "bye" (left on purpose) is the presence's business (lib/live/room); nothing to draw.
      if (msg.t === 'bye') return;
      const to = msg.to.map((t) => (t === myServerId() ? 'me' : t));
      if (msg.t === 'lucky') return showLuckyFrom(from, to, msg);
      // A gift to many people comes a packet per person: put together again, then drawn once (gather.draws below).
      gather.add({ from, to, giftId: msg.giftId, count: msg.count, batch: msg.batch });
    },
    onServerSeat: (seat) => {
      if (seat !== null && seat === acceptedSeat.current) {
        acceptedSeat.current = null;
        return;
      }
      // No chat line for a seat change (owners, 4 Dec 2026); being taken off the mics is still told.
      if (seat === null) addMsg({ system: true, text: 'Oda yönetimi seni mikrofondan indirdi' });
    },
  });
  // Oda içi PK in a server room: the server's PK, read into lib/pk (start, cancel, score and result are its).
  useRoomPkSync(id, real && unlocked, pk);
  // On a mic while the room's PK runs and not in it yet (came after the start): this phone joins it (lib/live/pk).
  useRoomPkJoin(id, real && unlocked && !offline, pk, amSeated);
  // Cilveli Mod (lib/live/cilve): each person's gift coins in the room today under their mic while it is on; read
  // again when a PK starts or ends (the values count from the PK's start while it runs).
  const cilve = useRoomCilve(id, real && unlocked, pk ? `${pk.id}:${pk.status}` : '');
  const cilveOf = (uid: string | null) => (cilve.on && uid ? (cilve.values[uid] ?? 0) : undefined);
  // The crown: whoever on a mic has the most cilve now (a tie crowns each of them; nobody before the first gift).
  const cilveFirst = cilve.on ? cilveLeaders(cilve.values, allSeats) : new Set<string>();
  const [cilveBusy, setCilveBusy] = useState(false);
  // The demo plays the PK server here: everyone who takes a mic while the room's PK runs joins it the same way.
  const micKey = view.micIds.join(',');
  const demoPkId = !real && pk?.kind === 'room' ? pk.id : null;
  useEffect(() => {
    if (demoPkId) for (const uid of micKey.split(',').filter(Boolean)) joinRoomPk(id, uid);
  }, [id, demoPkId, micKey]);
  // Odalar arası PK: another room's invite waits for this room's owner or an admin to answer (lib/live/pk).
  const incomingPk = useIncomingCrossPk(id);
  const [pkAnswering, setPkAnswering] = useState(false);
  const answerIncomingPk = (accept: boolean) => {
    if (!incomingPk || pkAnswering || offlineBlocked()) return;
    setPkAnswering(true);
    void answerLiveCrossPk(id, incomingPk.id, accept).then((r) => {
      setPkAnswering(false);
      if (!r.ok) showAlert(accept ? 'PK başlatılamadı' : 'Davet yanıtlanamadı', r.reason);
    });
  };
  // Bağlar in the room: the mic mark from Lv1, Lv8 joint entrance, Lv10 chat bubble (components/room/room-bonds).
  const roomBondsNow = useRoomBonds(live.members, real, [...allSeats, bossId]);
  const roomBonds = roomBondsNow ?? NO_BONDS;
  // İlişki (Faz 5): the partners who get the Çift mikrofon bağlantısı, drawn only when they sit side by side on a row
  // (lib/bond-link). "Efektleri kapat" leaves their plain bond line.
  const seatCouples = useSeatCouples(allSeats, real);
  const linkCouples = settings.effectsOff ? NO_COUPLES : seatCouples;
  const [joint, setJoint] = useState<{ list: RoomBond[] | null; state: JointState | null }>({ list: null, state: null });
  // When I came in: a server room's by the voice server's clock (0 until connected), the demo's by this phone's.
  const since = real ? roomMeta.meJoinedAt : openedAt;
  if (roomBondsNow && joint.list !== roomBondsNow && since > 0) {
    // Derived transition: a new answer about the room's bonds; announce pairs that just came in together (after
    // each one's own entrance banner, lib/entry-queue).
    // From Kalp Lv5 a relationship's joint entrance is the server's Çift girişi; below it the bond's own (Lv8) stays.
    const r = jointEntries(
      roomBondsNow.filter((b) => !(b.rel && (b.heart ?? 0) >= 5)),
      new Set(live.members),
      new Map([...arrivals, ['me', since]]),
      since,
      joint.state,
    );
    setJoint({ list: roomBondsNow, state: r.state });
    // Not while minimized or in the background (queueEntry): this runs while drawing, so it reads `visible` itself.
    if (!invisible && entryOn && visible) {
      const shows = r.show.filter((b) => !blocked.has(b.a) && !blocked.has(b.b));
      if (shows.length) setEntries((l) => shows.reduce((line, b) => pushEntry(line, { id: `bond:${roomBondKey(b)}`, who: [b.a, b.b], show: jointShowOf(b, app.me.avatar) }), l));
    }
  }
  // Entries keep their own lane: an arrival shows as it happens, it never waits behind gifts. Only an entry's
  // full-screen video (Ejderha) shares the stage: decided once as the entry begins, it plays when the stage is free
  // (else the entry shows its drawn banner), and while it plays the stage's next effect waits for it.
  const entryNow = entries.now;
  const [entryLook, setEntryLook] = useState<{ entry: EntryItem<EntryShow> | null; media: ReturnType<typeof entryVideoOf> }>({ entry: null, media: null });
  if (entryLook.entry !== entryNow)
    setEntryLook({ entry: entryNow, media: entryNow && roomEntryFx === 'all' && !settings.reduceMotion && stageFree(fxStage.get()) ? entryClipOf(entryNow.show) : null });
  const entryMedia = entryLook.entry === entryNow ? entryLook.media : null;
  useLayoutEffect(() => {
    entryVideoOn.current = !!entryMedia;
  }, [entryMedia]);
  const nextEntry = () => {
    setEntries(shiftEntry);
    // A gift that waited for the entry's video takes the stage now.
    const t = nowMs();
    fxStage.set((st) => resumeCue(st, t));
  };
  // On a video seat: how to turn the camera on.
  useEffect(() => {
    if (camAllowed && !getMedia().call) addMsg({ system: true, text: '📹 Kameralı koltuktasın, kameran kapalı. Açmak için koltuğundaki kamera simgesine dokun.' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camAllowed]);
  useEffect(() => {
    if (offline) return;
    const t = setTimeout(() => {
      const buffered = offlineFeed.current;
      offlineFeed.current = [];
      if (!buffered.length) return;
      // The server re-sends its latest events on resync; the ones already shown are dropped by id.
      feed.set((list) => mergeFeed(list, [...list.slice(-3), ...buffered, { id: msgId(), system: true, at: Date.now(), text: `🔄 Bağlantı geri geldi · ${buffered.length} olay eşitlendi` }]));
    }, 0);
    return () => clearTimeout(t);
  }, [offline, feed]);
  const logMod = (action: string, target: string, reason = '') =>
    setModLog((l) => [{ id: msgId(), time: new Date().toTimeString().slice(0, 5), actor: `${rankLabel('me').replace('Oda sahibi', 'Sahip')} (sen)`, action, target, reason }, ...l]);
  // Oda Süslemesi (what the stage draws behind the mics) and Oda Kapağı (components/room/decor): a server room's as
  // the room read has them, my demo room's from its own state.
  const look = useRoomLook({ roomId: id, real, isOwn, rank: myRank, level, theme, cover, serverBackground: base?.background, serverFreeId: base?.bgId, serverCoverUrl: base?.coverUrl, onChanged: () => setRoomEdits((n) => n + 1), log: (what) => logMod(what, 'Oda') });
  // Mode / layout ("Yayına Katılma Modu"): only the stage server decides; its refusal goes back to the sheet as is.
  const pickLayout = (layoutId: string | null): Result => {
    const changed = (stage?.layoutId ?? null) !== layoutId;
    const target = layoutById(layoutId);
    const told = () => {
      const name = target ? `${modeById(target.modeId).name} · ${target.name}` : `Klasik düzen · ${classicCapacity} mikrofon`;
      logMod('Oda düzenini değiştirdi', name);
      addMsg({ system: true, text: `🎛️ Oda düzeni değişti: ${name}` });
      successHaptic();
    };
    const mics = target ? target.microphoneCapacity : classicCapacity;
    // People beyond a smaller layout of a server room: the server moves them and then shrinks the stage on every phone,
    // this one too (it isn't drawn here first: a mic gone from under me would write me off the one I'm given).
    if (real && changed && sitBeyond(mics)) {
      const no = layoutRefusal(id, 'me', layoutId);
      if (no) return errorHaptic(), { ok: false, reason: no };
      if (offlineBlocked()) return { ok: true };
      updateServerRoom(id, { layoutId, mics }).then(told, (e) => showAlert(refusalTitle(e, 'Düzen kaydedilemedi'), errorText(e)));
      return { ok: true };
    }
    const r = changeLayout(id, 'me', layoutId, undefined, !crownKept);
    if (!r.ok) {
      errorHaptic();
      return r;
    }
    if (changed) {
      // A server room: the server keeps the layout and tells the other phones; a refusal puts its layout back.
      if (real)
        updateServerRoom(id, { layoutId, mics })
          .catch((e) => {
            showAlert(refusalTitle(e, 'Düzen kaydedilemedi'), errorText(e));
            return syncServerStage(id);
          })
          .catch(() => {});
      told();
    }
    return r;
  };
  /** Whether someone sits on a mic a stage of `mics` mics doesn't have (they are moved: lib/room-modes planInside). */
  const sitBeyond = (mics: number) => allSeats.slice(mics).some(Boolean);
  const layoutSheet = (open: boolean, onClose: () => void) => (
    <LayoutPickerSheet
      visible={open}
      onClose={onClose}
      layoutId={stage?.layoutId ?? null}
      modeId={stage?.modeId ?? null}
      info={stageInfo}
      classicLabel={`Klasik düzen · ${classicCapacity} mikrofon`}
      onPick={pickLayout}
    />
  );
  const setClassicMics = (n: number): Result => {
    // As with a smaller layout (pickLayout): the server moves whoever sits beyond, then every phone shrinks.
    if (real && !layout && sitBeyond(n)) {
      const no = classicRefusal(id, 'me', n);
      if (no) return { ok: false, reason: no };
      if (!offlineBlocked()) updateServerRoom(id, { micCount: n }).catch((e) => showAlert(refusalTitle(e, 'Mikrofon sayısı kaydedilemedi'), errorText(e)));
      return { ok: true };
    }
    const r = setClassicCapacity(id, 'me', n, !crownKept);
    if (!r.ok) return r;
    // A server room: the server keeps the count and tells the other phones; a refusal puts its count back.
    if (real)
      updateServerRoom(id, { micCount: n })
        .catch((e) => {
          showAlert(refusalTitle(e, 'Mikrofon sayısı kaydedilemedi'), errorText(e));
          return syncServerStage(id);
        })
        .catch(() => {});
    else updateMyRoom({ micCount: n, lockedSeats: myRoom.lockedSeats.filter((i) => i < n) });
    return r;
  };
  // A server room I run (owner or admin): the lock (owner only) and the mic queue are set there; the password
  // is checked when someone asks to join, the queue reaches every phone with the room metadata.
  const liveSettings = real && myRank >= 1
    ? {
        locked: isLockedRoom(id),
        canLock: myRank === 3,
        micQueue,
        setMicQueue: (on: boolean) => {
          if (offlineBlocked()) return;
          updateServerRoom(id, { micQueue: on }).then(
            () => {
              setRoomEdits((n) => n + 1);
              sysNote(on ? '✋ Mikrofon kuyruğu açıldı: boş mikrofon için el kaldır' : 'Mikrofon kuyruğu kapandı');
              logMod(on ? 'Mikrofon kuyruğunu açtı' : 'Mikrofon kuyruğunu kapattı', 'Oda');
            },
            (e: unknown) => showAlert(refusalTitle(e, 'Kaydedilemedi'), errorText(e)),
          );
        },
        ...(myRank === 3 && { theme, setTheme: (t: RoomTheme) => saveLook({ theme: t }, 'Oda temasını değiştirdi') }),
        owner: myRank === 3,
        unban: (uid: string) => {
          const user = toServer(uid);
          if (!user || offlineBlocked()) return;
          staffAction('Yasak kaldırılamadı', () => roomUnban(id, user), () => {
            staff.reload();
            logMod('Kara listeden çıkardı', userById(uid).name);
          });
        },
        setPassword: (password: string | null) =>
          updateServerRoom(id, { password }).then(
            () => {
              setRoomEdits((n) => n + 1);
              successHaptic();
              showAlert(password ? 'Oda kilitlendi' : 'Kilit kaldırıldı', password ? 'Yeni girenler odaya şifreyle girer. Odadakiler kalır.' : 'Oda artık herkese açık.');
            },
            (e: unknown) => {
              errorHaptic();
              showAlert(refusalTitle(e, 'Kaydedilemedi'), errorText(e));
              throw e;
            },
          ),
      }
    : undefined;
  // A server room's look (cover, theme, gift effects): saved on the server, which tells every phone in the room.
  function saveLook(patch: api.RoomPatch, what: string) {
    if (offlineBlocked()) return;
    updateServerRoom(id, patch).then(
      () => {
        setRoomEdits((n) => n + 1);
        logMod(what, 'Oda');
      },
      (e: unknown) => showAlert(refusalTitle(e, 'Kaydedilemedi'), errorText(e)),
    );
  }
  // Oda ayarları in a server room: the settings screen's changes go to the server as rules (or the room type).
  function saveRules(p: Partial<MyRoom>) {
    const rules: Partial<api.RoomRules> = {};
    if (p.micPermission !== undefined) rules.micPermission = p.micPermission;
    if (p.bossSeat !== undefined) rules.bossSeat = p.bossSeat;
    if (p.bossMode !== undefined) rules.bossMode = p.bossMode;
    if (p.ownerSeatOnly !== undefined) rules.ownerSeatOnly = p.ownerSeatOnly;
    if (p.joinMode !== undefined) rules.joinMode = p.joinMode;
    if (p.manageMembers !== undefined) rules.manageMembers = p.manageMembers;
    if (p.manageFunctions !== undefined) rules.manageFunctions = p.manageFunctions;
    if (p.autoRemoveDays !== undefined) rules.autoRemoveDays = p.autoRemoveDays;
    if (p.limit !== undefined) rules.limit = p.limit;
    if (p.profileVisible !== undefined) rules.profileVisible = p.profileVisible;
    if (p.videoPrivacy !== undefined) rules.videoPrivacy = p.videoPrivacy;
    const patch: api.RoomPatch = { ...(Object.keys(rules).length > 0 && { rules }), ...(p.roomType !== undefined && { roomType: p.roomType }) };
    if (Object.keys(patch).length) saveLook(patch, 'Oda ayarını değiştirdi');
  }
  const addContrib = (uid: string, n: number) => {
    gifts.sent.set((c) => ({ ...c, [uid]: (c[uid] ?? 0) + n }));
    // The demo's Patron koltuğu takes each send by the server's rule; a server room's moves on the server.
    if (!real && bossOn && bossMode === 'auto') demoBossSend(uid, n);
  };
  const nameOfSeat = (uid: string) => (uid === 'me' ? ME.name : userById(uid).name);
  const bossNote = (event: 'sat' | 'took' | 'expired' | 'left' | 'removed', uid: string) => {
    const text = bossLine({ event, name: nameOfSeat(uid), mode: null });
    if (text) addMsg({ system: true, text });
  };
  /** One send in the demo: the seat follows lib/patron-seat bossStep, the chat says who sat or took it. */
  const demoBossSend = (uid: string, coins: number) => {
    const r = bossStep(demoBoss, { sender: uid, coins }, bossCfg, nowMs());
    if (!r.event && !r.before) return;
    setDemoBoss(r.seat);
    if (r.before) bossNote('expired', r.before);
    if (r.event === 'sat' || r.event === 'took') bossNote(r.event, uid);
  };
  // The demo's sitting ends on its own clock (a server room's: the server's sweep, then its 'boss' packet).
  useEffect(() => {
    if (real || !demoBoss || demoBoss.until === null) return;
    const holder = demoBoss.holder;
    const t = setTimeout(() => {
      setDemoBoss(null);
      bossNote('expired', holder);
    }, Math.max(0, demoBoss.until - nowMs()));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [real, demoBoss]);
  // A server room: what the server says happened to the seat, as a chat line (the room read follows its packet).
  useBossNews(id, real, (n) => {
    const text = bossLine({ ...n, name: n.user && toLocal(n.user) === 'me' ? ME.name : n.name });
    if (text) addMsg({ system: true, text });
  });
  const logGift = (from: string, to: string, gift: Gift, count: number) =>
    gifts.log.set((l) => [{ id: msgId(), from, to, emoji: gift.emoji, name: gift.name, count, coins: gift.price * count, time: clock(), giftId: gift.id }, ...l].slice(0, 100));

  // Room XP for the user's own room. Level-ups are announced once per level.
  const gainXp = (n: number) => {
    if (!isOwn) return;
    const before = roomLevel(xpRef.current);
    xpRef.current += n;
    const after = roomLevel(xpRef.current);
    addRoomXp(n);
    if (after > before) addMsg({ system: true, text: levelUpText(after, liveRoomLevelRules()) });
  };

  // Announce a new holder once per change (deferred so it isn't a synchronous effect update). The mic stays as it
  // is: winning the seat never switches anyone's mic on.
  const lastBoss = useRef<string | null>(null);
  // When this room screen first saw the seat (set in the effect: the clock isn't read while drawing).
  const bossSeenAt = useRef(0);
  useEffect(() => {
    if (!bossSeenAt.current) bossSeenAt.current = nowMs();
    if (bossHolder === lastBoss.current) return;
    lastBoss.current = bossHolder;
    // Read on the way in, it is who holds the seat; a later change has its own line (the server's 'boss' packet, or
    // the demo's rule above).
    if (!bossHolder || nowMs() - bossSeenAt.current >= 5_000) return;
    const t = setTimeout(() => addMsg({ system: true, text: `👑 Patron koltuğunun sahibi: ${nameOfSeat(bossHolder)}` }), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bossHolder]);

  // Recent rooms (personalized discovery) and fan-club points for joining.
  useEffect(() => {
    const t = setTimeout(() => {
      visitRoom(id);
      if (!isOwn) addFanPoints(hostId, 5, 'Odaya katıldın');
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Minutes in room: daily task + room XP + fan points.
  useEffect(() => {
    return countRoomMinutes((n, today) => {
      if (today) bump('roomMinutes', today);
      setMinutes((m) => m + n);
      gainXp(10 * n);
      if (!isOwn) for (let i = 0; i < n; i++) addFanPoints(hostId, 2, 'Odada 1 dk aktif kaldın');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Labeled system bot with periodic tips (owner can switch it off).
  useEffect(() => {
    if (!botOn) return;
    const t = setInterval(() => addMsg({ bot: true, text: pick(BOT_TIPS) }), BOT_EVERY_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botOn]);

  // --- Animated reactions / effect gifts (central catalog, lib/animations) ----------------------------
  // Seat position for an animation; listeners send from the bottom of the room.
  const originOf = (uid: string) =>
    new Promise<Point | null>((resolve) => {
      const v = viewOf(uid);
      if (!v) return resolve(uid === 'me' ? { x: win.width / 2, y: win.height - 150 } : null);
      v.measureInWindow((x, y, w, h) => resolve(w ? { x: x + w / 2, y: y + h / 2 } : null));
    });
  // Where a person's photo is on the screen, for a gift that plays over its receivers (components/fx/seat-video). Kept: the
  // maps it reads are, so the stage isn't drawn again with the room.
  const [faceBoxOf] = useState(
    () => (uid: string) =>
      new Promise<Box | null>((resolve) => {
        const v = rowViews.get(uid) ?? seatViews.get(uid);
        if (!v) return resolve(null);
        v.measureInWindow((x, y, w, h) => resolve(w && h ? { x, y, w, h } : null));
      }),
  );
  // The mark such a gift leaves lands as it hits, while the room is on the screen and shows its video.
  const markWaits = useRef<(giftId: string) => boolean>(() => false);
  useEffect(() => {
    markWaits.current = (giftId) => showFx(giftById(giftId)?.price ?? 0) && !!giftVideoOf(giftId)?.seat;
  });
  useEffect(() => (visible ? holdMarks((e) => e.room === id && markWaits.current(e.news.gift)) : undefined), [id, visible]);
  const sendAnim = (animationId: string) => {
    if (real) return void sendLiveAnim(animationId);
    const a = getAnimations().catalog.find((x) => x.animation_id === animationId);
    // Live mode: a sample room's people are not real, and real coins never go to it.
    if (liveMode() && a && !a.is_free) return showAlert('Gönderilemedi', 'Bu örnek odada ücretli animasyon gönderilemez. Gerçek odalarda gönderebilirsin.');
    // Only the id goes to the "server"; price, licence and activity are read from the catalog there.
    const r = sendAnimation(animationId, id, 'me', newAnimRequestId(), { spend: spendCoins, refund: addCoins });
    if (!r.ok) return showAlert('Gönderilemedi', r.reason);
    tapHaptic();
    setEmojiOpen(false);
    if (a && r.charged) {
      addMsg({ system: true, kind: 'gift', text: `✨ ${ME.name} ${a.name} efekt hediyesi gönderdi (🪙 ${r.charged.toLocaleString('tr-TR')})` });
      bump('giftsSent', 1);
    }
  };
  // Rütbe Emojileri (server/api/rank-emoji.mjs): the server checks my Rütbe and tells the room, so a phone can't show
  // one it hasn't opened; mine is drawn here once the server took it (its packet back to me is skipped, lib/live/room).
  const sendRank = async (rid: string) => {
    if (!real) return showAlert('Gönderilemedi', 'Rütbe emojileri yalnız gerçek odalarda gönderilir.');
    const seat = faceShown();
    if (!amSeated && chatBlocked) return chatMuted ? showSanction(chatMuted) : undefined;
    setEmojiOpen(false);
    try {
      await sendRankEmoji(id, rid, seat);
    } catch (e) {
      return showAlert('Gönderilemedi', errorText(e));
    }
    tapHaptic();
    if (seat) react('me', stickerToken(rid));
    else addMsg({ userId: 'me', text: stickerToken(rid) });
  };
  // Server room: a paid one is taken on the server at its price, and the server tells everyone in the room
  // (server/api/room-fx.mjs); this phone draws it once the server said it was paid. A free one goes from this
  // phone to the others like a chat line (lib/live/room-bus 'anim').
  const sendLiveAnim = async (animationId: string) => {
    const a = getAnimations().catalog.find((x) => x.animation_id === animationId);
    if (!a || !isLive(a)) return showAlert('Gönderilemedi', 'Bu animasyon şu an kullanılamıyor.');
    if (a.is_free) {
      const r = sendAnimation(animationId, id, 'me', newAnimRequestId(), { spend: spendCoins, refund: addCoins });
      if (!r.ok) return showAlert('Gönderilemedi', r.reason);
      sendSignal({ t: 'anim', animationId });
      tapHaptic();
      setEmojiOpen(false);
      return;
    }
    // The daily limit holds here too (the balance is the server's to check).
    const limited = spendBlock(a.coin_price);
    if (limited && limited !== 'Yetersiz bakiye.') return showAlert('Gönderilemedi', limited);
    try {
      const r = await liveRoomAnimation(id, animationId);
      playRoomAnim(id, 'me', animationId, `fx:${r.eventId}`);
      tapHaptic();
      setEmojiOpen(false);
      addMsg({ system: true, kind: 'gift', text: `✨ ${ME.name} ${a.name} efekt hediyesi gönderdi (🪙 ${r.price.toLocaleString('tr-TR')})` });
      bump('giftsSent', 1);
    } catch (e) {
      errorHaptic();
      showAlert('Gönderilemedi', errorText(e), [
        { text: 'Tamam', style: 'cancel' },
        { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') },
      ]);
    }
  };
  // Slow mode: when I last wrote, and when each other person's last line came (theirs too fast are dropped).
  const lastLineAt = useRef(0);
  const lastLineFrom = useRef(new Map<string, number>());
  // What each other phone may send here (chat, seat emoji, questions, Hamle): one budget per room screen.
  const [peerBudget] = useState(newPeerBudget);
  // Another phone's free Hareketli: at most one a second from each person, so nobody can flood the room.
  const freeAnimAt = useRef(new Map<string, number>());
  const freeAnimOk = (from: string) => {
    const now = nowMs();
    if (now - (freeAnimAt.current.get(from) ?? 0) < 1000) return false;
    freeAnimAt.current.set(from, now);
    return true;
  };
  // Mic effects (the shop's 'micfx') are drawn by the seat's speaking ring now (components/room/voice-wave micFxWave),
  // the same size for everyone and inside the seat, not in a layer over the room.

  // Seat emoji: plays over the sender's avatar, then clears itself (unless replaced by a newer one).
  const react = (uid: string, emoji: string, more?: Pick<SeatReactionData, 'art' | 'pre' | 'badge' | 'badgeAt' | 'ms' | 'loop'>) => {
    const key = reactionKey();
    // A Sahne animation stays until it has played (lib/stage-emoji).
    const ms = more?.ms ?? (more?.art ? undefined : stageStayOf(stickerIdOf(emoji)));
    reactions.set((r) => ({ ...r, [uid]: { emoji, key, ...more, ms } }));
    setTimeout(() => reactions.set((r) => (r[uid]?.key === key ? Object.fromEntries(Object.entries(r).filter(([k]) => k !== uid)) : r)), ms ?? REACTION_MS);
  };
  // Hareketli on the mic: whatever the panel's Hareketli tabs send (a reaction, an effect gift, a full-screen effect)
  // also covers the sender's photo on their mic, as an Emoji-tab sticker does, on every phone, from the moment its
  // effect starts. Each send comes through lib/animations' room bus: mine, another phone's free one (room-bus 'anim'),
  // a paid one the server announced ('fx') and a sample room's. The effect layer alone (fx/anim-layer) only drew
  // pictures that leave the seat or fly to the middle, so nothing stayed on the mic. Others' mic effects come this
  // way too, but they aren't sent (isSentAnim) and keep to their ring around the seat.
  useEffect(
    () =>
      subscribeRoom(id, (e) => {
        const a = animById(e.animationId);
        if (!a || !isSentAnim(a)) return;
        setTimeout(() => react(e.fromUserId, a.name, { art: a.preview_asset, ms: Math.max(REACTION_MS, a.duration_ms) }), Math.max(0, e.startAt - Date.now()));
      }),
    // It only touches cells and refs, which are kept for good.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id],
  );
  // --- Hamle (lib/room-moves): a kiss or a punch to the mic beside mine, the dice, Taş Kağıt Makas ---------------
  /** When I last sent a Sahne animation. */
  const lastStage = useRef(0);
  const lastMoveFrom = useRef(new Map<string, number>());
  const measured = (v: HostInstance) => new Promise<MicRect | null>((done) => v.measureInWindow((x, y, w, h) => done(w ? { x, y, w, h } : null)));
  /** A throw (a kiss, a punch, a spit, a kick, a nazar boncuğu) leaves `uid`'s mic for the mic on that side and lands on whoever sits there. */
  const flyMove = async (uid: string, move: Extract<Move, { a: Throw }>) => {
    const fromView = viewOf(uid);
    if (!fromView) return;
    const from = await measured(fromView);
    if (!from) return;
    // Every mic's place on the screen, the Patron seat as mic -1.
    const places = [...(rowSlots.size ? rowSlots : seatSlots).entries()].filter(([, v]) => v !== fromView);
    const patron = bossId ? viewOf(bossId) : undefined;
    if (patron && patron !== fromView) places.push([-1, patron]);
    const slots = (await Promise.all(places.map(async ([index, v]) => ({ index, rect: await measured(v) })))).filter((x): x is { index: number; rect: MicRect } => !!x.rect);
    const hit = sideTarget(from, slots, move.d);
    const fl = throwFlight(move);
    const flying = stickerToken(fl.fly);
    const key = `mv-${reactionKey()}`;
    flights.set((f) => [...f.slice(-11), { key, emoji: fl.emoji, count: 1, from: { x: from.x + from.w / 2, y: from.y + from.h / 2 }, to: hit.to, delay: 0, sticker: flying }]);
    const target = hit.index === null ? null : hit.index === -1 ? bossId : allSeats[hit.index];
    // It lands as the flight arrives: a heart for a kiss, a bang for a punch or a kick, a splash for a spit, sparkles for
    // a nazar boncuğu. It plays once and is gone: nothing stays on the person (the paid profile marks are what stay).
    if (target) setTimeout(() => react(target, stickerToken(fl.land)), 800);
  };
  /** Draws a Hamle from `uid` on this phone (mine, or one another phone sent). */
  const playMove = (uid: string, move: Move) => {
    const name = uid === 'me' ? ME.name : userById(uid).name;
    const line = moveLine(name, move);
    // A result is also a chat line, so it can be read after the picture is gone (and from the Balkon, where no mic shows it).
    if (line) addMsg({ system: true, text: line });
    if (!settings.seatReactions) return;
    // The mic shows what the pick shows in the panel (a kiss to the left faces left), and a result as it came in the
    // move: the face the sender's die landed on, the hand that came out (lib/room-moves moveArt), the same on every phone.
    const art = stickerToken(moveArt(move));
    if (move.a === 'dice' || move.a === 'rps') return react(uid, art, { pre: moveShuffle(move).map(stickerToken), badge: move.a === 'dice' ? String(move.n) : RPS[move.n].name, ms: RESULT_MS });
    react(uid, art);
    if (visibleRef.current && !settings.effectsOff && !settings.reduceMotion) void flyMove(uid, move);
  };
  /** My own pick in the Hamle tab: drawn here, and sent to the other phones of a server room. */
  // --- Sahne duets (lib/stage-emoji): one starts, another person on a mic answers, both finish together ----------
  const duets = useRef(new Map<string, { duet: Duet; from: string; until: number; done: boolean }>());
  const [duetAsk, setDuetAsk] = useState<{ n: string; from: string; name: string } | null>(null);
  const openDuet = (n: string, duet: Duet, from: string) => {
    for (const [k, x] of duets.current) if (nowMs() > x.until + 30_000) duets.current.delete(k);
    if (duets.current.has(n) || duets.current.size > 40) return;
    const one = { duet, from, until: nowMs() + DUET_WAIT_MS, done: false };
    duets.current.set(n, one);
    react(from, stickerToken(duet.id), { ms: DUET_WAIT_MS + DUET_LATE_MS, loop: true });
    // Nobody answered: the lonely end, on every phone by its own clock.
    setTimeout(() => {
      setDuetAsk((a) => (a?.n === n ? null : a));
      if (one.done) return;
      one.done = true;
      react(from, stickerToken(duet.alone), { ms: duet.aloneMs + 600 });
    }, DUET_WAIT_MS + DUET_LATE_MS);
  };
  const pairDuet = (n: string, uid: string) => {
    const one = duets.current.get(n);
    if (!one || one.done || uid === one.from) return;
    one.done = true;
    setDuetAsk((a) => (a?.n === n ? null : a));
    react(uid, stickerToken(one.duet.reply), { ms: one.duet.replyMs + 600 });
    setTimeout(() => ([[one.from, one.duet.success], [uid, one.duet.success2]] as const).forEach(([x, art]) => react(x, stickerToken(art), { ms: one.duet.successMs + 600 })), one.duet.replyMs);
  };
  const startDuet = (duet: Duet) => {
    const n = Math.random().toString(36).slice(2, 12).padEnd(4, '0');
    openDuet(n, duet, 'me');
    if (real) sendSignal({ t: 'duet', s: 'start', n, d: duet.id });
  };
  const answerDuet = () => {
    if (!duetAsk) return;
    tapHaptic();
    sendSignal({ t: 'duet', s: 'reply', n: duetAsk.n });
    setDuetAsk(null);
  };
  const onDuet = (from: string, msg: DuetSignal) => {
    if (msg.s === 'start') {
      const duet = duetOf(msg.d);
      if (!duet || !seatedKey.split(',').includes(from)) return;
      openDuet(msg.n, duet, from);
      if (amSeated) setDuetAsk({ n: msg.n, from, name: duet.ask });
      return;
    }
    const one = duets.current.get(msg.n);
    if (!one || one.done) return;
    if (msg.s === 'reply') {
      // Only the starter's phone picks: the first answer from a mic, in time.
      if (one.from !== 'me' || nowMs() > one.until || !seatedKey.split(',').includes(from)) return;
      const w = toServer(from);
      if (!w) return;
      sendSignal({ t: 'duet', s: 'done', n: msg.n, w });
      pairDuet(msg.n, from);
      return;
    }
    if (from === one.from) pairDuet(msg.n, toLocal(msg.w));
  };
  const doMove = (move: Move) => {
    if (needsMic(move) && !amSeated) return showAlert('Mikrofonda değilsin', 'Öpücük, yumruk, tükürük, tekme ve nazar boncuğu oturduğun mikrofondan yanındakine gider. Önce bir mikrofona geç.');
    if (nowMs() - (lastMoveFrom.current.get('me') ?? 0) < 1_200) return;
    lastMoveFrom.current.set('me', nowMs());
    tapHaptic();
    playMove('me', move);
    if (real) sendSignal({ t: 'act', ...move });
  };
  // Only recipients sitting on a seat get a flight; listeners see the chat line instead. `hold`: the gift first shows
  // big where it starts, and every copy then leaves at once (a send from the middle, Güncelleme 8); without it the
  // copies leave one after another.
  const flyGift = (emoji: string, count: number, toIds: string[], from: Point, giftId?: string, hold = 0) => {
    if (!visibleRef.current || settings.effectsOff || !settings.giftFx || settings.reduceMotion) return;
    // Its video plays over them itself (lib/seat-fx): no picture on its way there too.
    if (giftId && toIds.length <= SEAT_FX_MAX && giftVideoOf(giftId)?.seat && showFx(giftById(giftId)?.price ?? 0)) return;
    // A send from the middle opens with its show there: the gift big, its copies swirling out, a golden glow.
    // A gift with a full-screen video or show of its own has that as its show instead.
    if (hold && !(giftId && (giftVideoOf(giftId) || giftShowOf(giftId)))) bursts.set((b) => [...b.slice(-3), { key: `b${++burstSeq.current}`, emoji, giftId, at: from, copies: toIds.length, count, ms: hold }]);
    toIds.forEach((uid, i) =>
      viewOf(uid)?.measureInWindow((x, y, w, h) => {
        if (!w) return;
        const key = `${Date.now()}-${uid}-${Math.random()}`;
        flights.set((f) => [...f.slice(-23), { key, emoji, count, from, to: { x: x + w / 2, y: y + h / 2 }, delay: hold ? 0 : i * 90, giftId, ...(hold ? { hold } : {}) }]);
      }),
    );
  };
  /** Where a sent gift shows first and flies out from: the middle of the screen (Güncelleme 8: every gift). */
  const giftMiddle = (): Point => ({ x: win.width / 2, y: win.height * 0.42 });
  const GIFT_HOLD_MS = 950;
  /**
   * A Şanslı send's flight (the owners' sample videos, 22 Nov 2026): from the middle like every gift, but with no show
   * there first; its copies stream out one after another to every recipient at once and perch on their photo a
   * moment, then pop. A few copies each for a few recipients, one each for many.
   */
  const flyLucky = (emoji: string, toIds: string[], giftId: string) => {
    if (!visibleRef.current || settings.effectsOff || !settings.giftFx || settings.reduceMotion) return;
    const from = giftMiddle();
    const copies = toIds.length > 6 ? 1 : toIds.length > 3 ? 2 : 3;
    toIds.forEach((uid, i) =>
      viewOf(uid)?.measureInWindow((x, y, w, h) => {
        if (!w) return;
        const to = { x: x + w / 2, y: y + h / 2 };
        const add = Array.from({ length: copies }, (_, c) => ({ key: `${Date.now()}-${uid}-${c}-${Math.random()}`, emoji, count: 1, from, to, delay: c * 120 + (i % 5) * 35, giftId, perch: c === copies - 1 }));
        flights.set((f) => [...f.slice(-(40 - add.length)), ...add]);
      }),
    );
  };
  // Other people on mic send seat emoji now and then (quiet when effects are off).
  const botReactions = !real && !settings.effectsOff && visible;
  useEffect(() => {
    if (!botReactions) return;
    const t = setInterval(() => {
      const seated = seatedKey.split(',').filter(Boolean);
      if (!seated.length || Math.random() > 0.35) return;
      react(pick(seated), pick(BOT_REACTIONS));
    }, 3500);
    return () => clearInterval(t);
  // It only touches cells and refs, which are kept for good.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seatedKey, botReactions]);
  // Room PK: people on the Balkon back the competitors with gifts (prototype stand-in for other people's sends).
  // Demo only: in live mode these would be made-up gifts from real people.
  const roomPkActive = pk?.kind === 'room' && pk.status === 'active' && !liveMode() ? pk.id : null;
  useEffect(() => {
    if (!roomPkActive) return;
    const t = setInterval(() => {
      const cur = getPk().sessions.find((x) => x.id === roomPkActive); // live read, not the render-time copy
      const room = getRoom(id);
      if (!cur || cur.status !== 'active' || !room) return;
      const { micIds, balconyIds } = deriveView(room);
      const targets = micIds.filter((m) => m !== 'me' && (cur.mode === 'solo' || !!teamOf(cur, m)));
      const fans = balconyIds.filter((m) => m !== 'me');
      if (!targets.length || !fans.length || Math.random() > 0.6) return;
      const to = pick(targets);
      const from = userById(pick(fans));
      const g = pick(GIFTS.slice(0, 6));
      const tx = `BOT-${msgId()}`;
      const r = scorePk(tx, from.id, to, g.id, g.price);
      if (r?.ok) addMsg({ id: `gift:${tx}`, system: true, text: `🎁 ${from.name} → ${userById(to).name} ${g.emoji} ${g.name} · PK +${r.points}`, gift: { fromId: from.id, toIds: [to], emoji: g.emoji, name: g.name, count: 1, giftId: g.id } });
    }, 3000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomPkActive]);

  // Others also send animated reactions from their seats; they arrive over the same room bus.
  useEffect(() => {
    if (!botReactions) return;
    const t = setInterval(() => {
      const seated = seatedKey.split(',').filter(Boolean);
      const free = getAnimations().catalog.filter((a) => a.display_type === 'reaction' && a.is_free && isLive(a));
      if (!seated.length || !free.length || Math.random() > 0.4) return;
      simulateRemoteSend(id, pick(seated), pick(free).animation_id);
    }, 7000);
    return () => clearInterval(t);
  }, [seatedKey, botReactions, id]);

  // Fake "who is talking" (only drawn while the room is on screen; my ring follows audio really going out).
  useEffect(() => {
    // Server rooms: the talking rings come from the voice connection (useLiveRoomSync).
    if (!visible || real) return;
    const t = setInterval(() => {
      const next = new Set<string>();
      seatedKey.split(',').forEach((uid) => uid && !mutedUsers.has(uid) && Math.random() < 0.35 && next.add(uid));
      if (amSeated && sending && Math.random() < 0.5) next.add('me');
      talkers.set(next);
    }, 900);
    return () => clearInterval(t);
  }, [seatedKey, amSeated, sending, mutedUsers, visible, real, talkers]);

  // Fake chat, joins, leaves and (in other rooms) other people's gifts. Everyone involved is a real member of
  // the room's presence (read live from the server, not from this render).
  useEffect(() => {
    if (real) return;
    const t = setInterval(() => {
      const room = getRoom(id);
      if (!room) return;
      const others = room.members.filter((m) => m !== 'me' && !blocked.has(m));
      if (!others.length) return;
      const u = userById(pick(others));
      if (slowMode && Math.random() < 0.6) return;
      const r = Math.random();
      if (r < 0.2) {
        if (isOwn && room.members.length >= myRoom.limit) return;
        const guest = newGuest(id);
        if (!joinPresence(id, guest, { eventId: `join:${guest}` }).ok) return;
        arrivals.set(guest, Date.now());
        const g = userById(guest);
        addMsg({ system: true, join: true, about: g.id, text: `${g.name} odaya girdi${isOwn && myRoom.joinSounds ? ' 🔔' : ''}` });
        // Some joiners own an entry effect; show it if nothing else is playing.
        if (visibleRef.current && entryOn && Math.random() < 0.4) {
          const ride = Math.random() < 0.3 ? pick(BOT_RIDES) : undefined;
          const show: EntryShow = { name: g.name, avatar: g.avatar, fx: pick(BOT_ENTRY_FX), ride: ride?.emoji, rideArt: storeArtOf(ride?.id), badge: g.vip ? 'VIP' : undefined };
          setEntries((l) => (l.now ? l : pushEntry(l, { id: `in:${guest}`, who: [guest], show })));
        }
        gainXp(5);
        setGoal((gl) => (gl && gl.kind === 'join' ? { ...gl, progress: gl.progress + 1 } : gl));
      } else if (r < 0.28) {
        // Someone on the Balkon leaves (never the owner or a manager; mics stay as they are).
        const leaving = deriveView(room).balconyIds.filter((m) => m !== 'me' && m !== room.ownerId && !room.adminIds.includes(m));
        if (leaving.length) leavePresence(id, pick(leaving), `leave:${msgId()}`);
      } else if (r < 0.32) {
        setGoal((g) => (g && g.kind === 'like' ? { ...g, progress: g.progress + 1 } : g));
        addMsg({ system: true, text: `❤️ ${u.name} odayı beğendi` });
      } else if (r < 0.37 && !isOwn) {
        const g = pick(GIFTS.slice(0, 5));
        const tx = `BOT-${msgId()}`;
        addContrib(u.id, g.price);
        logGift(u.id, hostId, g, 1);
        addMsg({ id: `gift:${tx}`, system: true, text: `🎁 ${u.name} → ${userById(hostId).name} ${g.emoji} ${g.name}`, gift: { fromId: u.id, toIds: [hostId], emoji: g.emoji, name: g.name, count: 1, giftId: g.id } });
        scorePk(tx, u.id, hostId, g.id, g.price);
        flyGift(g.emoji, 1, [hostId], giftMiddle(), g.id, GIFT_HOLD_MS);
      } else {
        addMsg({ userId: u.id, text: pick(BOT_LINES) });
      }
    }, 3500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, slowMode, words]);

  // Own room: listeners send gifts (host earns diamonds, room earns XP) and ask to speak.
  useEffect(() => {
    if (!isOwn) return;
    const gifts = setInterval(() => {
      const room = getRoom(id);
      const fans = room ? deriveView(room).balconyIds.filter((m) => m !== 'me') : [];
      if (!fans.length) return;
      const from = userById(pick(fans));
      const tx = `BOT-${msgId()}`;
      const gift = GIFTS.find((g) => g.price === pick(INCOMING_GIFT_POOL)) ?? GIFTS[0];
      receiveDiamonds(gift.price, 'Hediye', from.id, { id: gift.id, name: gift.name, emoji: gift.emoji, count: 1 });
      // Owner bonus is calculated separately and never reduces the streamer's earnings.
      const ownerBonus = Math.round(gift.price * RULES.roomOwnerBonus);
      if (ownerBonus > 0) receiveDiamonds(ownerBonus, 'Oda sahibi bonusu', from.id);
      gainXp(gift.price);
      addContrib(from.id, gift.price);
      logGift(from.id, 'me', gift, 1);
      flyGift(gift.emoji, 1, ['me'], giftMiddle(), gift.id, GIFT_HOLD_MS);
      if (gift.price >= 50 && showFx(gift.price) && visibleRef.current) playGiftFx(gift, from.id, ['me'], 1);
      addMsg({ id: `gift:${tx}`, system: true, text: `🎁 ${from.name} sana ${gift.emoji} ${gift.name} gönderdi! (+${gift.price} 💎)`, gift: { fromId: from.id, toIds: ['me'], emoji: gift.emoji, name: gift.name, count: 1, giftId: gift.id } });
      scorePk(tx, from.id, 'me', gift.id, gift.price);
    }, 6000);
    const songs = setInterval(() => {
      if (roomType !== 'music') return;
      setMusicRequests((r) => (r.length >= 3 ? r : [...r, { track: pick(MUSIC_CATALOG), by: pick(USERS).id }]));
    }, 15_000);
    return () => {
      clearInterval(gifts);
      clearInterval(songs);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwn]);

  // People on the Balkon want a mic now and then. Queue on: they ask, and the owner/admins approve in
  // "Konuşmacı kuyruğu". Queue off: they take a free mic themselves (one is always left for others).
  useEffect(() => {
    if (real) return;
    const t = setInterval(() => {
      const room = getRoom(id);
      if (!room || !isOnline()) return;
      const pool = deriveView(room).balconyIds.filter((m) => m !== 'me');
      if (micQueue) {
        if (!canManage) return;
        setRequests((r) => {
          if (r.length >= 4) return r;
          const free = pool.filter((x) => !r.includes(x));
          return free.length ? [...r, pick(free)] : r;
        });
        return;
      }
      const seat = freeSeat(room);
      const spare = room.seats.filter((s, i) => i > 0 && !s && !room.locked.includes(i)).length;
      if (seat < 0 || spare < 2 || !pool.length || Math.random() > 0.4) return;
      const uid = pick(pool);
      takeSeat(id, uid, seat);
    }, 12_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, micQueue, canManage]);
  // Speak requests only for people still on the Balkon: whoever got a mic or left the room drops out.
  const balconyQueue = balconyOnly(requests, view);
  if (balconyQueue.length !== requests.length) setRequests(balconyQueue);
  // A server room: the people the server has in its queue, minus anyone already on a mic.
  const queue = real ? serverQueue.filter((uid) => !view.micIds.includes(uid)) : balconyQueue;

  // A server room's poll (server/api/room-social.mjs): one per room, one vote each, the same results on every phone.
  // A closed poll leaves the screen on its ✕ or a minute after it closed (owners, 11 Dec 2026: it stayed on the screen).
  const [hiddenPoll, setHiddenPoll] = useState<string | null>(null);
  const anyPoll = real ? serverPoll.poll : poll;
  const shownPoll = anyPoll && !(anyPoll.closed && anyPoll.id === hiddenPoll) ? anyPoll : null;
  const closedPollId = anyPoll?.closed ? anyPoll.id : null;
  useEffect(() => {
    if (!closedPollId) return;
    const t = setTimeout(() => setHiddenPoll(closedPollId), 60_000);
    return () => clearTimeout(t);
  }, [closedPollId]);
  const pollAction = (failTitle: string, run: () => Promise<api.ServerPoll>, then?: () => void) => {
    if (offlineBlocked()) return;
    staffAction(failTitle, run, (p) => (serverPoll.put(p), then?.()));
  };
  /** True once the server started it; false keeps the sheet open with what was typed. */
  const startPoll = async (question: string, options: string[], seconds: number, liveResults: boolean): Promise<boolean> => {
    if (offlineBlocked()) return false;
    try {
      serverPoll.put(await api.startRoomPoll(id, { question, options, seconds, live: liveResults }));
      setPanel(null);
      return true;
    } catch (e) {
      errorHaptic();
      showAlert('Anket başlatılamadı', errorText(e));
      return false;
    }
  };
  const votePoll = (option: number) => {
    const pid = serverPoll.serverId;
    if (pid !== null) pollAction('Oy verilemedi', () => api.voteRoomPoll(pid, option));
  };
  const closePoll = () => {
    const pid = serverPoll.serverId;
    const question = shownPoll?.question ?? '';
    if (pid !== null) pollAction('Anket kapatılamadı', () => api.closeRoomPoll(pid), () => logMod('Anketi kapattı', question));
  };
  // Everyone in the room hears of a new poll once (the one already open on entering is just shown).
  const livePollId = real ? (serverPoll.poll?.id ?? null) : null;
  const livePollQuestion = serverPoll.poll?.question ?? '';
  const pollReady = serverPoll.ready;
  const pollSeen = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!real || !pollReady) return;
    if (pollSeen.current !== undefined && livePollId && livePollId !== pollSeen.current) sysNote(`📊 Anket başladı: ${livePollQuestion}`);
    pollSeen.current = livePollId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [real, pollReady, livePollId]);

  // Poll clock + simulated votes.
  const pollOpen = !!poll && !poll.closed;
  useEffect(() => {
    if (!pollOpen || real) return;
    const t = setInterval(
      () =>
        setPoll((p) => {
          if (!p || p.closed) return p;
          const options = p.options.map((o) => (Math.random() < 0.4 ? { ...o, votes: o.votes + 1 } : o));
          return p.endsIn > 1 ? { ...p, options, endsIn: p.endsIn - 1 } : { ...p, options, endsIn: 0, closed: true };
        }),
      1000,
    );
    return () => clearInterval(t);
  }, [pollOpen, real]);

  // Goal clock.
  const goalLive = !!goal && goal.endsIn > 0 && goal.progress < goal.target;
  useEffect(() => {
    if (!goalLive) return;
    const t = setInterval(() => setGoal((g) => (g ? { ...g, endsIn: Math.max(0, g.endsIn - 1) } : g)), 1000);
    return () => clearInterval(t);
  }, [goalLive]);

  // Q&A rooms: listeners send questions.
  useEffect(() => {
    if (roomType !== 'qa' || real) return;
    const t = setInterval(() => setQuestions((q) => (q.length > 8 ? q : [...q, { id: msgId(), userId: pick(USERS).id, text: pick(QUESTIONS), picked: false }])), 9000);
    return () => clearInterval(t);
  }, [roomType, real]);

  // Speaker queue for me in someone else's room: position moves up, then I get a mic if one is free.
  const inQueue = myQueuePos !== null;
  useEffect(() => {
    if (!inQueue || real) return;
    const t = setInterval(() => setMyQueuePos((p) => (p === null ? p : Math.max(0, p - 1))), 3000);
    return () => clearInterval(t);
  }, [inQueue, real]);
  // The first free mic for anyone but the owner: mic 1 last, and not while the owner keeps it (lib/crown-seat).
  const freeSeatIndex = freeMic(allSeats, lockedSeats, !crownKept);
  // My turn came and a mic is free: the room's host approves the request and seats me (presence server).
  const queueReady = myQueuePos === 0 && freeSeatIndex >= 0 && !offline;
  useEffect(() => {
    if (!queueReady || real) return;
    const t = setTimeout(() => {
      const r = seatBy(id, hostId, 'me', freeSeatIndex);
      if (!r.ok) return;
      setMyQueuePos(null);
      setMicOn(true);
      addMsg({ system: true, text: `✅ Oda yönetimi mikrofon isteğini onayladı` });
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueReady, freeSeatIndex]);

  // Shared music clock.
  const musicPlaying = !real && musicEnabled && music.playing && music.queue.length > 0;
  useEffect(() => {
    if (!musicPlaying) return;
    const t = setInterval(
      () =>
        setMusic((m) => {
          const track = m.queue[0];
          if (!track) return m;
          if (m.position + 1 < track.seconds) return { ...m, position: m.position + 1 };
          const rest = m.queue.slice(1);
          return { queue: rest, playing: rest.length > 0, position: 0 };
        }),
      1000,
    );
    return () => clearInterval(t);
  }, [musicPlaying]);

  // PK status changes announced in the room chat.
  const pkKey = lastPk ? `${lastPk.id}:${lastPk.status}` : '';
  useEffect(() => {
    if (lastPk) {
      const label = modeLabel(lastPk);
      const text: Partial<Record<typeof lastPk.status, string>> = {
        invite: `📨 ${label} daveti gönderildi · ${lastPk.durationMin} dk`,
        prep: `⏳ ${label} hazırlanıyor · ${lastPk.durationMin} dk`,
        active: lastPk.mode === 'solo' ? `🎤 ${label} başladı!` : `⚔️ ${label} başladı!`,
        // The result the screen shows, kept in the chat after it closes (owner, 28 Dec 2026).
        done: pkResultLine(lastPk, nameOf) ?? undefined,
        cancelled: `✖️ ${label} başlamadı/iptal edildi`,
      };
      // Keyed by PK and status: the same change is announced once.
      // An end is told only to whoever saw the PK run in this visit.
      if (text[lastPk.status] && (pkTicking(lastPk) || watchedPks.has(lastPk.id))) feed.set((m) => mergeFeed(m, [{ id: `pk:${pkKey}`, system: true, at: Date.now(), text: text[lastPk.status]!, ...(lastPk.status === 'done' && { tone: 'pk' as const }) }]));
    }
    // `pkKey` is the PK and its status: a score alone announces nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pkKey, feed]);

  // --- Seat actions ------------------------------------------------------------
  // Used for people who asked to speak (their request is their consent); everyone else gets a mic invite.
  const placeOnSeat = (userId: string, target?: number): boolean => {
    if (offlineBlocked()) return false;
    const free = target !== undefined && allSeats[target] === null ? target : freeMic(allSeats, lockedSeats, !crownKept || userId === hostId);
    const why = allSeats.includes(userId) ? `${userById(userId).name} zaten mikrofonda.` : free < 0 ? `Boş koltuk yok: bu oda ${capacity} mikrofonlu.` : null;
    const r = why ? { ok: false as const, reason: why } : seatBy(id, 'me', userId, free);
    if (!r.ok) {
      showAlert('Mikrofona alınamadı', r.reason);
      return false;
    }
    return true;
  };
  const removeFromSeat = (userId: string) => leaveSeat(id, userId);
  // A mic asked of the server and not answered yet: a second tap waits for it.
  const seatAsking = useRef(false);
  const sitMe =(index: number) => {
    if (devicesBusy() || offlineBlocked()) return;
    if (afkHoldMin() > 0) return showAfkHold();
    // I picked a mic myself: the owner's own seat of the first moments (below) doesn't pull me off it.
    ownerEntry.current = false;
    // From one mic to another (the Patron seat included) the mic stays as it was: off stays off, on stays on.
    const wasOnMic = amSeated;
    // The owner's own tap on the crowned mic (lib/crown-seat): whoever sits there makes way to a free mic (the one
    // the owner leaves counts), else to the Balkon; the server moves them and every phone hears it ('ownerSeat').
    const there = getRoom(id)?.seats[index];
    const bumped = index === 0 && hostId === 'me' && !!there && there !== 'me' ? there : null;
    const bump = bumped ? bumpMic(allSeats, lockedSeats, mySeat) : null;
    const sit = () => {
      // The owner on their locked mic 1: the server lifted the lock (rooms.mjs unlockCrown); the room's news follows.
      if (real && index === 0 && hostId === 'me' && getRoom(id)?.locked.includes(0)) setLocks(id, getRoom(id)!.locked.filter((s) => s !== 0));
      if (bumped && getRoom(id)?.seats[0] === bumped) {
        leaveSeat(id, bumped);
        if (bump !== null) takeSeat(id, bumped, bump);
        // A server room's line comes with the server's packet, to every phone.
        if (!real) addMsg({ system: true, text: crownBumpLine(userById(bumped).name, bump) });
      }
      const r = takeSeat(id, 'me', index);
      if (!r.ok) return showAlert('Bu mikrofona geçilemedi', r.reason);
      if (!wasOnMic) setMicOn(true);
    };
    if (!real) return sit();
    // A server room: the server takes the mic first (server/api/rooms.mjs ownSeat), against the voice server's own list,
    // one seat change at a time. A phone that sat on a mic it only thought free (still connecting, or two at once) spoke
    // from a mic the other phones drew someone else on: heard, never seen (owners, 12 Dec 2026, ARTEMİS AJANS).
    if (there && there !== 'me' && !bumped) return showAlert('Bu mikrofona geçilemedi', 'Bu mikrofon dolu.');
    if (seatAsking.current) return;
    seatAsking.current = true;
    void roomSeat(id, { action: 'take', seat: index, tap: true, ...(bump !== null && { bump }) })
      // The answer after I left the room: no mic is opened and nothing is said.
      .then(() => gone.current || sit(), (e) => {
        if (gone.current) return;
        errorHaptic();
        showAlert('Bu mikrofona geçilemedi', errorText(e));
      })
      .finally(() => (seatAsking.current = false));
  };
  /**
   * Own server room, just connected: the owner takes mic 1 through the server (rooms.mjs ownSeat) when it is empty, else
   * the first free mic (lib/crown-seat entryMic). Nobody is moved for it, whoever sits on mic 1 stays there with their
   * camera (owner, 1 Jan 2027); with no free mic the owner waits in the Balkon and can still take mic 1 by a tap
   * ("Koltuğuma geç"). A moment's wait first, so lib/live/room has drawn the voice server's list.
   */
  const meJoinedAt = roomMeta.meJoinedAt;
  useEffect(() => {
    if (!real || !ownerEntry.current || !(meJoinedAt > 0)) return;
    const t = setTimeout(() => {
      if (!ownerEntry.current || seatAsking.current) return;
      ownerEntry.current = false;
      const r = getRoom(id);
      // Locked mic 1: the owner sitting there lifts the lock (server/api/rooms.mjs unlockCrown).
      if (!r || r.seats.includes('me')) return;
      const seat = entryMic(r.seats, r.locked);
      if (seat === null) return;
      seatAsking.current = true;
      void roomSeat(id, { action: 'take', seat })
        .then(
          () => {
            if (gone.current) return;
            if (seat === 0 && getRoom(id)?.locked.includes(0)) setLocks(id, getRoom(id)!.locked.filter((s) => s !== 0));
            if (takeSeat(id, 'me', seat).ok && !getSession().session?.recovered) setMicWant(true);
          },
          // Refused (taken meanwhile, locked): the owner stays off the mic, as anyone whose tap was refused.
          () => {},
        )
        .finally(() => (seatAsking.current = false));
    }, OWNER_ENTRY_WAIT_MS);
    return () => clearTimeout(t);
    // Once per connection; the rest is read when it runs.
  }, [real, id, meJoinedAt]);
  /** The holder goes back to the Patron seat: they leave their numbered mic, the mic stays as it was. */
  const sitOnPatron = () => {
    if (bossHolder !== 'me' || mySeat < 0 || devicesBusy() || offlineBlocked()) return;
    leaveSeat(id, 'me');
  };

  // Room membership: a server room asks the server (open: at once; apply: the owner or admins answer). A sample
  // room takes members by its own rule (lib/room-follow demoJoinMode); its application is accepted a moment later.
  const joinMode = real ? (liveRules?.joinMode ?? 'open') : isOwn ? myRoom.joinMode : demoJoinMode(base!);
  const joinRoom = () => {
    if (real) {
      if (membership !== 'none' || offlineBlocked()) return;
      return staffAction('Üye olunamadı', () => api.joinRoomMembers(id), (r) => {
        setMembership(r.status);
        addMsg({ system: true, text: r.status === 'member' ? `✅ ${title} odasının üyesi oldun` : '📝 Oda üyeliği başvurun gönderildi' });
        loadMembers();
      });
    }
    if (membership !== 'none') return;
    if (joinMode === 'open') {
      setMembership('member');
      return addMsg({ system: true, text: `✅ ${title} odasının üyesi oldun` });
    }
    setMembership('pending');
    addMsg({ system: true, text: '📝 Oda üyeliği başvurun gönderildi' });
    demoApproval.current = setTimeout(() => {
      setMembership('member');
      addMsg({ system: true, text: `✅ ${title} odasının üyesi oldun` });
      notify({ kind: 'social', icon: 'home', title: 'Oda üyeliğin onaylandı', body: title, href: `/oda/${id}` });
    }, 2000);
  };
  // Leaves the room's members, or takes a waiting application back.
  const leaveMembers = () => {
    if (membership !== 'member' && membership !== 'pending') return;
    const line = membership === 'member' ? `${title} odasının üyeliğinden ayrıldın` : 'Üyelik başvurunu geri çektin';
    if (real) return memberCall(membership === 'member' ? 'Üyelikten ayrılınamadı' : 'Başvuru geri çekilemedi', () => api.leaveRoomMembers(id), line, () => setMembership('none'));
    if (demoApproval.current) clearTimeout(demoApproval.current);
    setMembership('none');
    addMsg({ system: true, text: line });
  };

  /** The Patron seat opens its sheet: the seat as I see it, the rules and the gift sheet (components/room/owner). */
  const onBossPress = () => setBossSheet(true);
  /**
   * Davet mode's seat (the owner seats someone or takes them off) and the holder getting up: the server decides in a
   * server room and every phone follows its packets; the demo keeps its own.
   */
  const bossAction = (body: api.BossAction) => {
    setBossSheet(false);
    if (offlineBlocked()) return;
    if (real) {
      const failTitle = body.action === 'leave' ? 'Koltuktan kalkılamadı' : body.action === 'clear' ? 'Koltuktan indirilemedi' : 'Koltuğa oturtulamadı';
      return staffAction(failTitle, () => api.roomBoss(id, body), (r) => {
        putRoomAnswer(r);
        setRoomEdits((n) => n + 1);
      });
    }
    if (body.action === 'seat') {
      if (demoBoss && demoBoss.holder !== body.user) bossNote('removed', demoBoss.holder);
      setDemoBoss({ holder: body.user, since: nowMs(), until: null, spent: 0 });
      bossNote('sat', body.user);
      return logMod('Patron koltuğuna oturttu', nameOfSeat(body.user));
    }
    if (!demoBoss) return;
    bossNote(body.action === 'leave' ? 'left' : 'removed', demoBoss.holder);
    if (body.action === 'clear') logMod('Patron koltuğundan indirdi', nameOfSeat(demoBoss.holder));
    setDemoBoss(null);
  };
  // Davet mode: whom the owner may seat (the people in the room now, not the holder or anyone kept out).
  const bossPicks: BossPick[] =
    bossSheet && bossMode === 'invite' && myRole === 'owner'
      ? live.members.filter((u) => u !== 'me' && u !== bossHolder && !kicked.has(u)).slice(0, 60).map((u) => ({ id: u, name: userById(u).name, avatar: userById(u).avatar }))
      : [];

  // --- Seat menu (opens next to the seat). Managers act only on lower roles; every action is logged. ---
  /** The mic someone is on as the room is now (-1: none), for a press on a menu or card opened a while ago. */
  const seatNow = (uid: string) => (getRoom(id)?.seats ?? []).indexOf(uid);
  const openSeatMenu = (index: number, title: string, items: SeatMenuItem[]) => {
    const v = rowSlots.get(index) ?? seatSlots.get(index);
    if (!v) return setSeatMenu({ anchor: { x: win.width / 2 - 30, y: win.height / 3, w: 60, h: 60 }, title, items });
    v.measureInWindow((x, y, w, h) => setSeatMenu({ anchor: { x, y, w, h }, title, items }));
  };
  // Server room: a staff action goes to the server first (lib/live/room-staff), which checks the roles and
  // carries it out on the voice connection; this phone shows it once the server said yes.
  const staffAction = <T,>(failTitle: string, run: () => Promise<T>, then: (r: T) => void) =>
    void run().then(then, (e) => {
      errorHaptic();
      showAlert(failTitle, errorText(e));
    });
  const seatCall = (failTitle: string, body: SeatAction, then: () => void) => staffAction(failTitle, () => roomSeat(id, body), then);
  // A member change in a server room: then the list is read again (and a line in the chat, if any).
  const memberCall = <T,>(failTitle: string, run: () => Promise<T>, line?: string, then?: () => void) => {
    if (offlineBlocked()) return;
    staffAction(failTitle, run, () => {
      if (line) addMsg({ system: true, text: line });
      then?.();
      loadMembers();
    });
  };
  // The mic queue of a server room; the room metadata then shows every phone who waits.
  const queueCall = (failTitle: string, body: QueueAction, then: (queue: string[]) => void) => {
    if (offlineBlocked()) return;
    staffAction(failTitle, () => roomQueue(id, body), (r) => then(r.queue));
  };
  const leaveQueue = () => (real ? queueCall('Kuyruktan çıkılamadı', { action: 'leave' }, () => sysNote('Mikrofon kuyruğundan çıktın')) : setMyQueuePos(null));
  const toggleLock = (index: number, lock: boolean) => {
    if (offlineBlocked()) return;
    if (real)
      return seatCall(lock ? 'Mikrofon kilitlenemedi' : 'Kilit açılamadı', { action: lock ? 'lock' : 'unlock', seat: index }, () =>
        logMod(lock ? 'Mikrofonu kilitledi' : 'Mikrofon kilidini açtı', `${index + 1}. koltuk`),
      );
    const next = lock ? [...new Set([...lockedSeats, index])] : lockedSeats.filter((x) => x !== index);
    if (isOwn) updateMyRoom({ lockedSeats: next });
    else setLocalLocks(next);
    logMod(lock ? 'Mikrofonu kilitledi' : 'Mikrofon kilidini açtı', `${index + 1}. koltuk`);
  };
  // Kick: validated by the presence server (role, target), then the person leaves with a short re-entry ban.
  // Not a permanent block: after the ban they can come back under the room's normal rules.
  const kickFromRoom = (uid: string) => {
    if (offlineBlocked()) return;
    const u = userById(uid);
    const user = real ? toServer(uid) : null;
    if (real) {
      if (!user) return;
      return staffAction('Odadan çıkarılamadı', () => roomBan(id, user, KICK_BAN_MIN), () => {
        // The server took them out of the voice room; the short ban here keeps them off this screen meanwhile.
        kick(id, 'me', uid, KICK_BAN_MIN);
        staff.reload();
        addMsg({ system: true, text: `${u.name} odadan çıkarıldı · ${KICK_BAN_MIN} dk giriş yasağı` });
        logMod('Odadan çıkardı', u.name, `${KICK_BAN_MIN} dk giriş yasağı`);
      });
    }
    const r = kick(id, 'me', uid, KICK_BAN_MIN);
    if (!r.ok) {
      logMod('Reddedilen deneme: odadan çıkarma', u.name, r.reason);
      return showAlert('Odadan çıkarılamadı', r.reason);
    }
    setBans((b) => [...b.filter((x) => x.userId !== uid), { userId: uid, until: `${KICK_BAN_MIN} dk` }]);
    addMsg({ system: true, text: `${u.name} odadan çıkarıldı · ${KICK_BAN_MIN} dk giriş yasağı` });
    logMod('Odadan çıkardı', u.name, `${KICK_BAN_MIN} dk giriş yasağı`);
  };
  // Test panel: the host removes me, as the server would, so the session ends for a reason I didn't choose.
  const kickMeTest = () => {
    if (myRole === 'owner') return showAlert('Kendi odandasın', 'Oda sahibini kimse odadan çıkaramaz. "Sunucu odayı kapatsın" ile oturumun bitişini deneyebilirsin.');
    const r = kick(id, hostId, 'me', KICK_BAN_MIN);
    if (!r.ok) showAlert('Yapılamadı', r.reason);
  };
  // Cilveli Mod: the person's count starts again from now (till 00:00, when everyone's does).
  const confirmCilveReset = (uid: string) => {
    const name = uid === 'me' ? app.me.name : userById(uid).name;
    showAlert('Cilve sıfırlansın mı?', `${uid === 'me' ? 'Bugünkü cilven' : name + ' adlı kişinin bugünkü cilvesi'} sıfırlanır ve şu andan itibaren yeniden sayılır.`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Sıfırla',
        style: 'destructive',
        onPress: () =>
          void resetCilve(id, toServer(uid) ?? '').then((r) => {
            if (!r.ok) return showAlert('Cilve sıfırlanamadı', r.reason);
            addMsg({ system: true, text: uid === 'me' ? `💗 ${name} kendi cilvesini sıfırladı` : `💗 ${name} adlı kişinin cilvesi sıfırlandı` });
            logMod('Cilveyi sıfırladı', name);
          }),
      },
    ]);
  };
  const confirmKick = (uid: string) =>
    showAlert('Odadan çıkarılsın mı?', `${userById(uid).name} ${KICK_BAN_MIN} dk odaya giremez.`, [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Odadan çıkar', style: 'destructive', onPress: () => kickFromRoom(uid) },
    ]);
  // Kara liste: kept out of the room for good (the server's room ban without an end).
  const blacklistPerson = (uid: string) => {
    if (offlineBlocked()) return;
    const u = userById(uid);
    const target = real ? toServer(uid) : null;
    if (real)
      return target
        ? staffAction('Kara listeye eklenemedi', () => roomBan(id, target, null), () => {
            kick(id, 'me', uid, null);
            staff.reload();
            addMsg({ system: true, text: `${u.name} oda kara listesine eklendi` });
            logMod('Kara listeye ekledi', u.name, 'kalıcı');
          })
        : undefined;
    const r = kick(id, 'me', uid, null);
    if (!r.ok) return showAlert('Kara listeye eklenemedi', r.reason);
    updateMyRoom({ blacklist: [...new Set([...myRoom.blacklist, uid])], memberIds: myRoom.memberIds.filter((x) => x !== uid) });
    addMsg({ system: true, text: `${u.name} oda kara listesine eklendi` });
    logMod('Kara listeye ekledi', u.name, 'kalıcı');
  };
  /**
   * "Yönet" on a person card opened anywhere but their seat: a line in the chat ("X odaya girdi"), the lists, the
   * contribution board. The room's staff keep it for someone who already left (owners, 13 Dec 2026: "küfür edip
   * çıktığında oda yöneticisi artık yönetemiyor"): sustur, odadan at (a short entry ban), kara liste. The server takes
   * these whether or not the person is in the room.
   */
  const canManageOffSeat = (uid: string) => canManage && uid !== 'me' && uid !== hostId && (!real || !!toServer(uid));
  const manageOffSeat = (uid: string) => {
    const u = userById(uid);
    if (myRank <= rankOf(uid)) {
      logMod('Reddedilen deneme: üst role müdahale', u.name);
      return showAlert('Yetki yok', `${rankOf(uid) === 3 ? 'Oda sahibini' : 'Aynı veya üst rolü'} indiremez, atamaz, susturamazsın.`);
    }
    setSheet({
      title: u.name,
      options: [
        ...(real ? [{ label: 'Süreli sustur', icon: 'timer-outline' as const, onPress: () => roomMute.start(uid, u.name) }] : []),
        { label: `Odadan at · ${KICK_BAN_MIN} dk giriş yasağı`, icon: 'exit-outline' as const, destructive: true, onPress: () => confirmKick(uid) },
        { label: 'Kara listeye ekle', icon: 'ban-outline' as const, destructive: true, onPress: () => blacklistPerson(uid) },
      ],
    });
  };
  // Server room: switching someone's mic off is a room voice mute the server enforces (components/room/room-mute,
  // asks for how long); switching it back on lifts that mute.
  const serverMicMute = (uid: string, name: string, mute: boolean) => {
    if (mute) return void roomMute.start(uid, name, 'voice');
    const sanction = staff.voiceMutes.get(uid);
    if (!sanction) return showAlert('Susturma kaldırılamadı', 'Bu susturma şu an bulunamadı. Biraz sonra tekrar dene.');
    staffAction('Susturma kaldırılamadı', () => roomUnmute(sanction), () => {
      staff.reload();
      addMsg({ system: true, text: `${name} mikrofonda yeniden konuşabilir` });
      logMod('Mikrofonunu açtı', name);
    });
  };
  // Server room: the people kept out (a kick or the blacklist), as the server lists them; staff let them back in.
  const openBans = () => {
    setPanel(null);
    const list = staff.bans ?? [];
    if (!list.length) return showAlert('Giriş yasağı yok', 'Bu odada şu an giriş yasağı olan kimse yok.');
    setSheet({
      title: 'Giriş yasakları',
      options: list.map((b) => {
        const lift = () => {
          const user = toServer(b.uid);
          if (!user || offlineBlocked()) return;
          staffAction('Yasak kaldırılamadı', () => roomUnban(id, user), () => {
            staff.reload();
            addMsg({ system: true, text: `${b.name} odaya yeniden girebilir` });
            logMod('Giriş yasağını kaldırdı', b.name);
          });
        };
        return {
          label: `${b.name} · ${b.until === null ? 'kara liste' : `${banLeft(b.until)} kaldı`} · yasağı kaldır`,
          icon: 'lock-open-outline' as const,
          onPress: lift,
          swipe: { label: 'Yasağı kaldır', onPress: lift },
        };
      }),
    });
  };
  // As many Süper Yönetici as the level has (the panel's Oda seviyeleri; the server refuses more): while others fill it
  // the button stays and says why instead of asking the server.
  const superTakenBy = (uid: string) => {
    const others = superIds.filter((x) => x !== uid);
    return others.length >= liveSuperCap(level) ? (others[0] ?? null) : null;
  };
  const superFull = (holder: string) =>
    showAlert(
      'Süper Yönetici dolu',
      liveSuperCap(level) === 1
        ? `Bu odada zaten bir Süper Yönetici var (${userById(holder).name}); önce onu Yönetici yap.`
        : `Lv.${level} odada en fazla ${liveSuperCap(level)} Süper Yönetici olabilir; önce birini Yönetici yap.`,
    );
  // Server room: the admins and their rank, as the server lists them. The owner changes a rank or takes it away.
  const dropAdmin = (uid: string) => {
    const target = toServer(uid);
    if (!target || offlineBlocked()) return;
    const name = userById(uid).name;
    staffAction('Yönetici değişmedi', () => roomSetAdmin(id, target, false), () => {
      staff.reload();
      logMod('Yöneticilikten aldı', name);
      addMsg({ system: true, text: `${name} artık yönetici değil` });
    });
  };
  const openAdmins = () => {
    setPanel(null);
    const list = staff.admins;
    if (!list.length) return showAlert('Yönetici yok', myRank === 3 ? 'Koltuktaki birine dokunup "Yönetici yap" diyebilirsin.' : 'Bu odanın henüz yöneticisi yok.');
    const label = (uid: string) => `${userById(uid).name} · ${superIds.includes(uid) ? 'Süper Yönetici' : 'Yönetici'}`;
    setSheet({
      title: 'Oda yöneticileri',
      options: list.map((uid) => ({
        label: label(uid),
        icon: superIds.includes(uid) ? ('star-outline' as const) : ('shield-half-outline' as const),
        // iPhone's own way (owners, 24 Dec 2026): swipe the person to the left.
        swipe: myRank === 3 && toServer(uid) ? { label: 'Yöneticilikten al', onPress: () => dropAdmin(uid) } : undefined,
        onPress: () => {
          const target = toServer(uid);
          if (myRank !== 3 || !target) return;
          const name = userById(uid).name;
          const isSuper = superIds.includes(uid);
          const holder = isSuper ? null : superTakenBy(uid);
          // ActionSheet calls onClose (back to the settings) and then this: the person's sheet replaces the list
          // instead, and closing it goes back to the settings.
          setPanel(null);
          menuReturn.current.push('settings');
          setSheet({
            title: label(uid),
            options: [
              {
                label: isSuper ? 'Süper Yöneticilikten al' : holder ? 'Süper Yönetici yap (dolu)' : 'Süper Yönetici yap',
                icon: 'star-half-outline' as const,
                onPress: () => {
                  if (holder) return superFull(holder);
                  if (offlineBlocked()) return;
                  staffAction('Yetki değişmedi', () => roomSetAdmin(id, target, true, !isSuper), () => {
                    staff.reload();
                    logMod(isSuper ? 'Süper Yöneticilikten aldı' : 'Süper Yönetici yaptı', name);
                  });
                },
              },
              {
                label: 'Yöneticilikten al',
                icon: 'remove-circle-outline' as const,
                onPress: () => dropAdmin(uid),
              },
            ],
          });
        },
      })),
    });
  };
  // Server room, owner only: make someone DJ or take it back. The level's DJ count is checked here and on the server.
  const setDj = (uid: string, on: boolean) => {
    const target = toServer(uid);
    if (!target || offlineBlocked()) return;
    const name = userById(uid).name;
    if (on && djIds.length >= djCapacity(level)) return showAlert('DJ kontenjanı dolu', `Lv.${level} odada en fazla ${djCapacity(level)} DJ olur.`);
    staffAction('DJ değişmedi', () => roomSetDj(id, target, on), () => {
      staff.reload();
      logMod(on ? 'DJ yaptı' : 'DJ’likten aldı', name);
      addMsg({ system: true, text: on ? `🎧 ${name} odanın DJ’i oldu` : `${name} artık DJ değil` });
    });
  };
  // Server room, owner: the DJs (take it back), and someone in the room to make DJ.
  const openDjs = () => {
    setPanel(null);
    const max = djCapacity(level);
    const inRoom = [...new Set([...seatedOthers, ...audience.map((u) => u.id)])].filter((uid) => !!toServer(uid) && uid !== hostId && !adminIds.includes(uid) && !djIds.includes(uid));
    const pickNew = () => {
      setPanel(null);
      menuReturn.current.push('settings');
      if (!inRoom.length) return showAlert('Odada uygun kimse yok', 'DJ yapmak istediğin kişi odada olmalı. Yöneticiler zaten müzik çalabilir.');
      setSheet({ title: 'Kimi DJ yapalım?', options: inRoom.slice(0, 30).map((uid) => ({ label: userById(uid).name, icon: 'person-add-outline' as const, onPress: () => setDj(uid, true) })) });
    };
    setSheet({
      title: `DJ’ler · ${djIds.length}/${max}`,
      options: [
        ...djIds.map((uid) => ({ label: `${userById(uid).name} · DJ’likten al`, icon: 'remove-circle-outline' as const, onPress: () => setDj(uid, false), swipe: { label: 'DJ’likten al', onPress: () => setDj(uid, false) } })),
        ...(djIds.length < max ? [{ label: 'DJ ekle (odadakilerden)', icon: 'add-circle-outline' as const, onPress: pickNew }] : []),
      ],
    });
  };
  const sendMicInvite = (uid: string, seat?: number) => {
    if (offlineBlocked()) return false;
    // A server room: the server checks the rights (as for moving someone to a mic) and tells the invited phone.
    if (real) {
      const target = toServer(uid);
      if (!target) return false;
      const name = userById(uid).name;
      staffAction('Davet gönderilemedi', () => api.sendMicInvite(id, target, seat), () => {
        reloadInvites();
        logMod('Mikrofona davet etti', name);
        addMsg({ system: true, text: `🎙️ ${name} mikrofona davet edildi · yanıtı bekleniyor` });
      });
      return true;
    }
    const r = inviteToMic(id, 'me', uid, seat);
    if (!r.ok) {
      showAlert('Davet gönderilemedi', r.reason);
      return false;
    }
    logMod('Mikrofona davet etti', userById(uid).name);
    addMsg({ system: true, text: `🎙️ ${userById(uid).name} mikrofona davet edildi · yanıtı bekleniyor` });
    return true;
  };

  const onSeatPress = (index: number) => {
    const uid = allSeats[index];
    // "Koltuk değiştir" mode: the next tap on a free seat moves that person there.
    if (moving) {
      const who = moving;
      setMoving(null);
      if (uid || lockedSeats.includes(index)) return showAlert('Boş koltuk seç', 'Taşımak için kilitli olmayan boş bir koltuğa dokun.');
      if (offlineBlocked()) return;
      const whoServer = real ? toServer(who) : null;
      if (real) {
        if (!whoServer) return;
        return seatCall('Taşınamadı', { action: 'move', user: whoServer, seat: index }, () => {
          seatBy(id, 'me', who, index);
          logMod('Koltuk değiştirdi', userById(who).name, `${index + 1}. koltuk`);
        });
      }
      const moved = seatBy(id, 'me', who, index);
      if (!moved.ok) return showAlert('Taşınamadı', moved.reason);
      logMod('Koltuk değiştirdi', userById(who).name, `${index + 1}. koltuk`);
      return;
    }
    if (uid === 'me') {
      const items: SeatMenuItem[] = [{ key: 'profile', label: 'Profilim', icon: 'person-circle-outline', onPress: () => router.push('/kullanici/me') }];
      if (camAllowed) items.push({ key: 'cam', label: camOn ? 'Kamerayı kapat' : 'Kamerayı aç', icon: camOn ? 'videocam-off-outline' : 'videocam-outline', onPress: toggleCam });
      if (camAllowed && camOn) items.push({ key: 'flip', label: 'Kamerayı çevir', icon: 'camera-reverse-outline', onPress: flipCam });
      if (camAllowed && beautyOffered) items.push({ key: 'beauty', label: 'Güzellik ve filtre', icon: 'sparkles-outline', onPress: () => setBeautyOpen(true) });
      if (real && canManage && cilve.on) items.push({ key: 'cilve', label: 'Cilvemi sıfırla', icon: 'heart-dislike-outline', onPress: () => confirmCilveReset('me') });
      if (!isOwn || index !== 0) items.push({ key: 'leave', label: 'Koltuktan in', icon: 'arrow-down-circle-outline', onPress: () => !offlineBlocked() && removeFromSeat('me') });
      return openSeatMenu(index, `${index + 1}. koltuk · sen`, items);
    }
    if (uid) {
      const u = userById(uid);
      const targetRole = roleOf(uid);
      // Server room: the person's server id for the staff actions (lib/live/room-staff).
      const target = real ? toServer(uid) : null;
      // Owner > Süper Yönetici > Yönetici > everyone else: nobody acts on their own rank or higher.
      const outranks = canManage && myRank > rankOf(uid);
      const items: SeatMenuItem[] = [{ key: 'profile', label: 'Profil', icon: 'person-circle-outline', onPress: () => router.push(`/kullanici/${uid}`) }];
      // The owner's priority on the crowned mic someone else sits on (lib/crown-seat): they make way to a free mic.
      if (index === 0 && hostSeat && hostId === 'me' && !lockedSeats.includes(0))
        items.push({ key: 'crown', label: 'Koltuğuma geç', icon: 'enter-outline', onPress: () => sitMe(0) });
      if (outranks) {
        const muted = mutedUsers.has(uid);
        items.push(
          {
            key: 'down',
            label: 'Mikrodan at',
            icon: 'arrow-down-circle-outline',
            onPress: () => {
              if (offlineBlocked()) return;
              if (real)
                return target
                  ? seatCall('Mikrofondan indirilemedi', { action: 'remove', user: target }, () => {
                      forceLeaveSeat(id, 'me', uid);
                      addMsg({ system: true, text: `${u.name} mikrofondan indirildi` });
                      logMod('Mikrofondan indirdi', u.name);
                    })
                  : undefined;
              const r = forceLeaveSeat(id, 'me', uid);
              if (!r.ok) return showAlert('Mikrofondan indirilemedi', r.reason);
              addMsg({ system: true, text: `${u.name} mikrofondan indirildi` });
              logMod('Mikrofondan indirdi', u.name);
            },
          },
          {
            key: 'lock',
            label: 'Mikrofonu kilitle',
            icon: 'lock-closed-outline',
            onPress: () => {
              if (offlineBlocked()) return;
              // The mic they are on now, not the one they were on when the card opened: they may have moved since,
              // and another person may sit on that one (the server locks whichever number it is sent).
              const at = seatNow(uid);
              if (at < 0) return showAlert('Mikrofonda değil', `${u.name} şu an bir mikrofonda değil. Bir mikrofonu kilitlemek için boş koltuğa dokun.`);
              if (real)
                return target
                  ? seatCall('Mikrofondan indirilemedi', { action: 'remove', user: target }, () => {
                      forceLeaveSeat(id, 'me', uid);
                      toggleLock(at, true);
                      addMsg({ system: true, text: `${u.name} mikrofondan indirildi` });
                    })
                  : undefined;
              const r = forceLeaveSeat(id, 'me', uid);
              if (!r.ok) return showAlert('Mikrofondan indirilemedi', r.reason);
              toggleLock(at, true);
              addMsg({ system: true, text: `${u.name} mikrofondan indirildi · ${at + 1}. koltuk kilitlendi` });
            },
          },
          { key: 'kick', label: 'Odadan at', icon: 'exit-outline', destructive: true, onPress: () => confirmKick(uid) },
          {
            key: 'move',
            label: 'Koltuk değiştir',
            icon: 'swap-horizontal-outline',
            onPress: () => {
              if (freeMic(allSeats, lockedSeats, !crownKept || uid === hostId) < 0) return showAlert('Boş koltuk yok', 'Taşımak için önce bir koltuğu boşalt veya kilidini aç.');
              setMoving(uid);
            },
          },
          {
            key: 'mute',
            label: muted ? 'Mikrofonunu aç' : 'Mikrofonunu sustur',
            icon: muted ? 'mic-outline' : 'mic-off-outline',
            dividerBefore: true,
            onPress: () => {
              if (offlineBlocked()) return;
              if (real) return serverMicMute(uid, u.name, !muted);
              const r = setMicMute(id, 'me', uid, !muted);
              if (!r.ok) return showAlert('Yapılamadı', r.reason);
              logMod(muted ? 'Mikrofonunu açtı' : 'Mikrofonunu susturdu', u.name);
            },
          },
        );
        // Server room: a timed mute the server keeps and enforces (components/room/room-mute).
        if (real && toServer(uid))
          items.push({ key: 'sanction', label: 'Süreli sustur', icon: 'timer-outline', onPress: () => roomMute.start(uid, u.name) });
      }
      // Cilveli Mod: any of the room's staff starts this person's count again (not only above them: it is no sanction).
      if (real && canManage && cilve.on && toServer(uid)) items.push({ key: 'cilve', label: 'Cilveyi sıfırla', icon: 'heart-dislike-outline', onPress: () => confirmCilveReset(uid) });
      items.push(
        { key: 'gift', label: 'Hediye gönder', icon: 'gift-outline', dividerBefore: !outranks, onPress: () => (setGiftTo(uid), setGiftOpen(true)) },
        { key: 'dm', label: 'Mesaj gönder', icon: 'chatbubble-outline', onPress: () => router.push(`/sohbet/${uid}`) },
      );
      if (outranks && myRole === 'owner') {
        const isAdmin = adminIds.includes(uid);
        items.push(
          {
            key: 'admin',
            label: isAdmin ? 'Yöneticilikten al' : 'Yönetici yap',
            icon: 'shield-half-outline',
            dividerBefore: true,
            onPress: () => {
              if (!isAdmin && adminIds.length >= liveAdminLimit(level)) return showAlert('Yetkili kontenjanı dolu', `${liveStaffCapText(level)}. Oda seviyesi arttıkça yer açılır.`);
              const done = () => {
                logMod(isAdmin ? 'Yöneticilikten aldı' : 'Yönetici atadı', u.name);
                addMsg({ system: true, text: isAdmin ? `${u.name} artık yönetici değil` : `🛡️ ${u.name} oda yöneticisi oldu` });
              };
              if (real) {
                if (offlineBlocked() || !target) return;
                return staffAction('Yönetici değişmedi', () => roomSetAdmin(id, target, !isAdmin), () => {
                  staff.reload();
                  done();
                });
              }
              updateMyRoom({ adminIds: isAdmin ? adminIds.filter((x) => x !== uid) : [...adminIds, uid] });
              done();
            },
          },
          // Süper Yönetici (server rooms): an admin I trust with the room's name, bulletin and activities.
          ...(real && isAdmin && target
            ? [
                {
                  key: 'super',
                  label: superIds.includes(uid) ? 'Süper Yöneticilikten al' : superTakenBy(uid) ? 'Süper Yönetici yap (dolu)' : 'Süper Yönetici yap',
                  icon: 'star-half-outline' as const,
                  onPress: () => {
                    const on = !superIds.includes(uid);
                    const holder = on ? superTakenBy(uid) : null;
                    if (holder) return superFull(holder);
                    if (offlineBlocked()) return;
                    staffAction('Yetki değişmedi', () => roomSetAdmin(id, target, true, on), () => {
                      staff.reload();
                      logMod(on ? 'Süper Yönetici yaptı' : 'Süper Yöneticilikten aldı', u.name);
                      addMsg({ system: true, text: on ? `⭐ ${u.name} Süper Yönetici oldu` : `${u.name} artık Süper Yönetici değil` });
                    });
                  },
                },
              ]
            : []),
          // DJ (server rooms): plays music in the room, nothing else; an admin already can.
          ...(real && !isAdmin && target
            ? [
                {
                  key: 'dj',
                  label: djIds.includes(uid) ? 'DJ’likten al' : 'DJ yap',
                  icon: 'musical-notes-outline' as const,
                  onPress: () => setDj(uid, !djIds.includes(uid)),
                },
              ]
            : []),
          {
            key: 'black',
            label: 'Kara listeye ekle',
            icon: 'ban-outline',
            destructive: true,
            onPress: () => blacklistPerson(uid),
          },
        );
      }
      if (canManage && !outranks)
        items.push({
          key: 'denied',
          label: 'Yetkin yok (üst rol)',
          icon: 'lock-closed-outline',
          dividerBefore: true,
          onPress: () => {
            logMod('Reddedilen deneme: üst role müdahale', u.name);
            showAlert('Yetki yok', `${targetRole === 'owner' ? 'Oda sahibini' : 'Aynı veya üst rolü'} indiremez, atamaz, susturamazsın.`);
          },
        });
      // Plain members need no role word; the match fits in the menu's one-line title instead.
      const sim = simScores.get(uid);
      const about = [u.name, rankOf(uid) > 0 && rankLabel(uid), sim !== undefined && `%${sim} benzer`];
      // Everyone gets the person card; what only staff can do stays in the seat menu behind its "Yönet".
      const manage = items.filter((it) => !['profile', 'gift', 'dm'].includes(it.key)).map((it, i) => (i === 0 ? { ...it, dividerBefore: false } : it));
      const note = [`${index + 1}. koltuk`, rankOf(uid) > 0 && rankLabel(uid), sim !== undefined && `%${sim} benzer`].filter(Boolean).join(' · ');
      // The card can stay open while they move or step down: "Yönet" opens at the mic they are on then.
      const openManage = () => {
        const at = seatNow(uid);
        openSeatMenu(at >= 0 ? at : index, [at >= 0 && `${at + 1}. koltuk`, ...about].filter(Boolean).join(' · '), manage);
      };
      return setPerson({ uid, note, manage: manage.length ? openManage : undefined });
    }
    // The owner's mic while they keep it ("1. koltuk yalnız bana"): they get back on it, anyone else hears why not.
    // Open (the default since 14 Dec 2026), it is a mic like the others below.
    // Locked, the room's managers get its menu to unlock it whatever the rule (owners, 15 Dec 2026: mic 1 could be
    // locked but not unlocked).
    const crownLocked = index === 0 && lockedSeats.includes(0) && canManage;
    if (index === 0 && crownKept && !crownLocked)
      return hostId === 'me' ? sitMe(0) : showAlert('Oda sahibinin koltuğu', 'Taçlı 1. koltuk oda sahibine ayrılmış. Boş başka bir mikrofona dokunabilirsin.');
    if (canManage) {
      const locked = lockedSeats.includes(index);
      // Mic 1 kept for the owner: only its lock here (nobody else is invited or sat on it); the owner sits by the button.
      const keptCrown = index === 0 && crownKept;
      const items: SeatMenuItem[] = [
        ...(keptCrown && hostId === 'me' ? [{ key: 'sit', label: 'Koltuğuma geç', icon: 'enter-outline' as const, onPress: () => sitMe(0) }] : []),
        ...(keptCrown
          ? []
          : [
              {
                key: 'invite',
                label: 'Davet et',
                icon: 'person-add-outline' as const,
                onPress: () => {
                  if (locked) toggleLock(index, false);
                  setInviteSeat(index);
                  setPeopleOpen(true);
                },
              },
            ]),
        ...(!locked && !keptCrown ? [{ key: 'sit', label: 'Bu koltuğa geç', icon: 'enter-outline' as const, onPress: () => sitMe(index) }] : []),
        { key: 'lock', label: locked ? 'Kilidi aç' : 'Mikrofonu kilitle', icon: locked ? ('lock-open-outline' as const) : ('lock-closed-outline' as const), onPress: () => toggleLock(index, !locked) },
      ];
      return openSeatMenu(index, `${index + 1}. koltuk · ${locked ? 'kilitli' : 'boş'}`, items);
    }
    if (lockedSeats.includes(index)) return showAlert('Bu mikrofon kilitli', 'Başka bir koltuk seç.');
    if (myRole === 'member' && micPermission === 'members' && membership !== 'member') {
      showAlert('Mikrofon yalnızca oda üyelerine açık', 'Bu odada mikrofon almak için önce oda üyesi olmalısın.', [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Oda üyesi ol', onPress: joinRoom },
      ]);
      return;
    }
    if (amSeated || seatAccess(micQueue, myRole) === 'direct') return sitMe(index);
    joinQueue();
  };

  // Mic queue on: ask the room's managers for a mic and see my position until they approve.
  const joinQueue = () => {
    if (devicesBusy() || offlineBlocked()) return;
    if (myQueuePos !== null) return showAlert('Sıradasın', `Konumun: ${myQueuePos + 1}. Sıradan çıkmak için menüyü kullan.`);
    if (real)
      return queueCall('El kaldırılamadı', { action: 'join' }, (q) => {
        const pos = q.indexOf(myServerId() ?? '');
        addMsg({ system: true, text: `🙋 Mikrofon isteğin gitti${pos >= 0 ? ` · sıran: ${pos + 1}` : ''}` });
      });
    const pos = rollDie() % 3 + 1;
    setMyQueuePos(pos);
    addMsg({ system: true, text: `🙋 Mikrofon isteğin gitti · sıran: ${pos + 1}` });
  };

  // The big mic button for a listener: take a free mic, or raise a hand when all are taken.
  const raiseHand = () => {
    if (devicesBusy()) return;
    if (hostId === 'me' && allSeats[0] === null && !lockedSeats.includes(0)) return sitMe(0);
    if (freeSeatIndex >= 0) return isOwn ? sitMe(freeSeatIndex) : onSeatPress(freeSeatIndex);
    if (myRole === 'member' && micPermission === 'members' && membership !== 'member') return onSeatPress(1);
    joinQueue();
  };

  // --- Chat and gifts ---------------------------------------------------------
  // `sticker` (a sticker token) goes out on its own and leaves the typed draft alone.
  /** A server room in slow mode: the seconds until my next line, 0 when I may write (its staff always may). */
  const slowWait = useCallback(() => (liveSlow && myRank === 0 ? Math.max(0, Math.ceil((lastLineAt.current + SLOW_MS - nowMs()) / 1000)) : 0), [liveSlow, myRank]);
  const send = (sticker?: string) => {
    const text = sticker ?? draft.get().trim();
    if (!text) return;
    if (chatBlocked) return chatMuted ? showSanction(chatMuted) : undefined;
    // No phone numbers, IBANs, e-mails, links or social media accounts (lib/contact-filter). The server never
    // sees room chat, so this is the check on the way out: refused, and the line stays in the input.
    const thread = `room:${id}`;
    // A mention of someone in the room ("@Ayşe") is no social media handle: checked as the plain name.
    const checked = sticker ? text : stripMentions(renameMentions(text, former), roomNamesKey.split('\n'));
    const refusal = sticker ? null : messageRefusal(thread, checked, 'room.chat');
    if (refusal) return setChatRefused(refusal);
    // A server room in slow mode: one line per 10 seconds for everyone but its staff.
    const wait = slowWait();
    if (wait > 0) return setChatRefused(`Yavaş mod açık: ${wait} saniye sonra yazabilirsin.`);
    if (!sticker) noteSent(thread, checked);
    if (!sticker) draft.set('');
    // Server room: the line goes out over the voice connection, which may still be joining or have dropped.
    if (!isOnline() || (real && !sendSignal({ t: 'chat', text: mask(text) }))) {
      // Not sent: kept on my screen only, marked as failed with a retry.
      feed.set((list) => mergeFeed(list, [{ id: msgId(), userId: 'me', text: mask(text), status: 'failed', at: Date.now() }]));
      return;
    }
    // Counted once it really went out: a line that failed doesn't start the wait.
    lastLineAt.current = nowMs();
    addMsg({ userId: 'me', text });
    setEmojiOpen(false);
    gainXp(2);
  };
  // A failed message is sent again as a new event (its text was already filtered when it was written).
  const retrySend = useCallback((msg: ChatMsg) => {
    if (offlineBlocked()) return;
    const wait = slowWait();
    if (wait > 0) return setChatRefused(`Yavaş mod açık: ${wait} saniye sonra yazabilirsin.`);
    // Server room: it goes out again over the voice connection; while that is still down the line stays failed.
    if (real && !sendSignal({ t: 'chat', text: msg.text })) return;
    lastLineAt.current = nowMs();
    feed.set((list) => mergeFeed(list.filter((m) => m.id !== msg.id), [{ id: msgId(), userId: 'me', text: msg.text, at: Date.now() }]));
  }, [real, feed, slowWait]);
  // A line naming me (@bahset) stands out; a tap on someone's photo or name opens their person card.
  const myName = app.me.name;
  // A chat line's bubble: mine as I wear it; someone else's in a server room as their shop look has it (it changes when
  // new looks arrive: looksVersion).
  const bubbleOf = useCallback(
    (uid: string | undefined) => (uid === 'me' ? equipped.bubble : real && looksVersion >= 0 && uid ? (lookOf(toServer(uid))?.bubble ?? undefined) : undefined),
    [equipped.bubble, real, looksVersion],
  );
  // Their Rütbe badge and name style (the looks again); mine as others see it.
  const rankLookFor = useCallback((uid: string) => (uid === 'me' ? myRankLook : real && looksVersion >= 0 ? rankOfServer(toServer(uid)) : null), [real, looksVersion, myRankLook]);
  // When each came in (the voice server's clock), for the Rütbeliler order (lib/rank-core rankedPeople).
  const joinedOf = useCallback((uid: string) => {
    const sid = toServer(uid);
    return roomMeta.peers.find((p) => p.identity === sid)?.joinedAt || null;
  }, [roomMeta.peers]);
  // Oda mesaj çevirisi (server/api/rank-translate.mjs): "Çevir" under others' lines while my Rütbe gives it; each
  // translation is kept for this visit, and a second tap shows the original again (it is never replaced).
  const myRankRights = useMyRank(real);
  const canTranslate = real && !!myRankRights?.privileges.find((p) => p.key === 'RANK_ROOM_TRANSLATION')?.available;
  const [translations, setTranslations] = useState<Record<string, { text: string | null; original: boolean }>>({});
  const translate = useCallback((m: ChatMsg) => {
    const had = translations[m.id];
    if (had?.text) return setTranslations((t) => ({ ...t, [m.id]: { ...had, original: !had.original } }));
    setTranslations((t) => ({ ...t, [m.id]: { text: null, original: false } }));
    api
      .translateText(m.text)
      .then((r) => {
        setTranslations((t) => ({ ...t, [m.id]: { text: r.text, original: false } }));
        if (!r.cached) void refreshRank();
      })
      .catch((e) => {
        setTranslations((t) => {
          const n = { ...t };
          delete n[m.id];
          return n;
        });
        showAlert('Çevrilemedi', errorText(e));
      });
  }, [translations]);
  // Şikâyet et on a line (owners, 16 Dec 2026): anyone who taps someone else's words in the chat gets that line's
  // options, whoever they are in the room. A report sends the line as shown with the room's server id (the server
  // checks it for an ad, may mute the writer and alerts the staff in the panel; the reporter only hears thanks). A
  // demo room or a sample person keeps the prototype's way: the same sheet files a support ticket.
  const [lineReport, setLineReport] = useState<LineReport | null>(null);
  // Someone reported from their profile or a chat while I am here, or soon after: their lines in this chat can be picked.
  useEffect(() => {
    if (!real) return;
    const leave = keepRoomLines(id, (uid) => personLines(feed.get(), uid, messagePreview, PICK_LIST_MAX));
    return () => leave();
  }, [real, id, feed]);
  const reportLine = (m: ChatMsg) => {
    const uid = m.userId;
    if (!uid) return;
    const u = userById(uid);
    const text = messagePreview(m.text);
    const live = real && reportsToServer('user', uid);
    setLineReport({
      name: u.name,
      photo: u.avatar,
      publicNo: u.publicNo,
      text,
      photos: live,
      // With the line: the room and the writer's last lines in it here (Şikâyet kanıtları), and any screenshots.
      send: live
        ? (reason, note, photos) => liveReport('user', uid, reason, note, { text, room: id, at: m.at }, { photos, room: id, lines: personLines(feed.get(), uid, messagePreview) })
        : async (reason, note) => {
            createTicket('Şikâyet', `Mesaj şikâyeti: ${u.name} (${uid}) · oda ${title} (${id}) · ${reason} · "${text}"${note?.trim() ? ` · Not: ${note.trim()}` : ''}`);
          },
      onSent: (reason) => app.logSafety('Şikâyet etti', uid, reason),
      onBlock: blocked.has(uid) ? undefined : () => app.toggleBlock(uid),
    });
  };
  // The store's functions are new on each of its renders: the chat's lines get one stable callback (ChatLine is
  // memoised) that reaches the latest reportLine.
  const reportLineRef = useRef(reportLine);
  useEffect(() => {
    reportLineRef.current = reportLine;
  });
  const onLine = useCallback(
    (m: ChatMsg) => {
      const uid = m.userId;
      if (!uid) return;
      const text = messagePreview(m.text);
      setSheet({
        title: `${userById(uid).name}: “${text.length > 60 ? `${text.slice(0, 60)}…` : text}”`,
        options: [
          { label: 'Şikâyet et', icon: 'flag-outline', destructive: true, onPress: () => reportLineRef.current(m) },
          { label: 'Kişi kartını aç', icon: 'person-circle-outline', onPress: () => openPerson(uid) },
        ],
      });
    },
    [openPerson, setSheet],
  );
  // Each line gets its own writer's look as values (their bubble id, their Rütbe kept as one object while unchanged), and
  // the room's names only when it has an "@": a look that arrives, someone coming or going, draws only the lines it
  // changes (ChatLine is memoised), not every line in the three lists.
  const renderChat = useCallback(
    ({ item: line }: { item: ChatMsg }) => {
      const text = renameMentions(line.text, former);
      const item = text === line.text ? line : { ...line, text };
      return (
      <ChatLine
        {...linePeople(item)}
        msg={item}
        bubbleId={item.userId && eventDress ? eventDress : bubbleOf(item.userId)}
        bond={item.userId && !item.system && !item.bot ? bubbleBondOf(roomBonds, item.userId) : null}
        onRetry={retrySend}
        mentionsMe={!!item.userId && item.userId !== 'me' && mentions(item.text, myName)}
        mentionNames={item.text.includes('@') ? roomNames : undefined}
        myName={myName}
        onPerson={openPerson}
        rank={item.userId ? rankLookFor(item.userId) : null}
        translation={translations[item.id]}
        onTranslate={canTranslate && !item.system && !item.bot ? translate : undefined}
        onLine={onLine}
      />
      );
    },
    [bubbleOf, eventDress, retrySend, roomBonds, myName, roomNames, former, openPerson, rankLookFor, translations, canTranslate, translate, onLine],
  );
  // While typing: the names as the looks have them now (looksVersion), so a look that arrives redraws these lines too;
  // a tap on someone's line still opens their person card (and from it, their profile).
  const renderTyping = useCallback(({ item }: { item: ChatMsg }) => (looksVersion >= 0 ? <ChatLine {...linePeople(item)} msg={item} compact onPerson={openPerson} /> : null), [looksVersion, openPerson]);
  // @bahset: "@" in the line offers the people on the mics and the balcony; a pick (or the card's Bahset) writes "@Name ".
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const mention = (uid: string) => {
    editDraft((d) => insertMention(d, userById(uid).name));
    setTimeout(() => inputRef.current?.focus(), 300);
  };
  const mentionPeople = () => [...new Set([...view.micIds, ...view.balconyIds])].filter((u) => u !== 'me' && !blocked.has(u)).map(userById);

  /** How many of the recipients got the gift. A repeat from the wheel stacks onto its line ("x N", lib/chat-feed). */
  const deliverGifts = (gift: Gift, toIds: string[], count: number): number => {
    // Demo rooms only: a live build never pays the demo's people (spendCoins would take real server coins).
    if (liveMode()) return 0;
    const each = gift.price * count;
    // Each recipient is a separate, individually recorded transaction; stop charging once the balance
    // or the daily spending limit runs out, and remember which of the two it was.
    let reason: string | null = null;
    const results = toIds.map((uid) => {
      const why = each > 0 ? spendBlock(each) : null;
      if (why) reason = why;
      return { userId: uid, ok: !why && spendCoins(each, `Hediye: ${gift.name} x${count} → ${userById(uid).name}`) };
    });
    const delivered = results.filter((r) => r.ok);
    if (delivered.length === 0) {
      errorHaptic();
      if (reason && reason !== 'Yetersiz bakiye.') showAlert('Günlük harcama limiti', reason);
      else
        showAlert('Yetersiz jeton', 'Hediye göndermek için jeton yükle.', [
          { text: 'Vazgeç', style: 'cancel' },
          { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') },
        ]);
      return 0;
    }
    successHaptic();
    const total = each * delivered.length;
    delivered.forEach((r) => {
      logGift('me', r.userId, gift, count);
      app.recordGift(r.userId, gift.id, count);
      demoMarkGift(id, gift.id, gift.emoji, r.userId);
    });
    bump('giftsSent', count * delivered.length);
    addContrib('me', total);
    if (!isOwn) addFanPoints(hostId, Math.ceil(total / 10), `Hediye gönderdin (${total} jeton)`);
    if (showFx(gift.price)) playGiftFx(gift, 'me', delivered.map((r) => r.userId), count);
    // From the gift button (bottom right) to each recipient's seat.
    flyGift(gift.emoji, count, delivered.map((r) => r.userId), giftMiddle(), gift.id, GIFT_HOLD_MS);
    const sendId = msgId();
    delivered.forEach((r) => scorePk(`GT-${sendId}-${r.userId}`, 'me', r.userId, gift.id, each));
    const all = delivered.length === toIds.length;
    addMsg({
      id: `gift:GT-${sendId}`,
      system: true,
      text: `🎁 ${ME.name}, ${delivered.length > 1 ? `${delivered.length} kişiye` : `${userById(delivered[0].userId).name} kişisine`} ${gift.emoji} ${gift.name} x${count} gönderdi!`,
      gift: { fromId: 'me', toIds: delivered.map((r) => r.userId), emoji: gift.emoji, name: gift.name, count, giftId: gift.id },
    });
    // Only a partial delivery opens the results panel; a normal send shows no extra message.
    if (!all) {
      setGiftResults({ rows: results, reason });
      setPanel('results');
    }
    return delivered.length;
  };

  // Product rule: gifts never ask for confirmation; one tap sends.
  // `fromBag`: a free gift from Çantam (the gift sheet passes it at price 0). A coin gift that reached everyone opens
  // the repeat wheel (Çantam's are free and counted, so they don't get one).
  const sendGift = (gift: Gift, toIds: string[], count: number, fromBag = false) => {
    setGiftOpen(false);
    const spec: ComboSpec = { giftId: gift.id, to: toIds, each: count };
    const after = (n: number) => {
      if (fromBag) return;
      if (n === toIds.length) countCombo(spec, false);
      else stopCombo(spec);
    };
    if (offlineBlocked() || blockedFeature('gifts')) return false;
    if (real) {
      void deliverLiveGifts(gift, toIds, count, fromBag).then(after);
      return true;
    }
    // Live mode: a sample room's people are not real, and real coins never go to them (no spendCoins here).
    if (liveMode()) {
      showAlert('Hediye gönderilemedi', 'Bu örnek odada hediye gönderilemez. Hediyeleri gerçek odalarda gönderebilirsin.');
      return false;
    }
    const n = deliverGifts(gift, toIds, count);
    after(n);
    return n > 0;
  };
  /**
   * A bond gift from the Aile ve Dost shelf: a bond request (server/api/bonds.mjs). The coins wait until they answer and
   * come back if they refuse; the room sees the gift go.
   */
  const sendBondGift = (gift: Gift, to: string) => {
    setGiftOpen(false);
    if (offlineBlocked() || blockedFeature('gifts')) return;
    const kind = gift.id.slice('bag-'.length) as BondKind;
    const sent = () => {
      successHaptic();
      showGift('me', [to], gift, 1);
      addMsg({ system: true, text: `🤝 ${userById(to).name} kabul edince ${BOND_KINDS[kind].label} bağınız kurulur; kabul etmezse jetonun geri döner.` });
    };
    if (real)
      return void liveRequestBond(to, kind, id, gift.price).then(sent, (e) => {
        errorHaptic();
        // Already bonded (the room's bonds were behind): they are read again, so the next tap sends it as a gift.
        bondGiftRefused(e, gift, to, userById(to).name, sendBondGift);
        showAlert('Bağ isteği gönderilemedi', errorText(e));
      });
    if (liveMode()) return showAlert('Hediye gönderilemedi', 'Bu örnek odada hediye gönderilemez. Hediyeleri gerçek odalarda gönderebilirsin.');
    if (app.spendCoins(gift.price, `Bağ isteği: ${BOND_KINDS[kind].label} (${gift.name})`)) sent();
  };
  /** The wheel's next send of a coin gift, to whoever of its people is still in the room; true when all got it. */
  const giftAgain = async (spec: ComboSpec) => {
    const gift = giftById(spec.giftId);
    const toIds = stillHere(spec.to);
    if (!gift || !toIds.length || offlineBlocked() || blockedFeature('gifts')) {
      stopCombo(spec);
      if (gift && !toIds.length) showAlert('Hediye gönderilemedi', 'Seçtiğin kişiler artık odada değil.');
      return false;
    }
    const n = real ? await deliverLiveGifts(gift, toIds, spec.each) : deliverGifts(gift, toIds, spec.each);
    if (n === toIds.length) countCombo(spec, true);
    else stopCombo(spec);
    return n === toIds.length;
  };

  // Server room: each gift is paid on the server (its price, my real balance; the recipient's diamonds and
  // Gelir lock are written there). The server itself announces it to the other phones in the room
  // (server/api/gifts.mjs); this phone draws its own gift once the server said it was paid. From Çantam
  // (server/api/backpack.mjs) no coins move: the server takes the gifts out of the backpack, and the room draws it at
  // the catalog's price, as the other phones do.
  const deliverLiveGifts = async (sheetGift: Gift, toIds: string[], count: number, fromBag = false): Promise<number> => {
    const gift = fromBag ? (giftById(sheetGift.id) ?? sheetGift) : sheetGift;
    const sent: string[] = [];
    let error: string | null = null;
    // The answer never came: that one may have gone through (lib/live isUnsure), so nothing says "not sent, buy coins".
    let unsure = false;
    // Profil izleri: someone who takes no mark from me (their Gizlilik, found only now) refuses theirs alone, with
    // nothing moved; the others still get theirs, each paid apart. Someone whose photo already shows another kind's
    // mark got it as a plain gift: the server's sentence (markNote) is said in the chat, to me alone.
    const refused: string[] = [];
    const kept: string[] = [];
    // Each person is a request of their own: this mark lets the other phones draw them as the one send it is (lib/gift-batch).
    const batch = { id: api.newRef(), n: toIds.length };
    for (const uid of toIds) {
      // The daily limit holds here too (the balance is the server's to check); each answer counts toward it.
      const limited = fromBag ? null : spendBlock(gift.price * count);
      if (limited && limited !== 'Yetersiz bakiye.') {
        error = limited;
        break;
      }
      try {
        if (fromBag) await liveBackpackGift(uid, gift.id, count, id, batch);
        else {
          const note = parseMarkNote(((await liveGift(uid, gift.id, count, id, undefined, gift.price, batch)) as { markNote?: unknown }).markNote);
          if (note) kept.push(note);
        }
        sent.push(uid);
      } catch (e) {
        // A bond gift sent again whose bond is gone meanwhile: offered as a bond request (room-bonds).
        if (!sent.length && bondGiftRefused(e, gift, uid, userById(uid).name, sendBondGift)) return 0;
        error = errorText(e);
        if (isMarkRefusal(e)) {
          refused.push(uid);
          continue;
        }
        unsure = isUnsure(e);
        break;
      }
    }
    // More than one refused the mark: one line for them all.
    if (refused.length > 1 && refused.length === toIds.length - sent.length) error = `${refused.length} kişi senden iz kabul etmiyor; onlara gitmedi, jeton düşmedi.`;
    if (!sent.length) {
      errorHaptic();
      if (unsure) showAlert('Hediyenin cevabı gelmedi', error ?? 'Gönderilemedi.');
      // Nobody takes the mark: no coins are missing, so no wallet button.
      else if (fromBag || (refused.length && refused.length === toIds.length)) showAlert('Hediye gönderilemedi', error ?? 'Gönderilemedi.');
      else
        showAlert('Hediye gönderilemedi', error ?? 'Gönderilemedi.', [
          { text: 'Tamam', style: 'cancel' },
          { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') },
        ]);
      return 0;
    }
    successHaptic();
    showGift('me', sent, gift, count);
    const keptLine = keptAfterLine(gift, kept);
    if (keptLine) addMsg({ system: true, text: `ℹ️ ${keptLine}` });
    sent.forEach((uid) => app.recordGift(uid, gift.id, count));
    bump('giftsSent', count * sent.length);
    if (error) {
      // Who is left, by name: sending to everyone again would pay twice for the ones who got it.
      const left = toIds.filter((uid) => !sent.includes(uid));
      const names = left.slice(0, 3).map((uid) => userById(uid).name).join(', ');
      const who = left.length > 3 ? `${names} ve ${left.length - 3} kişi daha` : names;
      showAlert(unsure ? 'Hediyenin cevabı gelmedi' : 'Bazı hediyeler gönderilemedi', `${sent.length} kişiye gitti. Kalan: ${who}. ${error}`);
    }
    return sent.length;
  };
  /** A gift line, the seat flight and the big effect (mine or one another phone announced). The same gift again to
   *  the same people (the repeat wheel) stacks onto the line above as "x N" (lib/chat-feed). */
  const showGift = (from: string, toIds: string[], gift: Gift, count: number) => {
    const fromName = from === 'me' ? ME.name : userById(from).name;
    toIds.forEach((to) => logGift(from, to, gift, count));
    addContrib(from, gift.price * count * toIds.length);
    if (showFx(gift.price) && visibleRef.current) playGiftFx(gift, from, toIds, count);
    flyGift(gift.emoji, count, toIds, giftMiddle(), gift.id, GIFT_HOLD_MS);
    const toText = toIds.length > 1 ? `${toIds.length} kişiye` : toIds[0] === 'me' ? 'sana' : `${userById(toIds[0]).name} kişisine`;
    addMsg({ system: true, text: `🎁 ${fromName}, ${toText} ${gift.emoji} ${gift.name} x${count} gönderdi!`, gift: { fromId: from, toIds, emoji: gift.emoji, name: gift.name, count, giftId: gift.id } });
  };

  // A send from another phone, whole again (gather above): drawn as mine is.
  useEffect(() => {
    gather.draws((from, to, giftId, count) => {
      const gift = giftById(giftId);
      if (gift) return showGift(from, to, gift, count);
      // An admin's gift newer than this phone's catalog (Yönetim › Hediyeler): read it again, then draw this one.
      if (unknownGiftOnce(giftId)) void refreshLiveCatalog().then(() => {
        const g = giftById(giftId);
        if (g && visibleRef.current) showGift(from, to, g, count);
      });
    });
  });

  // --- Şanslı hediye (server/api/lucky.mjs; only while the server has it on) ---------------------------------------
  /**
   * A Şanslı send on its strip (the owners' sample videos): the first gift of a person, gift and recipients brings a
   * strip in at once; every later one adds to its count, which rolls up gift by gift. `count`: gifts each recipient
   * got in this send. The strip leaves once that count has rolled and no gift came for a moment.
   */
  const luckyStrip = (from: string, toIds: string[], giftId: string, emoji: string, count: number, mult: number) => {
    // Minimized or in the background nobody sees it: nothing is counted for later.
    if (count < 1 || !visibleRef.current) return;
    const group = `${from}|${giftId}|${[...toIds].sort().join(',')}`;
    const live = stripsLive.current;
    const was = live.get(group);
    if (was) clearTimeout(was.timer);
    const key = was?.key ?? `${group}|${++stripSeq.current}`;
    const total = (was?.count ?? 0) + count;
    const timer = setTimeout(() => {
      live.delete(group);
      // One the screen doesn't show (a fourth at once) just goes; a shown one streaks off first.
      luckyStrips.set((l) => (l.findIndex((x) => x.key === key) < l.length - 3 ? l.filter((x) => x.key !== key) : l.map((x) => (x.key === key ? { ...x, leaving: true } : x))));
    }, rollMs(count) + STRIP_HOLD_MS);
    live.set(group, { key, count: total, timer });
    if (was) {
      luckyStrips.set((l) => l.map((x) => (x.key === key ? { ...x, count: total, mult: Math.max(x.mult, mult), leaving: false } : x)));
      return;
    }
    const one = toIds.length === 1 ? toIds[0] : null;
    const strip: LuckyStrip = {
      key,
      fromName: from === 'me' ? ME.name : userById(from).name,
      fromAvatar: from === 'me' ? app.me.avatar : userById(from).avatar,
      toText: one === null ? `${toIds.length} kişi` : one === 'me' ? 'Sana' : userById(one).name,
      ...(one !== null && { toAvatar: (one === 'me' ? app.me.avatar : userById(one).avatar) ?? '' }),
      giftId,
      emoji,
      count: total,
      mult,
    };
    luckyStrips.set((l) => [...l.slice(-5), strip]);
  };
  /** A Şanslı send another phone made (the server announced it): the flight from the middle, its video and its strip. */
  const showLuckyFrom = (from: string, toIds: string[], s: LuckySignal) => {
    // The packet names the package's icon and price: one this phone hasn't read is drawn and counted.
    noteLuckyIcon(s.giftId, s.icon);
    const price = luckyGift(s.giftId)?.price ?? s.price ?? 0;
    toIds.forEach((to) => logGift(from, to, { id: s.giftId, name: s.name, emoji: s.emoji, price }, s.count));
    if (price) addContrib(from, price * s.count * toIds.length);
    flyLucky(s.emoji, toIds, s.giftId);
    // Its video, as a gift's: only with gift effects on (Efekt ayarları, the room's choice), never minimized.
    if (showFx(price) && visibleRef.current) playLuckyFx({ id: s.giftId, name: s.name, emoji: s.emoji, price }, from, toIds, s.count);
    // No chat line (thousands of sends would bury the chat): one strip once the send is over.
    luckyStrip(from, toIds, s.giftId, s.emoji, s.count, s.bigWin > 0 ? s.best : 0);
  };
  /**
   * Şanslı: `count` gifts to each person picked, one draw per gift. Only in a server room: the server takes the price,
   * gives each recipient their share as diamonds, draws and pays the rewards in coins, then tells the room. `viaWheel`:
   * a repeat from the wheel; `times`: combo taps sent together. True (or resolves true) when every gift went out.
   */
  const sendLuckyGift = (giftId: string, picked: string[], count = 1, viaWheel = false, times = 1): boolean | Promise<boolean> => {
    setGiftOpen(false);
    const spec: ComboSpec = { lucky: true, giftId, to: picked, each: count };
    if (offlineBlocked() || blockedFeature('gifts')) return false;
    if (!real) {
      stopCombo(spec);
      showAlert('Şanslı hediye gönderilemedi', 'Bu örnek odada hediye gönderilemez. Hediyeleri gerçek odalarda gönderebilirsin.');
      return false;
    }
    const toIds = stillHere(picked);
    if (!toIds.length) {
      stopCombo(spec);
      showAlert('Şanslı hediye gönderilemedi', 'Seçtiğin kişiler artık odada değil.');
      return false;
    }
    return deliverLiveLucky(spec, toIds, viaWheel, times);
  };
  const deliverLiveLucky = async (spec: ComboSpec, toIds: string[], viaWheel: boolean, times = 1) => {
    const { giftId, each: count } = spec;
    const g = luckyGift(giftId);
    // The daily limit holds here too (the balance is the server's to check).
    const limited = g ? spendBlock(g.price * count * times * toIds.length) : null;
    if (limited && limited !== 'Yetersiz bakiye.') {
      errorHaptic();
      stopCombo(spec);
      showAlert('Şanslı hediye gönderilemedi', limited);
      return false;
    }
    try {
      const { records } = await liveLuckySend(giftId, toIds, count, id, times);
      if (records.length) showLuckySend(records, toIds, count * times, spec, viaWheel, times);
      return records.length > 0;
    } catch (e) {
      errorHaptic();
      stopCombo(spec);
      const text = errorText(e);
      showAlert('Şanslı hediye gönderilemedi', text, /Yetersiz/i.test(rawMessage(e)) ? [{ text: 'Tamam', style: 'cancel' }, { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') }] : undefined);
      // Switched off, a closed package or the day's limit: the sheet shows it from now on.
      void refreshLucky().catch(() => {});
      return false;
    }
  };
  /** What a Şanslı send I made shows: the gift log, the flight, its strip and the package's video. */
  const showLuckySend = (records: LuckyRecord[], toIds: string[], count: number, spec: ComboSpec, viaWheel: boolean, times = 1) => {
    const first = records[0];
    const spent = records.reduce((n, r) => n + r.price, 0);
    const reward = records.reduce((n, r) => n + r.reward, 0);
    const best = records.reduce((a, b) => (b.mult > a.mult ? b : a), first);
    const sentTo = [...new Set(records.map((r) => r.toId))];
    successHaptic();
    // One row per person with their count, as the other phones have it: a ×777 filled the whole log with "×1".
    const each = new Map<string, number>();
    records.forEach((r) => each.set(r.toId, (each.get(r.toId) ?? 0) + 1));
    each.forEach((n, to) => {
      logGift('me', to, { id: first.giftId, name: first.giftName, emoji: first.emoji, price: first.price }, n);
      app.recordGift(to, first.giftId, n);
    });
    bump('giftsSent', records.length);
    addContrib('me', spent);
    flyLucky(first.emoji, sentTo, first.giftId);
    // No chat line per send (Güncelleme 8): it counts on its strip, the wheel's repeats too. The count is what each
    // recipient got.
    luckyStrip('me', sentTo, first.giftId, first.emoji, Math.max(...each.values()), reward > 0 ? best.mult : 0);
    if (showFx(first.price) && visibleRef.current) playLuckyFx({ id: first.giftId, name: first.giftName, emoji: first.emoji, price: first.price }, 'me', sentTo, count);
    // Some gifts didn't go: the wheel stops; else it counts this send.
    if (records.length < toIds.length * count) stopCombo(spec);
    else countCombo(spec, viaWheel, times);
  };


  // --- The repeat wheel (components/room/gift-combo) ------------------------------------------------------------
  /** The wheel repeats a stored list: anyone who has left the room since is left out (never charged for). */
  const stillHere = (ids: string[]) => {
    const here = new Set(getRoom(id)?.members ?? []);
    return ids.filter((u) => u !== 'me' && here.has(u) && !blocked.has(u));
  };
  /** A send of `spec` reached everyone: the wheel counts it and its line starts again; one from the sheet opens it. */
  const countCombo = (spec: ComboSpec, viaWheel: boolean, taps = 1) => {
    const at = nowMs();
    combo.set((c) => (c && sameCombo(c, spec) ? { ...c, count: c.count + taps, key: at } : viaWheel ? c : { ...spec, count: taps, key: at }));
  };
  /** A send of `spec` failed or reached only some: its wheel goes (the usual message already said why). */
  const stopCombo = (spec: ComboSpec) => combo.set((c) => (c && sameCombo(c, spec) ? null : c));
  // Taps go out one after another: one while the last send is on its way waits for it (server rooms), so the count
  // follows what really went out and a failed send stops the wheel with a single message.
  const comboTaps = useRef({ busy: false, more: 0 });
  const tapCombo = () => {
    const c = combo.get();
    if (!c) return;
    const q = comboTaps.current;
    if (q.busy) {
      q.more = Math.min(q.more + 1, c.lucky ? LUCKY_TIMES_MAX : COMBO_MORE);
      return;
    }
    void runCombo({ lucky: c.lucky, giftId: c.giftId, to: c.to, each: c.each });
  };
  const runCombo = async (spec: ComboSpec) => {
    const q = comboTaps.current;
    q.busy = true;
    try {
      let times = 1;
      for (;;) {
        const ok = await (spec.lucky ? sendLuckyGift(spec.giftId, spec.to, spec.each, true, times) : giftAgain(spec));
        const c = combo.get();
        if (!ok || !q.more || !c || !sameCombo(c, spec)) break;
        // Şanslı: every tap made meanwhile in the next request (one request per answer, never one per tap); a plain
        // gift: the next tap. Never more than the server draws in one request; the rest go in the next.
        times = spec.lucky ? Math.max(1, Math.min(q.more, Math.floor(LUCKY_DRAWS_MAX / (spec.each * Math.max(1, spec.to.length))))) : 1;
        q.more -= times;
      }
    } finally {
      q.busy = false;
      q.more = 0;
    }
  };

  const liveMusicAct = (body: MusicAction) => void (songFeeder ? (body.action === 'stop' ? songFeeder.stop() : songFeeder.act(body)) : roomMusicAction(id, body)).catch((e) => showAlert('Müzik değişmedi', errorText(e)));
  // The bar's "kıs": the room's music down while I talk, and back to where it was with the next tap.
  const lowerMusic = () => {
    const level = roomLevelOf(liveMusic);
    const to = lowerTap(level, musicBefore.current);
    if (to === TALK_LEVEL) musicBefore.current = Math.round(level * 100);
    liveMusicAct({ action: 'volume', level: to });
  };
  const music$ = {
    toggle: () => (real ? liveMusicAct({ action: nowMusic?.paused ? 'resume' : 'pause' }) : setMusic((m) => ({ ...m, playing: !m.playing }))),
    next: () => (real ? liveMusicAct({ action: 'skip' }) : setMusic((m) => ({ queue: m.queue.slice(1), playing: m.queue.length > 1, position: 0 }))),
    // Kapat: the music stops for everyone and the bar goes; a server room keeps its playlist.
    close: () => (real ? liveMusicAct({ action: 'stop' }) : setMusic({ queue: [], playing: false, position: 0 })),
    add: (t: Track) => {
      setMusic((m) => ({ ...m, queue: [...m.queue, t], playing: m.queue.length === 0 ? true : m.playing }));
      addMsg({ system: true, text: `🎵 Sıraya eklendi: ${t.title}` });
    },
    remove: (trackId: string) => setMusic((m) => ({ ...m, queue: [m.queue[0], ...m.queue.slice(1).filter((t) => t.id !== trackId)] })),
    suggest: (t: Track) => {
      addMsg({ userId: 'me', text: `🎵 Şarkı önerisi: ${t.title}` });
      setPanel(null);
    },
  };

  // Paylaş: in-app friends (people I follow or message), as a chat card that opens the room.
  const shareRoom = () => setPanel('invite');
  const shareExternal = () => shareLink(`Similar Club'da "${title}" odasına gel! 🎙️ Şu an ${listeners} kişi dinliyor.`, `Oda ID: ${roomIdText({ id, code: serverRoomCode(id) })}`);
  // A server room: the real people I follow or write to (never sample people); the share goes as a direct message.
  // The people I last wrote with come first ("Son mesajlaştıkların"), then the rest of my chats and follows.
  // Sorted again only when my chats, follows or blocks change, not each time the room is drawn.
  const { friends, recentCount } = useMemo(() => {
    const ids = shareFriendIds(conversations, following, (uid) => !blocked.has(uid) && (real ? isServerId(uid) : USERS.some((u) => u.id === uid)));
    return { friends: [...ids.recent, ...ids.rest].map(userById), recentCount: ids.recent.length };
  }, [conversations, following, blocked, real]);
  const sendToFriend = (uid: string) => {
    if (real) {
      if (offlineBlocked()) return;
      // My chat shows the room card; the message itself is the invite line with the room's number (lib/room-social).
      const ref = api.newRef();
      const text = roomShareText(title, roomIdText({ id, code: serverRoomCode(id) }));
      sendMessage(uid, text, true, { roomId: id, title, cover }, ref);
      setSharedTo((s) => new Set(s).add(uid));
      liveDm(uid, text, ref, (r) => {
        if (r.ok) return app.markMessageSent(uid, ref, r.message);
        app.setMessageFailed(uid, ref, r.reason, r.retry);
        setSharedTo((s) => new Set([...s].filter((x) => x !== uid)));
        showAlert('Davet gönderilemedi', r.reason);
      });
      return;
    }
    sendMessage(uid, roomInviteText(title), true, { roomId: id, title, cover });
    setSharedTo((s) => new Set(s).add(uid));
    // Some friends come right away (a demo stand-in for them opening the card).
    setTimeout(() => {
      if (Math.random() < 0.5 || getRoom(id)?.members.includes(uid)) return;
      if (!joinPresence(id, uid, { eventId: `share:${uid}:${msgId()}` }).ok) return;
      arrivals.set(uid, Date.now());
      addMsg({ system: true, join: true, about: uid, text: `📨 ${userById(uid).name} davetinle odaya girdi` });
    }, 2500);
  };
  // A server room: the server counts the followers, sends the notices and keeps the 24 hours (server/api/room-social.mjs).
  const followerInvite = useFollowerInvite(id, real && canManage && panel === 'invite');
  // Aileye paylaş / Ajansta paylaş (lib/live/share-targets): the same invite line as a friend's, into those chats.
  const shareTargets = useShareTargets(id, real && panel === 'invite', () => roomShareText(title, roomIdText({ id, code: serverRoomCode(id) })));
  const inviteFollowersLive = () => {
    const info = followerInvite.info;
    if (!info || offlineBlocked()) return;
    const check = canInviteFollowers(myRole, followerInviteAt(info.waitMs, info.readAt));
    if (!check.ok) return showAlert('Davet gönderilemedi', check.reason);
    if (!info.count) return showAlert('Davet edilecek takipçi yok', 'Hesabı ya da odayı takip eden biri olunca davet gönderebilirsin.');
    const owner = followerInviteWho(hostId === 'me' ? null : userById(hostId).name);
    showAlert('Takipçiler davet edilsin mi?', `${owner} ${info.count.toLocaleString('tr-TR')} kişiye davet gider. Günde bir kez.`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Davet gönder',
        onPress: () =>
          staffAction(
            'Davet gönderilemedi',
            () =>
              api.inviteFollowers(id).catch((e: unknown) => {
                followerInvite.reload();
                throw e;
              }),
            (r) => {
              followerInvite.take(r);
              logMod('Takipçilere oda daveti gönderdi', `${r.sent} takipçi`);
              addMsg({ system: true, text: `📣 Oda daveti ${r.sent.toLocaleString('tr-TR')} takipçiye gönderildi` });
            },
          ),
      },
    ]);
  };
  // "Odaya davet et" (owner/admins): everyone who follows the room's account or the room, once every 24 hours per room.
  const inviteFollowers = () => {
    if (offlineBlocked()) return;
    const check = canInviteFollowers(myRole, followerInvites[id]);
    if (!check.ok) return showAlert('Davet gönderilemedi', check.reason);
    const count = followerCount(hostId);
    const owner = followerInviteWho(hostId === 'me' ? null : userById(hostId).name);
    showAlert('Takipçiler davet edilsin mi?', `${owner} ${count.toLocaleString('tr-TR')} kişiye davet gider. Günde bir kez.`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Davet gönder',
        onPress: () => {
          markFollowerInvite(id, Date.now());
          logMod('Takipçilere oda daveti gönderdi', `${count} takipçi`);
          addMsg({ system: true, text: `📣 Oda daveti ${count.toLocaleString('tr-TR')} takipçiye gönderildi` });
          const room = getRoom(id);
          knownFollowers(hostId)
            .filter((uid) => !room?.members.includes(uid) && !blocked.has(uid))
            .slice(0, 2)
            .forEach((uid, i) =>
              setTimeout(() => {
                if (!joinPresence(id, uid, { eventId: `followers:${uid}:${msgId()}` }).ok) return;
                arrivals.set(uid, Date.now());
                addMsg({ system: true, join: true, about: uid, text: `📨 ${userById(uid).name} takipçi davetiyle odaya girdi` });
              }, 3000 * (i + 1)),
            );
        },
      },
    ]);
  };

  // Hızlı kontroller (the settings button in the top bar, the room's staff): Cilveli Mod, Sohbeti temizle and shortcuts.
  const toggleCilve = () => {
    if (cilveBusy || offlineBlocked()) return;
    const next = !cilve.on;
    const go = () => {
      setCilveBusy(true);
      void setCilve(id, next).then((r) => {
        setCilveBusy(false);
        if (!r.ok) return showAlert('Cilveli Mod değiştirilemedi', r.reason);
        addMsg({ system: true, text: next ? '💗 Cilveli Mod açıldı: mikrofondakilerin bugün aldığı hediyeler altlarında görünür' : 'Cilveli Mod kapandı' });
        logMod(next ? 'Cilveli Modu açtı' : 'Cilveli Modu kapattı', '');
      });
    };
    if (next) return go();
    showAlert('Cilveli Mod kapatılsın mı?', 'Yeniden açıldığında mikrofondaki herkesin cilvesi sıfırdan başlar.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Kapat', style: 'destructive', onPress: go },
    ]);
  };
  const clearChat = () =>
    showAlert('Sohbet herkes için temizlensin mi?', 'Odadaki herkesin ekranındaki sohbet silinir. Kötü sözleri herkesin ekranından kaldırmak için kullan.', [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Temizle',
        style: 'destructive',
        onPress: () => {
          if (!real) return void (wipeChat(app.me.name), logMod('Sohbeti temizledi', ''));
          if (offlineBlocked()) return;
          void clearChatForAll(id).then((r) => {
            if (!r.ok) return showAlert('Sohbet temizlenemedi', r.reason);
            // The server's packet empties it on every phone, mine too; here at once all the same.
            wipeChat(app.me.name);
            logMod('Sohbeti temizledi', '');
          });
        },
      },
    ]);
  const quickControls: QuickControl[] = [
    ...(real ? [{ key: 'cilve', label: 'Cilveli Mod', icon: 'heart' as const, hue: '#FF5FA8', on: cilve.on, hint: cilve.on ? 'Açık' : 'Kapalı', busy: cilveBusy, stay: true, onPress: toggleCilve }] : []),
    { key: 'clear', label: 'Sohbeti temizle', icon: 'trash-bin' as const, hue: '#38BDF8', onPress: clearChat },
    ...(canManage && (micQueue || queue.length > 0) ? [{ key: 'requests', label: 'Mikrofon istekleri', icon: 'hand-left' as const, hue: '#A78BFA', hint: queue.length ? `${queue.length} istek` : undefined, onPress: () => setPanel('requests') }] : []),
    ...(canStage ? [{ key: 'layout', label: 'Yayın modu', icon: 'grid' as const, hue: '#F59E0B', onPress: () => setLayoutsOpen(true) }] : []),
    ...(canControlMusic ? [{ key: 'music', label: 'Müzik', icon: 'musical-notes' as const, hue: '#F472B6', onPress: () => setPanel('music') }] : []),
    ...(real && canControlMusic && danceOn ? [{ key: 'dance', label: 'Dans Pisti', icon: 'disc' as const, hue: '#C084FC', hint: dance ? `${dance.level}. seviye` : undefined, on: dance ? true : undefined, onPress: () => setPanel('dance') }] : []),
    ...(bossOn ? [{ key: 'boss', label: 'Patron koltuğu', icon: 'ribbon' as const, hue: '#FBBF24', onPress: () => setBossSheet(true) }] : []),
    ...(canManage ? [{ key: 'mod', label: 'Moderasyon', icon: 'shield-checkmark' as const, hue: '#34D399', onPress: () => setPanel('mod') }] : []),
    { key: 'all', label: 'Tüm ayarlar', icon: 'settings' as const, hue: '#94A3B8', onPress: () => setPanel('settings') },
  ];
  const menuSections: MenuSection[] = [
    {
      title: 'Etkileşim',
      variant: 'round',
      items: [
        // In live mode Oda içi PK runs on the server (lib/live/pk), so only in a server room.
        ...(myRole !== 'member' && !pk && (!liveMode() || real) ? [{ key: 'pk', label: 'PK', emoji: '⚔️', art: artSource('pk-takim-pk'), colors: ['#FF6576', '#B81F66'] as [string, string], onPress: () => (setPanel(null), setPkSetup(true)) }] : []),
        ...(canFunctions ? [{ key: 'poll', label: 'Anket', emoji: '📊', art: ROOM_ICON_ART.poll, colors: ['#0EA5E9', '#2563EB'] as [string, string], onPress: () => setPanel('poll') }] : []),
        ...(roomType === 'qa' ? [{ key: 'qa', label: 'Sorular', emoji: '❓', art: ROOM_ICON_ART.questions, colors: ['#F97316', '#DC2626'] as [string, string], onPress: () => setPanel('qa'), badge: questions.filter((q) => !q.picked).length }] : []),
        // Oyun masası: free Okey, Pişti, Batak, Ludo and Fiske (docs/MASA_OYUNLARI.md); everyone may look, the staff open it.
        ...(real && !featureOff('tables') ? [{ key: 'table', label: 'Oyun masası', art: ROOM_ICON_ART.table, colors: ['#F2C76E', '#B8860B'] as [string, string], onPress: () => (setPanel(null), openTable()) }] : []),
        ...(real && gamesOn ? [{ key: 'games', label: 'Oyunlar', emoji: '🎮', colors: ['#22C55E', '#0E7490'] as [string, string], onPress: () => (setPanel(null), setGamesOpen(true)) }] : []),
        // Müzik is the room's staff's and its DJs' (they play it); everyone else just hears it.
        ...(canControlMusic ? [{ key: 'music', label: 'Müzik', emoji: '🎵', art: ROOM_ICON_ART.music, colors: ['#C93C4F', '#D02E78'] as [string, string], onPress: () => setPanel('music') }] : []),
        // Dans Pisti: a ready-made song and the characters dancing to it (the team switches it on in Canlı ayarlar).
        ...(real && canControlMusic && danceOn ? [{ key: 'dance', label: 'Dans Pisti', emoji: '🕺', colors: ['#A855F7', '#EC4899'] as [string, string], onPress: () => setPanel('dance') }] : []),
        // DJ modu: the owner's and the DJs' mixer live from the mic (not admins: they are not DJs).
        ...(mayDj ? [{ key: 'dj', label: 'DJ modu', emoji: '🎧', art: ROOM_ICON_ART.dj, colors: ['#7C3AED', '#DB2777'] as [string, string], onPress: () => setPanel('dj') }] : []),
      ],
    },
    // Oda kartı, Oda ayarları, Yayına Katılma Modu, Odadakiler and Katkı sıralaması open from the room's top bar
    // and its card, so the menu doesn't repeat them. Ses and Gürültü Engelleme live in Efektler. Hemen Tanış has
    // its own way in, so it isn't here. Günlük görev comes last: the row ends on the right, by the right thumb.
    {
      title: 'Oda',
      variant: 'tool',
      alignEnd: true,
      items: [
        ...(myQueuePos !== null ? [{ key: 'queue', label: 'Kuyruktan çık', icon: 'exit-outline' as const, onPress: leaveQueue }] : []),
        { key: 'share', label: 'Paylaş', icon: 'arrow-redo-outline', onPress: shareRoom },
        { key: 'fx', label: 'Efektler ve ses', icon: 'sparkles-outline', badge: settings.effectsOff ? 'off' : 'on', onPress: () => setPanel('effects') },
        { key: 'events', label: 'Aktivite', icon: 'calendar-outline', onPress: () => setPanel('events') },
        { key: 'tasks', label: 'Günlük görev', icon: 'checkbox-outline', onPress: () => router.push('/gorevler') },
      ],
    },
  ];
  // Oda ayarları (everyone): the room's own settings for staff, then the room tools (Moderasyon, Giriş
  // yasakları, Oda yöneticileri) and my own settings for this room. A sheet opened here comes back here.
  const fromSettings = (open: () => void) => () => (menuReturn.current.push('settings'), open());
  const settingsSections: SettingsSection[] = [
    ...(canManage
      ? [
          {
            title: 'Oda yönetimi',
            rows: [
              { key: 'mod', label: 'Moderasyon', hint: 'Yavaş mod, yasaklı kelimeler, yasaklar ve oda günlüğü', onPress: fromSettings(() => setPanel('mod')) },
              ...(real
                ? [
                    { key: 'bans', label: 'Giriş yasakları', value: String(staff.bans?.length ?? 0), hint: 'Odadan atılanlar ve kara liste; yasağı buradan kaldırırsın', onPress: fromSettings(openBans) },
                    {
                      key: 'admins',
                      label: 'Oda yetkilileri',
                      // The owner counts (owners, 15 Dec 2026): "2/3" in a Lv.1 room with one admin.
                      value: `${staff.admins.length + 1}/${liveStaffLimit(level)}`,
                      hint: `Sen dahil; en çok ${liveSuperCap(level)} Süper Yönetici (oda adı, bülten ve etkinlikler)`,
                      onPress: fromSettings(openAdmins),
                    },
                    ...(myRole === 'owner'
                      ? [
                          { key: 'djs', label: 'DJ’ler', value: `${djIds.length}/${djCapacity(level)}`, hint: 'Odada yalnızca müzik çalarlar; başka yetkileri yok', onPress: () => fromSettings(openDjs)() },
                          { key: 'seatColor', label: 'Koltuk rengi', value: seatColorName(seatColor), hint: 'Boş mikrofonların rengi; odadaki herkes görür', onPress: fromSettings(() => setPanel('seatColor')) },
                        ]
                      : []),
                  ]
                : []),
            ],
          },
        ]
      : []),
    {
      title: 'Benim ayarlarım',
      rows: [
        { key: 'effects', label: 'Efektler ve ses', value: soundOff ? 'Oda sesi kapalı' : settings.effectsOff ? 'Efektler kapalı' : 'Açık', onPress: fromSettings(() => setPanel('effects')) },
        { key: 'msg', label: 'Mesaj ayarları', hint: 'Sohbette giriş, hediye ve bot mesajları', onPress: fromSettings(() => setPanel('msgSettings')) },
        { key: 'decor', label: 'Süsler', hint: 'Çerçeve, giriş efekti ve sohbet balonu (Mağaza)', onPress: () => (menuReturn.current.push('settings'), router.push('/magaza')) },
      ],
    },
  ];

  // Oda kartı: shortcuts to the room's sheets; a sheet opened from the card comes back to it.
  const fromCard = (open: () => void) => () => (menuReturn.current.push('info'), open());
  const cardActions = [
    { key: 'settings', label: 'Oda ayarları', icon: 'settings-outline' as const, onPress: fromCard(() => setPanel('settings')) },
    { key: 'people', label: 'Odadakiler', icon: 'people-outline' as const, onPress: fromCard(() => (setPanel(null), setPeopleOpen(true))) },
    { key: 'contrib', label: 'Katkı sıralaması', icon: 'trophy-outline' as const, onPress: fromCard(() => setPanel('contrib')) },
    { key: 'events', label: 'Etkinlikler', icon: 'calendar-outline' as const, onPress: fromCard(() => setPanel('events')) },
    ...(canStage ? [{ key: 'layout', label: 'Yayına Katılma Modu', icon: 'grid-outline' as const, onPress: fromCard(() => (setPanel(null), setLayoutsOpen(true))) }] : []),
    ...(canManage && (micQueue || queue.length > 0) ? [{ key: 'requests', label: 'Mikrofon istekleri', icon: 'hand-left-outline' as const, onPress: fromCard(() => setPanel('requests')) }] : []),
    ...(canManage ? [{ key: 'mod', label: 'Moderasyon', icon: 'shield-checkmark-outline' as const, onPress: fromCard(() => setPanel('mod')) }] : []),
    { key: 'effects', label: 'Efekt ayarları', icon: 'sparkles-outline' as const, onPress: fromCard(() => setPanel('effects')) },
  ];

  // Room card data (members, clan). A server room: its members as the server keeps them, never demo people. The
  // count is the room's people, its owner and staff with its members (the server's total; my own demo room's alike).
  const roomMembers = isOwn ? ['me', ...myRoom.memberIds] : real ? (serverMembers?.ids ?? []) : [...(membership === 'member' ? ['me'] : []), ...USERS.filter((u) => !kicked.has(u.id) && !blocked.has(u.id)).slice(0, 10).map((u) => u.id)];
  const memberTotal = isOwn
    ? roomPeopleCount([hostId, ...superIds, ...adminIds], roomMembers)
    : real
      ? (serverMembers?.total ?? 0)
      : Math.min(liveMemberLimit(level), Math.round(base!.listeners * 1.8)) + (membership === 'member' ? 1 : 0);
  // The members the cap counts: the owner and staff take no member's place (server/api/rooms.mjs memberCount).
  const memberJoined = isOwn ? myRoom.memberIds.filter((m) => m !== hostId && !superIds.includes(m) && !adminIds.includes(m)).length : real ? (serverMembers?.joined ?? 0) : memberTotal;
  const ownFamily = FAMILIES.find((f) => f.id === familyId);
  const ownAgencyName = agencyId === 'own' ? ownedAgency?.name : AGENCIES.find((a) => a.id === agencyId)?.name;
  const otherFamily = FAMILIES[(Number(id.replace(/\D/g, '')) || 0) % FAMILIES.length];
  // A server room's card shows its owner's family on the server (never a demo family).
  const clan = real
    ? ownerFamily
      ? { label: ownerFamily.name, href: `/aile?id=${encodeURIComponent(ownerFamily.id)}` as Href }
      : null
    : isOwn
      ? familyId
        ? { label: ownFamily ? `${ownFamily.emoji} ${ownFamily.name}` : 'Ailem', href: '/aile' as const, ...(ownFamily ? {} : { art: artSource('oda-ailem') }) }
        : ownAgencyName
          ? { label: ownAgencyName, href: '/ajans' as const, art: ROOM_ICON_ART.agency }
          : null
      : base!.agency
        ? { label: 'Ajans odası', href: '/ajans' as const, art: ROOM_ICON_ART.agency }
        : level >= 5
          ? { label: `${otherFamily.emoji} ${otherFamily.name}`, href: '/aile' as const }
          : null;
  // Next to the trophy: a server room's top three of today's Cömertlik as the server counts it (the board's own list),
  // the same on every phone whenever it came in; the demo's from this visit's gifts.
  const serverTop = useRoomTop(id, real && unlocked, gifts.log);
  // The demo's three: drawn again only when they change, not with each gift.
  const demoTop = useCell(gifts.sent, real ? noTop : topThreeKey);
  // Oda roketi (lib/live/room-rocket): a server room's rocket today; read again after gifts and when it launches.
  const roomRocket = useRoomRocket(real && unlocked ? id : null, { open: panel === 'rocket', gifts: gifts.log, onNews: playRocketFx });
  // The sliding icon at the right: the rocket while it is on, then the Çiftler Sıralaması (a server room).
  const shortcutsShown = full && !comboOpen && !moving && !emojiOpen && !typing && !chatRefused && real && unlocked;
  const rocketNow = roomRocket.rocket?.on ? roomRocket.rocket : null;
  const top3 = real ? serverTop : demoTop ? demoTop.split('\n') : [];

  // Mic invites I sent: announce each answer once (accepted, declined, no answer, no free mic left).
  // Invites answered before this visit (the presence server keeps them) are taken as already announced.
  const inviteSeen = useRef<Record<string, InviteStatus> | null>(null);
  useEffect(() => {
    const first = inviteSeen.current === null;
    const seen = inviteSeen.current ?? {};
    const changes = first ? [] : live.invites.filter((i) => i.fromId === 'me' && i.status !== 'pending' && seen[i.id] !== i.status);
    live.invites.forEach((i) => (seen[i.id] = i.status));
    inviteSeen.current = seen;
    if (!changes.length) return;
    const t = setTimeout(() =>
      changes.forEach((i) => {
        const who = userById(i.toId).name;
        const text: Partial<Record<InviteStatus, string>> = {
          accepted: `✅ ${who} mikrofon davetini kabul etti · ${(i.seat ?? 0) + 1}. mikrofona geçti`,
          declined: `${who} mikrofon davetini reddetti`,
          expired: `${who} mikrofon davetine yanıt vermedi`,
          failed: `${who} daveti kabul etti ama boş mikrofon kalmadı; mikrofona alınmadı`,
        };
        if (text[i.status]) addMsg({ id: `inv:${i.id}:${i.status}`, system: true, text: text[i.status]! });
      }),
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live.invites]);
  // In someone else's demo room the host invites me to a mic once per visit while I'm on the Balkon (simulated;
  // never in a server room, where the host is a real person).
  const onBalcony = unlocked && !isOwn && !real && !amSeated && view.balconyIds.includes('me');
  const hostInvited = useRef(false);
  useEffect(() => {
    if (!onBalcony || hostInvited.current) return;
    const t = setTimeout(() => {
      hostInvited.current = true;
      inviteToMic(id, hostId, 'me');
    }, 40_000);
    return () => clearTimeout(t);
  }, [onBalcony, id, hostId]);
  const myInvite = live.invites.find((i) => i.toId === 'me' && i.status === 'pending');
  const answerMyInvite = (accept: boolean) => {
    // Already on a mic (the Patron seat): the invite moves me, and the mic stays as it was.
    const wasOnMic = amSeated;
    if (!myInvite || offlineBlocked() || (accept && devicesBusy())) return;
    const serverId = real ? serverInviteId(myInvite.id) : null;
    if (serverId !== null) {
      // The invite's mic, or for an invite to any mic the first free one here; the server checks it is still free.
      const seat = pickInviteSeat(myInvite.seat, allSeats, lockedSeats, !crownKept);
      if (accept && seat < 0) return showAlert('Mikrofona geçilemedi', 'Boş mikrofon kalmadı; mikrofona geçilemedi.');
      if (accept) acceptedSeat.current = seat;
      return staffAction(
        'Mikrofona geçilemedi',
        () =>
          api
            .answerMicInvite(serverId, accept, accept && myInvite.seat === undefined ? seat : undefined)
            .catch((e: unknown) => {
              acceptedSeat.current = null;
              throw e;
            })
            .finally(reloadInvites),
        (inv) => {
          if (gone.current) return;
          if (!accept) return addMsg({ system: true, text: 'Mikrofon davetini reddettin' });
          if (inv.status === 'accepted' && !wasOnMic) setMicOn(true);
        },
      );
    }
    const r = answerInvite(id, myInvite.id, 'me', accept);
    if (!r.ok) return showAlert('Mikrofona geçilemedi', r.reason);
    if (!accept) return addMsg({ system: true, text: 'Mikrofon davetini reddettin' });
    setMyQueuePos(null);
    if (!wasOnMic) setMicOn(true);
  };

  // Chat: message settings apply to the Tümü tab.
  const visibleInAll = useCallback(
    (m: FeedMsg) => (msgFilter.bot || !m.bot) && (msgFilter.joins || !m.join) && (msgFilter.gifts || kindOf(m) !== 'gift'),
    [msgFilter],
  );
  const mentionsSeen = useCallback((ids: string[]) => setUnseenMentions((l) => seenMentions(l, ids)), []);
  // A line on screen counts as seen only while the chat can be read: the room in front, no sheet over it.
  const chatAttended = full && !panel && !giftOpen && !peopleOpen && !inboxOpen && !person && !sheet && !seatMenu;

  const peopleActions: ParticipantActions = {
    invite: (uid) => {
      if (!sendMicInvite(uid, inviteSeat ?? undefined) || inviteSeat === null) return;
      setInviteSeat(null);
      setPeopleOpen(false);
    },
    micMute: (uid, muted) => {
      if (offlineBlocked()) return;
      if (real) {
        setPeopleOpen(false);
        return serverMicMute(uid, userById(uid).name, muted);
      }
      const r = setMicMute(id, 'me', uid, muted);
      if (!r.ok) return showAlert('Yapılamadı', r.reason);
      logMod(muted ? 'Mikrofonunu susturdu' : 'Mikrofonunu açtı', userById(uid).name);
    },
    kick: confirmKick,
    profile: (uid) => {
      setPeopleOpen(false);
      afterSheet(() => openPerson(uid));
    },
    gift: (uid) => {
      setPeopleOpen(false);
      setGiftTo(uid);
      afterSheet(() => setGiftOpen(true));
    },
    block: (uid) => app.toggleBlock(uid),
    report: (uid) =>
      // From the person card: their lines in the chat on this phone are listed to pick from, and the room goes with it.
      reporting.start({ type: 'user', id: uid, name: userById(uid).name, photo: userById(uid).avatar, publicNo: userById(uid).publicNo, room: real ? id : undefined, lines: personLines(feed.get(), uid, messagePreview, PICK_LIST_MAX) }, () => {
        const no = createTicket('Şikâyet', `Kullanıcı şikâyeti: ${userById(uid).name} (${uid}) · oda ${title} (${id})`);
        showAlert('Şikâyet alındı', `Talep numaran #${no}. Durumu Destek ekranından izleyebilirsin.`);
      }),
  };

  // PK end: the result once per viewer, then the crown screen (cancelled PKs have no crowns).
  const pkEnded = endedPkFor(lastPk, watchedPks);
  const showPkResult = !!pkEnded && full && !pkStore.seen.includes(pkEnded.id);
  const showCrowns = !!pkEnded && full && pkEnded.status === 'done' && pkStore.seen.includes(pkEnded.id) && !pkStore.seen.includes(`${pkEnded.id}:crowns`);
  const closePkResult = () => {
    if (!pkEnded) return;
    markPkSeen(pkEnded.id);
    if (pkEnded.status !== 'done') markPkSeen(`${pkEnded.id}:crowns`);
  };

  // Minimized: nothing of the room may stay open over other screens (sheets are Modals). Derived from `full`, so it happens in the same render.
  const [wasFull, setWasFull] = useState(full);
  if (full !== wasFull) {
    setWasFull(full);
    if (full && reopenOnReturn) {
      setPanel(reopenOnReturn);
      setReopenOnReturn(null);
    }
    if (!full) {
      // Left for another screen from a sheet (a menu item, a profile from the card): it opens again on the way back.
      setReopenOnReturn(panel === 'menu' || panel === 'settings' || panel === 'info' ? panel : null);
      setPanel(null);
      setGiftOpen(false);
      setPeopleOpen(false);
      setInboxOpen(false);
      setInviteSeat(null);
      setSheet(null);
      setSeatMenu(null);
      setPerson(null);
      setEmojiOpen(false);
      setPkSetup(false);
      setMoving(null);
      setEntries(emptyEntryLine());
    }
  }
  // The same for what floats over the room (cells are never set while drawing; minimized, the room draws none of them).
  useLayoutEffect(() => {
    if (full) return;
    flights.set([]);
    bursts.set([]);
    fxStage.set(emptyStage<StagePlay>());
    combo.set(null);
    luckyStrips.set([]);
    stripsLive.current.forEach((w) => clearTimeout(w.timer));
    stripsLive.current.clear();
  }, [full, flights, bursts, fxStage, combo, luckyStrips]);
  // Video Odası Gizlilik Koruması: while the room is on screen, this phone blocks screenshots and screen recording.
  const noCapture = full && (real ? !!liveRules?.videoPrivacy : isOwn && myRoom.videoPrivacy);
  useEffect(() => {
    if (!noCapture || Platform.OS === 'web') return;
    const key = `oda-${id}`;
    void ScreenCapture.preventScreenCaptureAsync(key).catch(() => {});
    return () => void ScreenCapture.allowScreenCaptureAsync(key).catch(() => {});
  }, [noCapture, id]);
  // The chat field may hold the keyboard; it must not stay up over the next screen.
  useEffect(() => {
    if (!full) Keyboard.dismiss();
  }, [full]);
  /** Mic-on-but-not-sending, for the mic button and screen readers. */
  const heldHint = block ? `Mikrofonun açık ama şu an ses gitmiyor: ${MIC_BLOCK_LABEL[block]}. Kapatmak için dokun` : undefined;

  // "Küçült" (the chat's fold tab, or a large chat): every mic becomes a small numbered circle in a strip at the
  // top (ten to a row) and the chat takes all the room below it; "Büyüt" brings the mics and the chat back.
  // A team PK keeps its arena (the teams need their sides).
  const [seatsSmall, setSeatsSmall] = useState(() => isLargeChat(getChatShare()));
  const strip = seatsSmall && !teamPk;
  // The stage (components/room/fit-stage): every mic count gets the same faces (lib/seat-fit FACE_STD), smaller only
  // when the phone is too short for them, and the chat takes the rest. A chosen layout keeps its rows; the classic
  // grid picks how many mics go to a row (full rows). The mic strip and a team PK keep their sizes.
  // Every seat keeps the line its PK points go on (lib/seat-fit PK_LINE), so a Normal PK starting or ending doesn't
  // move or resize a single mic; a cross-room PK's board is added to the stage like any board and the chat gives way.
  const fitOpts: FitOpts = { boss: bossOn };
  const plan = layout ? layoutPlan(layout.layoutSchema, win.width, theme === 'pk') : null;
  // A layout with camera seats (lib/camera-stage): the cameras as big as they can be; a Takım PK keeps them, each team on
  // its side. "Büyüt" gives one person's camera the whole stage on this phone, until it goes off or they leave the seat.
  const camSeats = layout && isCameraStage(layout.layoutSchema) ? cameraShape(layout.layoutSchema) : null;
  const bigSeat = bigCam && camSeats && !strip && camOf(bigCam) ? camSeats.cams.flat().find((i) => allSeats[i] === bigCam) : undefined;
  if (bigCam && bigSeat === undefined) setBigCam(null);
  const camShape = !camSeats ? null : bigSeat !== undefined ? bigShape(camSeats, bigSeat) : teamPk ? teamShape(camSeats, allSeats.map((uid) => (uid ? teamOf(teamPk, uid)?.id : null))) : camSeats;
  const fullCam = layout?.layoutSchema.tile === 'full' && !teamPk;
  const bigId = bigSeat === undefined ? null : toServer(bigCam!);
  useEffect(() => {
    focusCam(bigId);
    return () => focusCam(null);
  }, [bigId]);
  const enlarge = useSteady((i: number) => setBigCam(allSeats[i]));
  const shrink = useSteady(() => setBigCam(null));
  // --- Odalar arası kaydırma (owners, 21 Nov 2026): up on the stage, the next open room; down, the one before -----
  useServerRoomRow(id);
  const switchRoom = (dir: 1 | -1) => {
    const live = liveMode();
    const next = swipeRoom(live ? serverRoomsNow() : ROOMS, { current: id, blocked, needsPassword: (r) => (live ? isLockedRoom(r.id) && !roomPassword(r.id) : !!r.password) }, dir);
    if (!next) {
      tapHaptic();
      return addMsg({ system: true, text: dir === 1 ? 'Sırada başka açık oda yok.' : 'Bundan önce açık oda yok.' });
    }
    const go = () => {
      tapHaptic();
      // As "Şu an popüler" in the leave sheet: this room ends as a switch does (mic off, voice closed, membership
      // left); the route is held while it goes, then shows the other room in its place.
      setLeaving(true);
      endRoom('switched');
      setTimeout(() => router.replace({ pathname: '/oda/[id]', params: { id: next.id } }), 0);
    };
    // On a mic, or running the room: a swipe never takes them out unasked.
    if (amSeated || canManage)
      return showAlert('Başka odaya geçilsin mi?', `"${next.title}" odasına geçersen ${amSeated ? 'mikrofonu bırakırsın ve ' : ''}bu odadan çıkarsın.`, [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Geç', onPress: go },
      ]);
    go();
  };
  const stageFit = strip || (teamPk && !camShape) ? null : (h: number, like?: Fitted, spare?: number) => (camShape ? fitCameras(camShape, win.width, h, fitOpts, like, spare) : layout && plan ? fitLayout(layout.layoutSchema, plan, h, fitOpts, like) : fitGrid(allSeats.length, win.width, h, fitOpts, like));
  // The strip's mics: a tenth of the row each, so ten fit and fewer stay together on the left.
  const stripW = Math.floor((Math.min(win.width, 640) - 16) / 10);
  const stripSlot: ArenaSlot = { width: stripW, size: Math.max(24, Math.min(34, stripW - 8)) };
  // Empty / locked / invite pending / mic on / mic off / muted by the room, per numbered mic.
  const slots = useMemo(() => slotStates(live, (uid) => uid === 'me' && !sending), [live, sending]);
  const pressSeat = useSteady(onSeatPress);
  // A mic inside a full-screen table's window: sitting down happens there, a menu or card belongs to the room behind it,
  // so the window goes first.
  const pressOverTable = useSteady((i: number) => {
    if (!allSeats[i] && !canManage && !moving) return pressSeat(i);
    closeTable();
    setTimeout(() => pressSeat(i), 450);
  });
  // The effects over the room are drawn once, not with each of its draws: what they call stays the same function.
  const closeCue = useSteady(endFx);
  const pressCombo = useSteady(tapCombo);
  const endCombo = useSteady(() => combo.set(null));
  const entryDone = useSteady(nextEntry);
  const seatLocked = (i: number) => lockedSeats.includes(i) || ((i > 0 || !crownKept) && !amSeated && seatAccess(micQueue, myRole) === 'request');
  const renderSeat = (i: number, extra?: { host?: boolean; compact?: boolean; slot?: ArenaSlot; grid?: ArenaSlot; next?: Beside; prev?: Beside; mini?: boolean; layer?: number; /** A camera seat as its picture (lib/camera-stage). */ cam?: CamLook; /** On the row over an open table; 'window': inside a full-screen one. */ row?: boolean | 'window' }) => {
    const uid = allSeats[i];
    // Lv4 bond line: this seat draws the line to the next one behind both frames, the knot of the one from the seat
    // before over them (lib/bond-link).
    const link = bondParts(roomBonds, allSeats, i, extra?.next, extra?.prev, linkCouples);
    const host = extra?.slot ? false : (extra?.host ?? i === 0);
    if (extra?.cam)
      return (
        <CamSeat
          key={i}
          {...extra.cam}
          index={i}
          userId={uid}
          crown={i === 0 && uid === hostId}
          front={camFront}
          muted={uid === 'me' ? !sending : !!uid && peersMicOff.has(uid)}
          modMuted={!!uid && mutedUsers.has(uid)}
          talkers={talkers}
          teamColor={teamColorOf(uid)}
          pkPoints={pkPointsOf(uid)}
          cilve={cilveOf(uid)}
          cilveTop={!!uid && cilveFirst.has(uid)}
          reactions={settings.seatReactions ? reactions : undefined}
          still={settings.reduceMotion}
          anchorRef={seatAnchor(uid, i)}
          face={seatFace(uid)}
          onPress={extra.cam.thumb && extra.cam.track ? enlarge : pressSeat}
        />
      );
    return (
      <Seat
        key={i}
        index={i}
        userId={uid}
        rank={uid ? rankLookFor(uid) : null}
        gender={uid === 'me' ? (app.me.showGender === false ? null : (app.me.gender ?? null)) : uid ? lookFor(uid)?.gender : undefined}
        wave={uid && eventDress ? eventDress : uid === 'me' ? (equipped.wave ?? micWave(app.micFx ?? myRankMicFx) ?? myRankWave) : uid ? (lookFor(uid)?.wave ?? micWave(lookFor(uid)?.micfx)) : undefined}
        host={host}
        // Someone else on the crowned mic: no crown or gold frame on them (components/room/parts Seat).
        crown={host && (!uid || uid === hostId)}
        vipLevel={uid === 'me' ? vipLevel : (uid ? (lookFor(uid)?.vipLevel ?? 0) : 0)}
        {...vipShown(uid === 'me' ? settings : uid ? lookFor(uid) : undefined)}
        frameId={uid && eventDress ? eventDress : uid === 'me' ? myFrame : uid ? (lookFor(uid)?.frame ?? undefined) : undefined}
        talkers={talkers}
        muted={uid === 'me' ? !sending : !!uid && peersMicOff.has(uid)}
        modMuted={!!uid && mutedUsers.has(uid)}
        invitee={!uid && slots[i]?.state === 'invited' && slots[i].invitee ? userById(slots[i].invitee!).name : undefined}
        similarity={uid ? simScores.get(uid) : undefined}
        // The owner on the host's mic has the crown by the name already.
        staff={uid && !(host && uid === hostId) ? staffOf(uid) : undefined}
        // A locked mic 1 shows its lock whatever the rule, so whoever may unlock it sees why it is empty.
        locked={!uid && seatLocked(i)}
        compact={extra?.compact}
        reactions={settings.seatReactions ? reactions : undefined}
        still={settings.reduceMotion}
        anchorRef={seatAnchor(uid, i, !!extra?.row)}
        camera={uid === 'me' ? camOn : !!camOf(uid)}
        teamColor={teamColorOf(uid)}
        pkPoints={pkPointsOf(uid)}
        cilve={cilveOf(uid)}
        cilveTop={!!uid && cilveFirst.has(uid)}
        avatarSize={extra?.slot?.size ?? extra?.grid?.size}
        slotWidth={extra?.slot?.width ?? extra?.grid?.width}
        roomTop={extra?.slot?.top ?? extra?.grid?.top}
        layer={extra?.layer}
        bondLink={link.line}
        bondKnot={link.knot}
        mini={extra?.mini}
        seatColor={seatColor}
        enterDelay={extra?.row ? undefined : Math.min(i, 24) * 22}
        face={seatFace(uid)}
        onPress={extra?.row === 'window' ? pressOverTable : pressSeat}
      />
    );
  };

  // The Patron seat plays its holder's emoji like any mic.
  const bossReactions = settings.seatReactions ? reactions : undefined;
  // Its place on the screen, kept with the mics' (gift flights and a Hamle's kiss or punch).
  const bossAt = (views: Map<string, HostInstance>) => (v: HostInstance | null) => {
    if (!bossId) return;
    if (v) views.set(bossId, v);
    else views.delete(bossId);
  };
  const bossAnchor = bossAt(seatViews);
  // Ludo or Fiske open: the header and the first row of mics stay over the table (owners, 27 Dec 2026).
  const firstRow = roomRow(allSeats.length, win.width, win.height, !!bossId);
  const pressBossOverTable = () => {
    closeTable();
    setTimeout(onBossPress, 450);
  };
  const micsOver = (row: true | 'window') => (
    <View style={[styles.tableRow, { height: firstRow.height, paddingTop: firstRow.top }]}>
      {bossId && <BossSeat userId={bossId} talkers={talkers} onPress={row === 'window' ? pressBossOverTable : onBossPress} dress={eventDress} mini={{ size: firstRow.face - 6, width: firstRow.slot }} reactions={bossReactions} still={settings.reduceMotion} anchor={bossAt(rowViews)} />}
      {Array.from({ length: firstRow.mics }, (_, i) => renderSeat(i, { grid: { width: firstRow.slot, size: firstRow.face, top: firstRow.top }, row }))}
    </View>
  );
  /** The room's emoji panel: over its chat, or ('window') inside a full-screen table's window. */
  const emojiPanel = (where?: 'window') => (
    <EmojiPanel
      fill
      onClose={() => setEmojiOpen(false)}
      onAnimate={sendAnim}
      onGo={where === 'window' ? closeTable : undefined}
      hint={where === 'window' || faceShown() ? undefined : 'Koltukta değilsin; emoji mesaja eklenir.'}
      onPick={(e) => {
        // A Rütbe emoji goes through the server, which checks it (never phone to phone).
        const rankId = stickerIdOf(e);
        if (rankId && isRankEmojiId(rankId)) return void sendRank(rankId);
        // A Hamle pick does something (lib/room-moves); it is never a chat sticker.
        if (isMovePick(stickerIdOf(e))) {
          const move = moveOfPick(stickerIdOf(e));
          if (move) doMove(move);
          return setEmojiOpen(false);
        }
        // Sahne: only from a mic, and not one after another.
        if (isStageSticker(stickerIdOf(e))) {
          if (!amSeated) return showAlert('Önce mikrofona otur', 'Sahne animasyonları oturduğun mikrofonda oynar.');
          if (nowMs() - lastStage.current < STAGE_GAP_MS) return showAlert('Biraz yavaş', 'Birkaç saniye sonra yeniden gönderebilirsin.');
          const duet = duetOf(stickerIdOf(e));
          if (duet && !seatedKey.split(',').some(Boolean)) return showAlert('Mikrofonda başka kimse yok', 'Bu animasyona mikrofondaki bir kişi karşılık verir.');
          lastStage.current = nowMs();
          if (duet) {
            tapHaptic();
            startDuet(duet);
            return setEmojiOpen(false);
          }
        }
        if (faceShown()) {
          if (!amSeated && chatBlocked) return chatMuted ? showSanction(chatMuted) : undefined;
          tapHaptic();
          react('me', e);
          // Server room: the others see it over my seat, or at the table, too (lib/live/room-bus 'react').
          if (real) sendSignal({ t: 'react', emoji: e });
          setEmojiOpen(false);
        } else if (where === 'window') {
          // Off the mic since the panel opened: there is no message field in the window to add it to.
          setEmojiOpen(false);
        } else if (stickerIdOf(e)) send(e);
        else editDraft((d) => d + e);
      }}
    />
  );
  useEffect(() => tableEmoji.set(inWindow && emojiOpen ? emojiPanel('window') : null));
  useEffect(() => tableMics.set(inWindow ? micsOver('window') : null));
  /**
   * The stage's mics, drawn with the sizes FitStage gives them (`f`: null for the strip and a team PK); `boards`: a board
   * or banner is over them (FitStage measures them). The first row's faces have a row's room above them for their
   * frames' crowns, whatever is over them (lib/stage-rows stageTop).
   */
  const stageSeats = (f: Fitted | null, boards: boolean) =>
    teamPk && !camShape ? (
      <>
        {bossOn && (
          <View style={[styles.topRow, { marginTop: 6 }]}>
            <BossSeat userId={bossId} talkers={talkers} onPress={onBossPress} dress={eventDress} reactions={bossReactions} still={settings.reduceMotion} anchor={bossAnchor} />
          </View>
        )}
        <TeamArena pk={teamPk} seats={allSeats} boss={bossId} width={win.width} canManage={canManage && !offline} renderSeat={(i, slot) => renderSeat(i, { slot })} />
      </>
    ) : strip || !f ? (
      <View style={styles.micStrip}>
        {bossOn && <BossSeat userId={bossId} talkers={talkers} onPress={onBossPress} dress={eventDress} mini={stripSlot} reactions={bossReactions} still={settings.reduceMotion} anchor={bossAnchor} />}
        {allSeats.map((_, i) => renderSeat(i, { host: i === 0 && hostSeat, grid: stripSlot, mini: true }))}
      </View>
    ) : layout ? (
      <>
        {bossOn && (
          <View style={[styles.topRow, { marginTop: 6 }]}>
            <BossSeat userId={bossId} talkers={talkers} onPress={onBossPress} dress={eventDress} reactions={bossReactions} still={settings.reduceMotion} anchor={bossAnchor} pkPoints={pkPointsOf(bossId)} />
          </View>
        )}
        {camShape ? (
          <CameraStage
            shape={camShape}
            width={win.width}
            face={f.face}
            tile={f.tile}
            seats={allSeats}
            kept={(i) => seatLocked(i) || slots[i]?.state === 'invited'}
            full={fullCam}
            big={bigSeat ?? null}
            others={bigSeat === undefined ? [] : camSeats!.cams.flat().filter((i) => i !== bigSeat && allSeats[i])}
            videoOf={camOf}
            camOn={camOn}
            onCamera={() => void toggleCam()}
            onFlip={flipCam}
            onBeauty={beautyOffered ? () => setBeautyOpen(true) : undefined}
            onBig={enlarge}
            onSmall={shrink}
            renderSeat={renderSeat}
          />
        ) : (
          <StageLayout
            layout={layout}
            width={win.width}
            face={f.face}
            seats={allSeats}
            pkRoom={theme === 'pk'}
            top={stageTop({ boss: bossOn, boards, layout: true })}
            bonded={(a, b) => !!bondParts(roomBonds, allSeats, a, { index: b, gap: 0 }, undefined, linkCouples).line}
            renderSeat={(i, slot, next, prev) => renderSeat(i, { slot, next, prev })}
          />
        )}
      </>
    ) : (
      <View style={styles.seatGrid}>
        {/* The Patron seat has the row above the mics to itself, in the middle. */}
        {bossOn && (
          <View style={styles.topRow}>
            <BossSeat userId={bossId} talkers={talkers} onPress={onBossPress} dress={eventDress} reactions={bossReactions} still={settings.reduceMotion} anchor={bossAnchor} pkPoints={pkPointsOf(bossId)} />
          </View>
        )}
        {/* Every mic, the host's first, `f.cols` to a row (equal widths, no gap): full rows, the same seats for every
            mic count (lib/seat-fit gridCols), so the stage is symmetric and a new count only adds or takes rows. A
            row higher on the screen is drawn over the rows under it (its names and points pills over a crown's tip). */}
        <View style={[styles.guestGrid, { width: f.cols * f.slot }]}>
          {allSeats.map((_, i) => {
            const at = gridPlace(i, f.cols, allSeats.length, stageTop({ boss: bossOn, boards }));
            return renderSeat(i, {
              grid: { width: f.slot, size: f.face, top: at.top },
              layer: at.layer,
              ...gridBeside(i, allSeats.length, f.cols),
            });
          })}
        </View>
      </View>
    );

  // The effect on the stage now (lib/fx-queue). More recipients of its send join its banner while it plays.

  if (!unlocked) return full ? <PasswordGate title={title} password={password} onPass={() => setUnlocked(true)} /> : null;
  // Minimized: the host hides this view, so drawing seats, chat and effects would be wasted work on
  // every room tick. Session, audio and timers live in hooks above and keep running.
  if (!full) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  // The notices floating over the room start under the Balkon bar, over the chat, so they never lie on the mics (while
  // typing the chat has no room for them: right under the header).
  const noticeTop = Math.max(typing || !headerH || !balkonLine ? insets.top + headerH + 4 : insets.top + headerH + balkonLine + 6, tableEnd ? tableEnd + 6 : 0);
  // A question to answer (its card is at most 134 px tall) stays clear of the controls however short the chat is.
  const promptTop = roomH ? Math.max(insets.top + headerH + 4, Math.min(noticeTop, insets.top + roomH - controlsH - 134)) : noticeTop;
  // While one is up, passing news (a win, an arrival) waits for its turn, so nothing lies over the question.
  const promptUp = (!!myInvite && !offline) || (real && canManage && !!incomingPk && !offline) || !!moving;
  // The chat's lower right corner: the shortcuts float just above the controls and the notes over them.
  const overBar = insets.bottom + controlsH + notesH + 8;
  // Narrow phones: the buttons close up, so the chat's field keeps room for its words.
  const narrowBar = win.width < 380;
  // Dans Pisti over the chat, while its song plays and nothing else has that place: YouTube, a DJ live, the mic strip, a
  // team PK or the field being typed in. A gift's or an entry's video, the emoji panel over it or a game's own window makes it
  // wait.
  const floorNow: FloorNow | null =
    real && dance && liveMusic && nowMusic?.track.bpm && !offline && !metaVideo && !liveDjNames.length && !strip && !teamPk && !typing && !settings.effectsOff
      ? { dance, track: nowMusic.track, music: liveMusic, paused: nowMusic.paused }
      : null;
  // Tam ekran, or someone enlarged: that camera's picture is the room's back.
  const backUid = bigSeat !== undefined ? allSeats[bigSeat] : fullCam ? allSeats[0] : null;
  const backCam = camOf(backUid);
  const floorHold = !visible || underWindow || emojiOpen || !!entryMedia || bigFx;
  return (
    <RoomRoot sheetSpace={sheetRoom}>
      <StageBackdrop theme={theme} background={look.stage} freeId={look.freeId} />
      {floorNow && !danceSmall && <DanceBackdrop floor={floorNow} still={settings.reduceMotion} hold={floorHold} plain={settings.lowData} />}
      {real && <EventThemeLayer event={centreEvents?.running ?? null} />}
      {backCam && <FullCamera key={backUid} track={backCam} mirror={backUid === 'me' && camFront} />}
      {/* A gift's video marked to play here (Yönetim › Hediyeler › Oynatma katmanı): over the background, under the mics and chat. */}
      <StageFx stage={fxStage} muted={fxMuted} still={settings.reduceMotion} lite={settings.lowData} onDone={closeCue} layer="back" />

      <SafeAreaView style={{ flex: 1 }}>
        {/* Only for this room's own field: a sheet's keyboard leaves the room behind it as it is. Its frame is the room
            between the system bars and doesn't change with the keyboard (the window doesn't shrink edge to edge; were
            it to, the taller height is kept while a keyboard is up). */}
        <KeyboardAvoid
          style={{ flex: 1 }}
          enabled={inputFocused || ownKeyboard}
          onLayout={(e) => {
            const h = Math.round(e.nativeEvent.layout.height);
            setRoomH((old) => steadyNext(old, h, Keyboard.isVisible()));
          }}
        >
          <View style={styles.header} onLayout={(e) => setHeaderH(Math.round(e.nativeEvent.layout.height))}>
            <Pressable onPress={() => setPanel('info')} accessibilityLabel={`Oda kartı, Lv.${level}`} hitSlop={4}>
              {/* The room's cover, the same photo as its card in the room list (the owner's photo only while it has none). */}
              <Avatar uri={cover || userById(hostId).avatar} size={36} />
              {/* On the photo's lower edge, so the room's name keeps the line's width; on one line, wider than the photo
                  when it has to be ("Lv.15" wrapped to "Lv.1 / 5" inside the 36 px photo: Güncelleme 7, madde 9). */}
              <View style={styles.levelWrap} pointerEvents="none">
                <View style={styles.levelBadge}>
                  <Text style={styles.levelText} numberOfLines={1} maxFontSizeMultiplier={1}>
                    Lv.{level}
                  </Text>
                </View>
              </View>
            </Pressable>
            {/* The name, and under it the PK and rocket pills. The "N kişi · N mikrofon · oda türü" line is gone
                (Güncelleme 7, madde 9): the people are on the Balkon button, the room type in the Oda kartı. Without a
                pill the name stands in the middle; the block keeps the height of both, so the header never grows (and
                the mics never shrink) when a PK starts or the rocket arrives. */}
            <View style={[styles.headText, { minHeight: Math.ceil(TITLE_LINE * Math.min(win.fontScale || 1, MAX_FONT_SCALE)) + PILL_LINE }]}>
              <Pressable onPress={() => setPanel('info')} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                {!!password && <Ionicons name="lock-closed" size={13} color={colors.textDim} />}
                <Text style={styles.title} numberOfLines={1}>
                  {title}
                </Text>
                {hostId !== 'me' && <RoomFollowHeart roomId={id} title={title} />}
              </Pressable>
              {(soloPk || roomRocket.rocket?.on) && (
                <View style={styles.subLine}>
                  {/* Normal PK: its timer pill leads the line; on a narrow phone the line's end gives way, not the pill. */}
                  {soloPk && <SoloPkPill pk={soloPk} canManage={canManage && !offline} />}
                  {roomRocket.rocket?.on && <RocketPill rocket={roomRocket.rocket} onPress={() => setPanel('rocket')} />}
                </View>
              )}
            </View>
            {canManage && (micQueue || queue.length > 0) && (
              <Pressable onPress={() => setPanel('requests')} accessibilityLabel={`Konuşma istekleri, ${queue.length} kişi`} hitSlop={HEAD_SLOP}>
                <Art name="oda-konusmaci-kuyrugu-el-kaldir" size={25} />
                {queue.length > 0 && (
                  <View style={styles.reqBadge}>
                    <Text style={styles.reqBadgeText}>{queue.length}</Text>
                  </View>
                )}
              </Pressable>
            )}
            {/* The top three open the same board as the trophy, which stands in for them until someone has given. */}
            {top3.length > 0 ? (
              <Pressable onPress={() => setPanel('contrib')} style={{ flexDirection: 'row' }} accessibilityLabel="İlk 3 katkı" hitSlop={HEAD_SLOP}>
                {top3.map((uid, i) => (
                  <View key={uid} style={[styles.topAvatar, { marginLeft: i ? -14 : 0, borderColor: ['#FBBF24', '#CBD5E1', '#F59E0B'][i] }]}>
                    <Avatar uri={userById(uid).avatar} size={24} />
                  </View>
                ))}
              </Pressable>
            ) : (
              <Pressable onPress={() => setPanel('contrib')} accessibilityLabel="Katkı sıralaması" hitSlop={HEAD_SLOP}>
                <Ionicons name="trophy" size={20} color={colors.gold} />
              </Pressable>
            )}
            {(isOwn || !!liveSettings) && (
              <Pressable onPress={() => setPanel('quick')} accessibilityLabel="Hızlı kontroller" hitSlop={HEAD_SLOP}>
                <GlyphIcon name="settings-outline" size={20} color="#fff" />
              </Pressable>
            )}
            <Pressable onPress={closeRoomScreen} hitSlop={10} accessibilityRole="button" accessibilityLabel="Odayı kapat: küçült veya odadan çık">
              <Ionicons name="close" size={26} color="#fff" />
            </Pressable>
          </View>

          {/* Stage: boards and mics over the Balkon bar and the chat, the room's top part. The stage doesn't scroll: its
              mics are sized for the height the chat leaves them in the room with no keyboard up, and the chat takes the
              rest (components/room/fit-stage). The keyboard, the emoji panel and the notes over the controls all stay
              under the Balkon bar: the mics never move for them (the emoji plays on your mic); a touch on the stage
              closes the panel (as does the back button). */}
          <FitStage
            fit={stageFit}
            pkTop={pk?.kind === 'cross' ? <PkBoard pk={pk} viewerRoomId={id} canManage={canManage && !offline} /> : teamPk && camShape ? <TeamBoard pk={teamPk} canManage={canManage && !offline} /> : null}
            box={steadyBox(roomH, headerH, controlsH)}
            floor={strip ? 0 : 120}
            onLine={setBalkonLine}
            hidden={tableEnd > 0}
            under={Math.max(0, tableEnd - insets.top - headerH)}
            typing={typing}
            guess={Math.round(win.height * 0.34)}
            onTouchStart={emojiOpen ? () => setEmojiOpen(false) : undefined}
            onSwipe={stageSwipes({ on: settings.roomSwipe, busy: typing || emojiOpen }) ? switchRoom : undefined}
            top={
              <>
                {real && <DjLiveBar names={liveDjNames} me={djMe.on && !djMe.phone} onOpen={mayDj ? () => setPanel('dj') : undefined} />}
                {real && <PhoneSoundBar names={phoneNames} me={djMe.on && !!djMe.phone} micOn={micOn} onOpen={() => setPanel('phone')} />}
                {session && <SessionBanner session={session} />}
                {callActive && (
                  <Pressable style={styles.callBanner} onPress={() => router.push(media.call?.kind === 'match' ? '/tanis' : { pathname: '/arama/[id]', params: { id: media.call!.peerId } })} accessibilityLabel="Görüşmeye dön">
                    <Ionicons name="call" size={16} color={semantic.successInk} />
                    <Text style={styles.callBannerText} numberOfLines={1}>
                      {media.call?.kind === 'match' ? 'Hemen Tanış' : 'Bire bir'} görüşmedesin · odada dinleyicisin
                    </Text>
                    <Text style={styles.callBannerGo}>Dön</Text>
                  </Pressable>
                )}
                {myQueuePos !== null && (
                  <View style={[styles.queueChipRow, { backgroundColor: 'rgba(255,95,162,0.35)' }]}>
                    <Art name="oda-konusmaci-kuyrugu-el-kaldir" size={18} />
                    <Text style={styles.queueChipText}>Konuşmacı kuyruğundasın · sıran: {myQueuePos + 1}{freeSeatIndex < 0 ? ' · mikrofonlar dolu, bekleme listesindesin' : ''}</Text>
                  </View>
                )}
                {real && <EventRoomBanner data={centreEvents} rank={myRank} onChanged={loadEvents} />}
                {!real && roomType === 'event' && shownEvents.filter((e) => !e.cancelled)[0] && (
                  <Pressable style={styles.eventBanner} onPress={() => setPanel('events')}>
                    <Text style={{ color: '#fff', fontWeight: '800', flex: 1 }} numberOfLines={1}>
                      📅 {shownEvents.filter((e) => !e.cancelled)[0].title} · {shownEvents.filter((e) => !e.cancelled)[0].when}
                    </Text>
                    <Text style={{ color: colors.gold, fontWeight: '800', fontSize: 12 }}>{shownEvents.filter((e) => !e.cancelled)[0].going ? '✓ Katılıyorsun' : 'Katıl →'}</Text>
                  </Pressable>
                )}
                {questions.find((q) => q.picked) && <Text style={styles.queueChip}>🎤 Seçilen soru: {questions.filter((q) => q.picked).slice(-1)[0].text}</Text>}
                {real && <TableStrip roomId={id} onOpen={openTable} />}
                {shownPoll && (
                  <PollCard
                    poll={shownPoll}
                    canManage={real ? canFunctions : myRole !== 'member'}
                    onVote={(i) => (real ? votePoll(i) : setPoll((p) => (p ? { ...p, myVote: i, options: p.options.map((o, j) => (j === i ? { ...o, votes: o.votes + 1 } : o)) } : p)))}
                    onClose={() => {
                      if (real) return closePoll();
                      setPoll((p) => (p ? { ...p, closed: true, endsIn: 0 } : p));
                      logMod('Anketi kapattı', shownPoll.question);
                    }}
                    onDismiss={() => setHiddenPoll(shownPoll.id)}
                  />
                )}
                {goal && <GoalCard goal={goal} />}

                {layout?.layoutSchema.content && (
                  <RoomScreen
                    roomId={id}
                    playback={stage?.playback ?? null}
                    always={modeById(layout.modeId).content === 'always'}
                    canControl={canStage}
                    denyReason={stageDeny}
                    width={win.width}
                    offline={offline}
                    onChanged={(text) => addMsg({ system: true, text: `${ME.name}: ${text}` })}
                    share={real ? shareScreen : undefined}
                    soundOff={quiet}
                  />
                )}
              </>
            }
            seats={stageSeats}
            balcony={
              <BalconyBar
                view={view}
                stale={offline}
                onOpen={() => {
                  setInviteSeat(null);
                  setPeopleOpen(true);
                }}
              />
            }
            chat={(onBasis) => (
              <DanceStage
                floor={floorNow}
                still={settings.reduceMotion}
                hold={floorHold}
                onSongs={canControlMusic ? () => setPanel('dance') : undefined}
                onGift={() => {
                  setGiftTo(null);
                  setGiftOpen(true);
                }}
              >
                <RoomFeed feed={feed} visible={visibleInAll} renderItem={renderChat} renderTyping={renderTyping} screenHeight={win.height} fill={typing} onLarge={setSeatsSmall} onBasis={onBasis} hidden={emojiOpen && !typing} onTouch={emojiOpen ? closeEmoji : undefined} sideRoom={shortcutsShown ? WHEEL_ROOM : 0} mentions={unseenMentions} onMentionsSeen={mentionsSeen} attended={chatAttended} />
              </DanceStage>
            )}
            overlay={
              emojiOpen && !inWindow && emojiPanel()
            }
          />
          {/* The first row over an open table: the stage behind keeps its places, out of sight. */}
          {tableEnd > 0 && <View style={{ position: 'absolute', left: 0, right: 0, top: headerH }}>{micsOver(true)}</View>}
          {duetAsk && amSeated && (
            <Pressable style={[styles.mentionNote, { bottom: controlsH + notesH + (mentionNote ? 52 : 8) }]} onPress={answerDuet} accessibilityRole="button" accessibilityLiveRegion="polite">
              <Text style={styles.mentionNoteAt}>🙌</Text>
              <Text style={styles.mentionNoteText} numberOfLines={1}>
                {userById(duetAsk.from).name} {duetAsk.name} istiyor · Karşılık ver
              </Text>
            </Pressable>
          )}
          {mentionNote && (
            <View key={mentionNote.n} style={[styles.mentionNote, { bottom: controlsH + notesH + 8 }]} pointerEvents="none" accessibilityLiveRegion="polite">
              <Text style={styles.mentionNoteAt}>@</Text>
              <Text style={styles.mentionNoteText} numberOfLines={1}>
                {mentionNote.name} senden bahsetti
              </Text>
            </View>
          )}
          <View onLayout={(e) => setNotesH(Math.round(e.nativeEvent.layout.height))}>
            {chatMuted || voiceMuted ? (
              <View style={{ paddingHorizontal: 12, paddingBottom: 6, gap: 6 }}>
                {chatMuted && <MuteBanner s={chatMuted} text="Yazılı susturma" />}
                {voiceMuted && voiceMuted.id !== chatMuted?.id && <MuteBanner s={voiceMuted} text="Sesli susturma" />}
              </View>
            ) : null}
            <ContactNote text={chatRefused} />
            <DraftMentions draft={draft} people={typing ? mentionPeople : null} onPick={(name) => editDraft((d) => insertMention(d, name))} />
          </View>
          {/* While typing only the field and a send button stay, so the field is wide; the `&&` slots keep the
              field in the same place in the tree, so it keeps its focus and the keyboard stays up. */}
          <View
            style={[styles.bottom, narrowBar && styles.bottomNarrow, typing && { paddingVertical: 4 }]}
            onLayout={(e) => {
              // The controls as they are with no keyboard up (the field and a send button while typing).
              if (!typing) setControlsH(Math.round(e.nativeEvent.layout.height));
            }}
          >
            {!typing && <RoundBtn label="Menü" icon="ellipsis-horizontal" onPress={() => setPanel('menu')} />}
            {/* The whole pill opens the keyboard, not only the words' narrow strip. */}
            <Pressable style={[styles.inputWrap, narrowBar && styles.inputWrapNarrow]} onPress={() => inputRef.current?.focus()} accessible={false}>
              <Pressable
                onPress={() => {
                  // The panel and the keyboard take turns in the chat's place, so the stage never has both under it.
                  if (!emojiOpen) Keyboard.dismiss();
                  setEmojiOpen((v) => !v);
                }}
                accessibilityLabel={amSeated ? 'Emoji gönder' : 'Emoji ekle'}
                hitSlop={8}
              >
                <GlyphIcon name={emojiOpen ? 'close-circle' : 'happy-outline'} size={narrowBar ? 19 : 21} color={colors.textDim} scale={1.15} />
              </Pressable>
              <DraftField
                ref={inputRef}
                draft={draft}
                onChangeText={editDraft}
                onSubmitEditing={() => send()}
                submitBehavior="submit"
                onFocus={() => {
                  setInputFocused(true);
                  setEmojiOpen(false);
                }}
                onBlur={() => setInputFocused(false)}
                editable={!chatBlocked}
                placeholder={chatBlocked ? 'Kısıtlı' : 'Yaz…'}
                accessibilityLabel={chatBlocked ? 'Sohbete yazman kısıtlı' : undefined}
                placeholderTextColor={colors.textDim}
                maxLength={300}
                style={[styles.input, narrowBar && { paddingRight: 4 }]}
                returnKeyType="send"
              />
            </Pressable>
            {typing && <DraftSend draft={draft} onPress={() => send()} />}
            {/* Narrow phones reach the questions from the menu (with the same count), so the field keeps its width. */}
            {!typing && roomType === 'qa' && win.width >= 400 && <RoundBtn label="Sorular" icon="help" onPress={() => setPanel('qa')} badge={questions.filter((q) => !q.picked).length} />}
            {!typing && <RoundBtn label="Mesajlar" icon="chatbubble-ellipses" onPress={() => setInboxOpen(true)} badge={inboxUnread} />}
            {/* The mic and "Oda sesi" side by side, small. A speaker keeps the mic while typing; the raise-hand button waits. */}
            {typing && !amSeated ? null : (
              <View style={[styles.micGroup, narrowBar && { gap: 4 }]}>
                {amSeated ? (
                  <MicBtn
                    state={!micOn ? 'off' : sending ? 'on' : 'held'}
                    caption={block ? HELD_CAPTION[block] : undefined}
                    hint={heldHint}
                    onPress={() => (voiceMuted && !micOn ? showSanction(voiceMuted) : !devicesBusy() && setMicOn((m) => !m))}
                  />
                ) : (
                  <MicBtn state={myQueuePos !== null ? 'queued' : 'hand'} queuePos={myQueuePos ?? undefined} onPress={raiseHand} />
                )}
                {!typing && <RoomSoundBtn muted={soundOff} onPress={() => setRoomSound(soundOff)} />}
              </View>
            )}
            {!typing && (
              <RoundBtn
                label="Hediye"
                icon="gift"
                gift
                onPress={() => {
                  setGiftTo(null);
                  setGiftOpen(true);
                }}
              />
            )}
          </View>
        </KeyboardAvoid>
      </SafeAreaView>
      {/* Over the room, not in its flow: the mics never move when the music comes on (components/room/music-float).
          Not over an open Ludo or Fiske table. */}
      {musicEnabled && !tableEnd && (
        <FloatingMusicBar
          music={shownMusic}
          canControl={canControlMusic}
          firstTop={insets.top + headerH + 4}
          floor={roomH ? insets.top + roomH - controlsH : win.height - insets.bottom - 64}
          onOpen={() => setPanel('music')}
          onToggle={music$.toggle}
          onClose={music$.close}
          onLower={real ? lowerMusic : undefined}
          lowered={Math.round(roomLevelOf(liveMusic) * 100) <= TALK_LEVEL}
        />
      )}

      <GiftSheet
        key={giftOpen ? `gift-open-${giftTo}` : 'gift-closed'}
        visible={giftOpen}
        onClose={() => setGiftOpen(false)}
        seated={allSeats.flatMap((s, i) => (s && s !== 'me' ? [{ id: s, seat: i + 1 }] : []))}
        listeners={audience.map((u) => u.id)}
        initialTo={giftTo}
        coins={coins}
        onSend={sendGift}
        onSendLucky={sendLuckyGift}
        onSendBond={sendBondGift}
        bonds={roomBonds}
      />
      <ActionSheet visible={!!sheet} title={sheet?.title} options={sheet?.options ?? []} onClose={closeSheet} />
      {reporting.sheet}
      <LineReportSheet report={lineReport} onClose={() => setLineReport(null)} />
      {roomMute.sheet}
      <InboxSheet visible={inboxOpen} onClose={() => setInboxOpen(false)} onPerson={(uid) => (setInboxOpen(false), afterSheet(() => openPerson(uid)))} />
      <ParticipantsSheet
        visible={peopleOpen}
        onClose={() => {
          setPeopleOpen(false);
          setInviteSeat(null);
          backToMenu();
        }}
        room={live}
        view={view}
        myRole={myRole}
        offline={offline}
        inviteSeat={inviteSeat}
        blocked={blocked}
        hiddenMe={invisible && !amSeated}
        actions={peopleActions}
        rankOf={rankLookFor}
        joinedAt={joinedOf}
      />
      <RoomInfoSheet
        key={panel === 'info' ? 'info-open' : 'info-closed'}
        visible={panel === 'info'}
        onClose={closePanel}
        actions={cardActions}
        roomId={id}
        title={title}
        cover={cover}
        theme={theme}
        roomType={roomType}
        level={level}
        xp={isOwn ? myRoom.xp : real ? (ownerStats?.xp ?? base!.xp ?? null) : null}
        // A server room's owner too (the server knows them: the room's owner id is mine).
        owner={isOwn || (real && hostId === 'me')}
        ownerStats={real && hostId === 'me' ? ownerStats : undefined}
        clan={clan}
        members={roomMembers}
        memberTotal={memberTotal}
        memberJoined={memberJoined}
        applications={memberApps}
        canManageMembers={isOwn || (real && !!serverMembers?.canManage)}
        autoRemoveDays={isOwn ? myRoom.autoRemoveDays : (liveRules?.autoRemoveDays ?? 0)}
        membership={membership}
        joinMode={joinMode}
        memberStaff={[hostId, ...superIds, ...adminIds]}
        memberRank={rankOf}
        inRoom={live.members}
        membersKey={serverMembers}
        onJoin={joinRoom}
        onLeave={leaveMembers}
        onApprove={(uid) => {
          if (real) return memberCall('Onaylanamadı', () => api.answerRoomMember(id, toServer(uid) ?? '', true), `🏠 ${userById(uid).name} oda üyesi oldu`);
          if (memberJoined >= liveMemberLimit(level)) return showAlert('Üye kapasitesi dolu', `Lv.${level} oda en fazla ${liveMemberLimit(level)} üye alabilir.`);
          setMemberApps((l) => l.filter((x) => x !== uid));
          updateMyRoom({ memberIds: [...myRoom.memberIds, uid] });
          addMsg({ system: true, text: `🏠 ${userById(uid).name} oda üyesi oldu` });
        }}
        onReject={(uid) => (real ? memberCall('Reddedilemedi', () => api.answerRoomMember(id, toServer(uid) ?? '', false)) : setMemberApps((l) => l.filter((x) => x !== uid)))}
        onRemoveMember={(uid) => {
          if (real) return memberCall('Çıkarılamadı', () => api.removeRoomMember(id, toServer(uid) ?? ''), undefined, () => logMod('Oda üyeliğinden çıkardı', userById(uid).name));
          updateMyRoom({ memberIds: myRoom.memberIds.filter((x) => x !== uid) });
          logMod('Oda üyeliğinden çıkardı', userById(uid).name);
        }}
        stats={{ peak, minutes }}
        gifts={gifts}
        ownRoom={isOwn}
        announcement={announcement ?? ''}
        // Server room: the owner and Süper Yönetici edit the name and bulletin (the server checks the rank).
        canEditText={real && myRank >= 2}
        // …and the Rütbe karşılama mesajı (the server checks their Rütbe too).
        welcomeRoom={real && myRank >= 2 ? id : null}
        look={look}
        onSave={(p) => {
          if (!real) return void updateMyRoom(p);
          const patch = { ...(p.title !== undefined && { title: p.title }), ...(p.announcement !== undefined && { announcement: p.announcement }) };
          if (!Object.keys(patch).length) return;
          return updateServerRoom(id, patch).then(
            () => (setRoomEdits((n) => n + 1), true),
            (e) => (showAlert(refusalTitle(e, 'Kaydedilemedi'), errorText(e)), false),
          );
        }}
        onSettings={fromCard(() => setPanel('settings'))}
        onShare={shareRoom}
        onInvite={() => setPanel('invite')}
        live={real}
      />
      <QuickControlsSheet visible={panel === 'quick'} onClose={() => setPanel(null)} controls={quickControls} />
      {/* A full page over the room: the sheets it opens keep their own heights, the room isn't in sight behind it. */}
      <RoomSheetSpace.Provider value={null}>
        <RoomSettingsScreen
          visible={panel === 'settings'}
          info={{ id, title, cover }}
          onClose={closePanel}
          room={
            liveSettings
              ? {
                  ...myRoom,
                  micCount: classicCapacity,
                  xp: base!.xp ?? 0,
                  roomType,
                  micPermission,
                  bossSeat: !!liveRules?.bossSeat,
                  bossMode,
                  ownerSeatOnly,
                  joinMode: liveRules?.joinMode ?? 'open',
                  manageMembers: liveRules?.manageMembers ?? 'admins',
                  manageFunctions: functionsBy,
                  autoRemoveDays: liveRules?.autoRemoveDays ?? 0,
                  limit: liveRules?.limit ?? liveMemberLimit(level),
                  profileVisible: liveRules?.profileVisible ?? true,
                  videoPrivacy: !!liveRules?.videoPrivacy,
                  blacklist: (staff.bans ?? []).filter((b) => b.until === null).map((b) => b.uid),
                }
              : myRoom
          }
          live={liveSettings}
          look={look}
          // The room's own settings for my room and the staff of a server room; everyone gets the sections.
          standard={isOwn || !!liveSettings}
          sections={settingsSections}
          update={(p) => {
            if (liveSettings) return saveRules(p);
            if (!isOwn) return;
            updateMyRoom(p);
            // The demo's seat starts empty when it is switched or its mode changes (as on the server).
            if (p.bossSeat !== undefined || p.bossMode !== undefined) setDemoBoss(null);
            const keys = Object.keys(p).filter((k) => k !== 'password');
            if (keys.length) logMod('Oda ayarını değiştirdi', keys.join(', '));
          }}
          level={level}
          lockRight={hasPerkLive(currentLevels(), 'room_password', { svipLevel, nobleTier })}
          maxMics={maxMics}
          modLog={modLog}
          serverLogRoom={real ? id : undefined}
          bans={real ? (staff.bans ?? []).map((b) => ({ userId: b.uid, until: banLeft(b.until) })) : bans}
          botOn={real ? botOn : settings.roomBot}
          setBot={(v) => (real ? saveLook({ rules: { bot: v } }, v ? 'Oda botunu açtı' : 'Oda botunu kapattı') : setSetting('roomBot', v))}
          layoutLabel={layout ? `${modeById(layout.modeId).name} · ${layout.name}` : `Klasik · ${classicCapacity} mikrofon`}
          classicActive={!layout}
          renderLayouts={layoutSheet}
          onClassicMics={setClassicMics}
          bossCfg={bossCfg}
        />
      </RoomSheetSpace.Provider>
      <BossSeatSheet
        visible={bossSheet && bossOn}
        onClose={() => setBossSheet(false)}
        mode={bossMode}
        holder={bossHolder}
        until={real ? (base!.bossInfo?.until ?? null) : (demoBoss?.until ?? null)}
        spent={real ? (base!.bossInfo?.spent ?? 0) : (demoBoss?.spent ?? 0)}
        cfg={bossCfg}
        holdSeconds={real ? base!.bossInfo?.holdSeconds : undefined}
        onGift={() => (setBossSheet(false), setGiftTo(null), afterSheet(() => setGiftOpen(true)))}
        picks={bossMode === 'invite' && myRole === 'owner' ? bossPicks : undefined}
        onSeat={(uid) => bossAction({ action: 'seat', user: real ? (toServer(uid) ?? uid) : uid })}
        onClear={bossMode === 'invite' && myRole === 'owner' && bossHolder ? () => bossAction({ action: 'clear' }) : undefined}
        onLeave={bossHolder === 'me' ? () => bossAction({ action: 'leave' }) : undefined}
        onSitBack={bossHolder === 'me' && !bossId && mySeat >= 0 ? () => (setBossSheet(false), sitOnPatron()) : undefined}
        onProfile={(uid) => (setBossSheet(false), router.push(`/kullanici/${uid}`))}
      />
      <LayoutPickerSheet
        visible={layoutsOpen}
        onClose={() => (setLayoutsOpen(false), backToMenu())}
        layoutId={stage?.layoutId ?? null}
        modeId={stage?.modeId ?? null}
        info={stageInfo}
        classicLabel={`Klasik düzen · ${classicCapacity} mikrofon`}
        onPick={pickLayout}
      />
      {real && myRole === 'owner' && (
        <SeatColorSheet visible={panel === 'seatColor'} onClose={closePanel} room={id} current={seatColor} onDone={(text) => addMsg({ system: true, text })} />
      )}
      {mayDj && <DjLiveSheet visible={panel === 'dj'} onClose={closePanel} room={id} onMic={mySeat >= 0} onDone={(text) => addMsg({ system: true, text })} />}
      {real && canControlMusic && (
        <DanceSheet visible={panel === 'dance'} onClose={closePanel} room={id} dance={dance} playing={nowMusic?.track.bpm ? nowMusic.track.title : null} video={!!metaVideo} onDone={(text) => addMsg({ system: true, text })} />
      )}
      {real ? (
        <LiveMusicSheet
          visible={panel === 'music' || panel === 'phone'}
          onClose={closePanel}
          room={id}
          mic={{ seated: mySeat >= 0, on: micOn, open: () => setMicOn(true) }}
          onPhone={panel === 'phone'}
          music={liveMusic}
          canPlay={canControlMusic}
          feeder={songFeeder}
          enabled={musicEnabled}
          setEnabled={setMusicEnabled}
          volume={musicVolume}
          setVolume={setMusicVolume}
          onDone={(text) => addMsg({ system: true, text })}
          onDance={danceOn ? () => setPanel('dance') : undefined}
        />
      ) : (
      <MusicSheet
        visible={panel === 'music'}
        onClose={closePanel}
        music={music}
        canControl={canControlMusic}
        onAdd={music$.add}
        onSuggest={music$.suggest}
        onToggle={music$.toggle}
        onNext={music$.next}
        onRemove={music$.remove}
        enabled={musicEnabled}
        setEnabled={setMusicEnabled}
        requests={musicRequests}
        onApprove={(i) => {
          const r = musicRequests[i];
          setMusicRequests((l) => l.filter((_, j) => j !== i));
          if (r) music$.add(r.track);
        }}
        onReject={(i) => setMusicRequests((l) => l.filter((_, j) => j !== i))}
      />
      )}
      {panel === 'rocket' && roomRocket.rocket && (
        <RocketSheet rocket={roomRocket.rocket} onClose={closePanel} onGift={() => (setPanel(null), setGiftTo(null), afterSheet(() => setGiftOpen(true)))} />
      )}
      <ContribBoard
        visible={panel === 'contrib'}
        onClose={closePanel}
        roomId={id}
        real={real}
        gifts={gifts}
        locked={isOwn && level < 3}
        onPerson={(uid) => (setPanel(null), afterSheet(() => openPerson(uid)))}
      />
      <RequestsModal
        visible={panel === 'requests'}
        onClose={closePanel}
        requests={queue}
        freeSeats={allSeats.filter((x, i) => (i > 0 || !crownKept) && x === null && !lockedSeats.includes(i)).length}
        // Server room: the server seats the person (their phone follows its seat) and takes them off the queue.
        onAccept={(uid) => {
          const user = real ? toServer(uid) : null;
          if (!real) {
            if (placeOnSeat(uid)) setRequests((r) => r.filter((x) => x !== uid));
            return;
          }
          if (!user) return;
          if (freeSeatIndex < 0) return showAlert('Boş mikrofon yok', 'Onaylamak için önce bir mikrofonu boşalt veya kilidini aç.');
          queueCall('Onaylanamadı', { action: 'approve', user, seat: freeSeatIndex }, () => {
            addMsg({ system: true, text: `✅ ${userById(uid).name} ${freeSeatIndex + 1}. mikrofona alındı` });
            logMod('Mikrofon isteğini onayladı', userById(uid).name);
          });
        }}
        onReject={(uid) => {
          const done = () => addMsg({ system: true, text: `${userById(uid).name} adlı kullanıcının konuşma isteği reddedildi` });
          const user = real ? toServer(uid) : null;
          if (!real) return (setRequests((r) => r.filter((x) => x !== uid)), done());
          if (user) queueCall('Reddedilemedi', { action: 'reject', user }, done);
        }}
      />
      <PollCreate
        visible={panel === 'poll'}
        onClose={closePanel}
        onCreate={(question, opts, seconds, live) => {
          if (real) return startPoll(question, opts, seconds, live);
          setPoll({ id: msgId(), question, options: opts.map((text) => ({ text, votes: 0 })), myVote: null, endsIn: seconds, live, closed: false });
          setPanel(null);
          addMsg({ system: true, text: `📊 Anket başladı: ${question}` });
        }}
      />
      <GoalCreate
        visible={panel === 'goal'}
        onClose={closePanel}
        onCreate={(g) => {
          setGoal({ ...g, id: msgId(), progress: 0 });
          setPanel(null);
          addMsg({ system: true, text: `🎯 Topluluk hedefi: ${g.title} (10 dk)` });
        }}
      />
      {real && panel === 'events' && <RoomEventsSheet visible onClose={closePanel} data={centreEvents} roomId={id} canApply={myRank >= 2} />}
      <EventsSheet
        visible={panel === 'events' && !real}
        onClose={closePanel}
        events={shownEvents}
        // Server room: activities are for the owner and Süper Yönetici.
        canManage={real ? myRank >= 2 : myRole !== 'member'}
        onCreate={(e) => {
          if (real) {
            if (offlineBlocked()) return;
            return staffAction('Etkinlik eklenemedi', () => api.addRoomEvent(id, e), () => {
              addMsg({ system: true, text: `📅 Yeni etkinlik: ${e.title} · ${e.when}` });
              loadEvents();
            });
          }
          setEvents((l) => [...l, { ...e, id: msgId(), by: isOwn ? 'me' : hostId, going: true, reminder: true, attendees: 0, cancelled: false }]);
          addMsg({ system: true, text: `📅 Yeni etkinlik: ${e.title} · ${e.when}` });
        }}
        onToggleGoing={(eid) => {
          if (real) {
            const e = shownEvents.find((x) => x.id === eid);
            if (e && !offlineBlocked()) staffAction('Kaydedilemedi', () => api.goRoomEvent(Number(eid), !e.going), loadEvents);
            return;
          }
          setEvents((l) => l.map((e) => (e.id === eid ? { ...e, going: !e.going } : e)));
        }}
        onToggleReminder={(eid) => {
          const e = shownEvents.find((x) => x.id === eid);
          setEvents((l) => l.map((x) => (x.id === eid ? { ...x, reminder: !x.reminder } : x)));
          // One reminder per event (no duplicates); respects the user's notification choices.
          if (e && !e.reminder) notify({ kind: 'social', icon: 'alarm', title: `Hatırlatma kuruldu: ${e.title}`, body: `${e.when} · ${title}`, href: `/oda/${id}` });
        }}
        onCancel={(eid) => {
          const e = shownEvents.find((x) => x.id === eid);
          if (real) {
            if (!e || offlineBlocked()) return;
            return staffAction('İptal edilemedi', () => api.cancelRoomEvent(Number(eid)), () => {
              addMsg({ system: true, text: `❌ Etkinlik iptal edildi: ${e.title}` });
              logMod('Etkinliği iptal etti', e.title);
              loadEvents();
            });
          }
          setEvents((l) => l.map((x) => (x.id === eid ? { ...x, cancelled: true } : x)));
          if (e) {
            addMsg({ system: true, text: `❌ Etkinlik iptal edildi: ${e.title} — katılımcılara bildirildi` });
            logMod('Etkinliği iptal etti', e.title);
          }
        }}
      />
      <QuestionsSheet
        visible={panel === 'qa'}
        onClose={closePanel}
        questions={questions}
        canManage={myRole !== 'member'}
        onAsk={(text) => {
          // A question is public: no contact details (the others check it again when it arrives).
          const refusal = messageRefusal(`room:${id}`, stripMentions(renameMentions(text, former), roomNamesKey.split('\n')), 'room.chat');
          if (refusal) return void showAlert('Soru gönderilemedi', refusal);
          const qid = `q${msgId().replace('.', '')}`;
          if (real && !sendSignal({ t: 'q', id: qid, text })) return void showAlert('Soru gönderilemedi', 'Oda bağlantısı yok, biraz sonra tekrar dene.');
          setQuestions((q) => [...q, { id: qid, userId: 'me', text, picked: false }]);
          return true;
        }}
        onPick={(qid) => {
          const q = questions.find((x) => x.id === qid);
          if (real) sendSignal({ t: 'qpick', id: qid });
          setQuestions((l) => l.map((x) => (x.id === qid ? { ...x, picked: true } : x)));
          if (q) addMsg({ system: true, text: `🎤 Seçilen soru (${userById(q.userId).name}): ${q.text}` });
        }}
      />
      <EffectsSheet
        visible={panel === 'effects'}
        onClose={closePanel}
        settings={settings}
        set={setSetting}
        soundOff={soundOff}
        setSoundOff={(off) => setRoomSound(!off)}
        isOwner={isOwn || (real && myRank === 3)}
        roomFx={{ giftEffects: roomGiftFx }}
        setRoomFx={real ? (p) => saveLook(p, p.giftEffects ? 'Odada hediye efektlerini açtı' : 'Odada hediye efektlerini kapattı') : updateMyRoom}
        entryFx={roomEntryFx}
        setEntryFx={(v) => (real ? saveLook({ rules: { entryEffects: v } }, `Odada giriş efektlerini ${v === 'all' ? 'açtı' : v === 'light' ? 'hafif yaptı' : 'kapattı'}`) : setDemoEntryFx(v))}
      />
      <ModerationSheet visible={panel === 'mod'} onClose={closePanel} log={modLog} serverLogRoom={real ? id : undefined} slowMode={real ? !!liveRules?.slowMode : slowMode} setSlowMode={(v) => (real ? saveLook({ rules: { slowMode: v } }, v ? 'Yavaş modu açtı' : 'Yavaş modu kapattı') : (setSlowMode(v), logMod(v ? 'Yavaş modu açtı' : 'Yavaş modu kapattı', 'Oda')))} words={real ? (liveRules?.words ?? []) : words} setWords={(w) => (real ? saveLook({ rules: { words: w } }, 'Kelime filtresini değiştirdi') : setWords(w))} bans={real ? (staff.bans ?? []).map((b) => ({ userId: b.uid, until: banLeft(b.until) })) : bans} sample={!liveMode()} />
      <ShareRoomSheet
        visible={panel === 'invite'}
        onClose={closePanel}
        friends={friends}
        recentCount={recentCount}
        showOnline={!real}
        sent={sharedTo}
        onSend={sendToFriend}
        onExternal={shareExternal}
        family={real ? shareTargets.family : null}
        agency={real ? shareTargets.agency : null}
        followers={
          !canManage
            ? null
            : real
              ? followerInvite.info && { count: followerInvite.info.count, lastAt: followerInviteAt(followerInvite.info.waitMs, followerInvite.info.readAt), onSend: inviteFollowersLive }
              : { count: followerCount(hostId), lastAt: followerInvites[id], onSend: inviteFollowers }
        }
      />
      {real && <TableScreen roomId={id} me={myServerId()} staff={canManage} visible={tableOpen} row={tableMics} emoji={tableEmoji} onEmoji={onTableEmoji} from={insets.top + headerH + firstRow.height} hush={quiet || callActive || metaVideo?.status === 'playing' || (musicEnabled && !!liveMusic && liveMusic.startedAt !== null)} typing={typing} reactions={settings.seatReactions ? reactions : undefined} onEnd={setTableEnd} onClose={closeTable} />}
      {real && (gamesOn || iconGame) && <RoomGames visible={gamesOpen && full} only={iconGame} onClose={closeGames} />}
      <RoomMenuSheet visible={panel === 'menu'} onClose={() => setPanel(null)} sections={menuSections.map((sec) => ({ ...sec, items: sec.items.map((it) => (MENU_TOGGLES.has(it.key) ? it : { ...it, onPress: () => (menuReturn.current.push('menu'), it.onPress()) })) }))} />
      <ActionSheet
        visible={panel === 'msgSettings'}
        title="Mesaj ayarları (sadece senin ekranın)"
        onClose={closePanel}
        options={[
          { label: `${msgFilter.joins ? '✅' : '⬜'} Giriş mesajlarını göster`, onPress: () => setMsgFilter((f) => ({ ...f, joins: !f.joins })) },
          { label: `${msgFilter.gifts ? '✅' : '⬜'} Hediye mesajlarını göster`, onPress: () => setMsgFilter((f) => ({ ...f, gifts: !f.gifts })) },
          { label: `${msgFilter.bot ? '✅' : '⬜'} Bot mesajlarını göster`, onPress: () => setMsgFilter((f) => ({ ...f, bot: !f.bot })) },
        ]}
      />
      <GiftResults visible={panel === 'results'} onClose={closePanel} results={giftResults.rows} reason={giftResults.reason} />
      {visible && (
        // "Animasyonları azalt" stills these as it does the gifts: the effect's picture stays on the sender's mic (with "Koltuk tepkileri" on).
        <AnimLayer
          roomId={id}
          originOf={originOf}
          lite={settings.lowData}
          off={settings.effectsOff || settings.reduceMotion}
          onFullscreen={playAnimFx}
        />
      )}
      <PkSetupSheet key={pkSetup ? 'pk-open' : 'pk-closed'} visible={pkSetup} roomId={id} starterId="me" micUsers={view.micIds} offline={offline} onClose={() => (setPkSetup(false), backToMenu())} />
      {showPkResult && pkEnded && (
        <PkResultScreen
          pk={pkEnded}
          viewerRoomId={id}
          still={settings.reduceMotion || settings.effectsOff}
          onContinue={closePkResult}
          onProfile={openProfileFromPk}
          onNew={
            canManage
              ? () => {
                  markPkSeen(pkEnded.id);
                  markPkSeen(`${pkEnded.id}:crowns`);
                  setPkSetup(true);
                }
              : undefined
          }
        />
      )}
      {showCrowns && pkEnded && <CrownScreen pk={pkEnded} still={settings.reduceMotion || settings.effectsOff} onClose={() => markPkSeen(`${pkEnded.id}:crowns`)} onProfile={openProfileFromPk} />}
      {full && myInvite && !offline && <MicInvitePrompt key={myInvite.id} invite={myInvite} top={promptTop} onAnswer={answerMyInvite} />}
      {full && real && canManage && incomingPk && !myInvite && !offline && <CrossPkInvitePrompt key={incomingPk.id} invite={incomingPk} busy={pkAnswering} top={promptTop} onAnswer={answerIncomingPk} />}
      {session && <SessionTestSheet visible={panel === 'session'} session={session} onClose={closePanel} onKickMe={kickMeTest} />}
      <SeatMenu anchor={seatMenu?.anchor ?? null} title={seatMenu?.title} items={seatMenu?.items ?? []} onClose={() => setSeatMenu(null)} />
      {beautyOffered && <BeautyStudio visible={beautyOpen && !!camAllowed && full && !callActive} onClose={() => setBeautyOpen(false)} track={camOf('me')} busy={camLive} front={camFront} onFlip={flipCam} />}
      {person && (
        <PersonCard
          uid={person.uid}
          note={person.note}
          onClose={() => setPerson(null)}
          onGift={(uid) => (setGiftTo(uid), setGiftOpen(true))}
          onMention={mention}
          onReport={peopleActions.report}
          onManage={person.manage ?? (canManageOffSeat(person.uid) ? () => manageOffSeat(person.uid) : undefined)}
        />
      )}
      {moving && (
        <Pressable style={[styles.moveBanner, { top: noticeTop }]} onPress={() => setMoving(null)} accessibilityLabel="Koltuk değiştirmeyi iptal et">
          <Text style={styles.moveText}>{userById(moving).name} için boş bir koltuğa dokun · iptal için buraya dokun</Text>
        </Pressable>
      )}
      <GiftAir bursts={bursts} flights={flights} />
      {/* The rooms' game, Oda roketi and Çiftler Sıralaması: one tap from the room. */}
      {/* Not over the room's games (owners, 14 Dec 2026: the rocket and Çiftler Sıralaması hide while they are open). */}
      {shortcutsShown && !gamesOpen && !tableEnd && <RoomShortcuts game={roomGame} onGame={(g) => (setIconGame(g), setGamesOpen(true))} rocket={rocketNow} onRocket={() => setPanel('rocket')} style={[styles.wheelBtn, { bottom: overBar }]} />}
      <StageFx stage={fxStage} muted={fxMuted} still={settings.reduceMotion} lite={settings.lowData} onDone={closeCue} boxOf={faceBoxOf} />
      <ComboWheel combo={combo} onPress={pressCombo} onExpire={endCombo} under={overGame} />
      {visible && <LuckyAir strips={luckyStrips} under={overGame} bottom={tableEnd ? overBar : undefined} />}
      {/* Platform-wide win announcements (every room shows every win): a short pill at the very top, under the room's
          own bar (owners, 21 Nov 2026), clear of the seats and the entry banners. The same place with Ludo or Fiske open
          (owners, 27 Dec 2026; it stood under their board since 22 Dec). A table with a window of its own (Okey, Pişti,
          Batak) covers the room and draws the line itself (components/tables/screen TopNews): one of the two, never both. */}
      {visible && !promptUp && !inWindow && <NewsBanner top={newsTop(insets.top)} still={settings.reduceMotion} />}
      {entries.now &&
        (entryMedia ? (
          // A video entry (Ejderha): the name banner over the full-screen clip, which ends the turn; the team's own
          // with a name plate (Yönetim › Mağaza) writes the name on the plate instead.
          <VideoFx key={entries.now.id} media={entryMedia} muted={fxMuted} onDone={entryDone}>
            {entries.now.show.plate ? <PlateName name={entries.now.show.name} plate={entries.now.show.plate} /> : <EntryEffect show={entries.now.show} />}
          </VideoFx>
        ) : promptUp ? null : (
          <EntryEffect key={entries.now.id} show={entries.now.show} still={settings.reduceMotion} top={noticeTop - 18} onDone={entryDone} />
        ))}
    </RoomRoot>
  );
}

/** The open room's root. A sheet opened over the room rises at most to its Balkon line (lib/sheet-space). */
function RoomRoot({ sheetSpace: space, children }: { sheetSpace: number | null; children: ReactNode }) {
  return (
    <RoomSheetSpace.Provider value={space}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>{children}</View>
    </RoomSheetSpace.Provider>
  );
}

const styles = tonedSheet({
  // Over the stage's headroom (components/room/fit-stage), so its buttons keep their whole touch area.
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 8, zIndex: 1 },
  headText: { flex: 1, justifyContent: 'center' },
  title: { color: '#fff', fontSize: 15, lineHeight: TITLE_LINE, fontWeight: '700', flexShrink: 1 },
  subLine: { flexDirection: 'row', alignItems: 'center', gap: 6, height: PILL_LINE, overflow: 'hidden' },
  // The badge may be wider than the photo (centred under it): a two-digit level stays on one line.
  levelWrap: { position: 'absolute', bottom: -4, left: -10, right: -10, alignItems: 'center' },
  levelBadge: { backgroundColor: colors.primary, borderRadius: 6, paddingHorizontal: 4, borderWidth: 1, borderColor: 'rgba(165,243,245,0.35)', boxShadow: '0 0 8px rgba(255,95,162,0.35)' },
  levelText: { color: '#fff', fontSize: 10, lineHeight: 13, fontWeight: '800' },
  reqBadge: { position: 'absolute', top: -4, right: -6, backgroundColor: colors.red, borderRadius: 8, minWidth: 16, height: 16, alignItems: 'center', justifyContent: 'center' },
  reqBadgeText: { color: '#fff', fontSize: 9, fontWeight: '800' },
  moveBanner: { position: 'absolute', left: 12, right: 12, backgroundColor: semantic.action, borderRadius: 12, padding: 10, zIndex: 35 },
  moveText: { color: semantic.actionInk, fontWeight: '800', textAlign: 'center', fontSize: 13 },
  wheelBtn: { position: 'absolute', right: 10, alignItems: 'center', gap: 2, zIndex: 30 },
  // @bahset: the note over the chat when someone writes my name; it goes by itself.
  mentionNote: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '86%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 6,
    paddingRight: 12,
    paddingVertical: 6,
    borderRadius: 18,
    backgroundColor: 'rgba(17,27,46,0.94)',
    borderWidth: 1,
    borderColor: colors.gold,
    boxShadow: `0 6px 18px ${colors.gold}40`,
    zIndex: 40,
  },
  mentionNoteAt: { width: 22, height: 22, borderRadius: 11, overflow: 'hidden', textAlign: 'center', lineHeight: 22, backgroundColor: colors.gold, color: '#1B1405', fontFamily: fonts.displayBold, fontSize: 13 },
  mentionNoteText: { color: '#fff', fontFamily: fonts.displayBold, fontSize: 13, flexShrink: 1 },
  callBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginTop: 6, backgroundColor: semantic.success, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  callBannerText: { color: semantic.successInk, fontWeight: '800', flex: 1, fontSize: 13 },
  callBannerGo: { color: semantic.successInk, fontWeight: '900' },
  // Over the mics under it: its points line covers a crown's tip that rises into it.
  topRow: { width: '100%', flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start', gap: 28, zIndex: 1 },
  topAvatar: { borderWidth: 2, borderRadius: 14 },
  // Its top padding and row gap are what lib/seat-fit gridAt counts: with the stage's headroom (or the gap under a
  // board) over it, the first row has a row's room above its faces (lib/stage-rows firstRowRoom).
  seatGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', paddingHorizontal: 8, paddingTop: STAGE_PAD_TOP, rowGap: ROW_GAP },
  // Full rows for every mic count (lib/seat-fit gridCols); a count no row length fills keeps its short last row in the
  // middle, so the stage stays symmetric.
  guestGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', rowGap: ROW_GAP },
  // Küçült: the mics as one short strip (ten to a row, from the left), the chat takes the rest.
  tableRow: { flexDirection: 'row', justifyContent: 'center' },
  micStrip: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start', paddingHorizontal: 8, paddingTop: 6, paddingBottom: 2, rowGap: 6 },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6 },
  bottomNarrow: { gap: 4, paddingHorizontal: 8 },
  micGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  queueChip: { color: '#fff', fontSize: 12, backgroundColor: 'rgba(255,95,162,0.35)', marginHorizontal: 12, marginTop: 6, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, overflow: 'hidden' },
  queueChipRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: 12, marginTop: 6, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  queueChipText: { color: '#fff', fontSize: 12, flexShrink: 1 },
  eventBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginTop: 6, backgroundColor: 'rgba(245,158,11,0.25)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  inputWrap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', borderTopColor: 'rgba(255,255,255,0.24)', borderRadius: 999, paddingLeft: 10, height: BAR_BTN },
  inputWrapNarrow: { paddingLeft: 6, gap: 2 },
  input: { flex: 1, minWidth: 0, color: '#fff', paddingRight: 14, paddingVertical: 10, fontSize: 15 },
});
