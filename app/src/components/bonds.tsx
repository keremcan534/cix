// Bağlar on a profile: the bonds (Çift, Kardeş, Kanka…; two people may have one of each family kind), requests to
// answer, asking for a new one with its bond gift (from "Bağ kur", which lists the kinds still open between us, or, while
// Aile ve Dost is empty, its shelf of kinds), sending the bond gift again to someone I
// have that bond with (an ordinary gift that adds bond points), ending one ("Bağı bitir"), hiding them, and the Lv2
// badge / Lv6 frame that a bond gives the profile header. Each row has the bond's mark between the two faces
// (components/bond-mark: it grows with the level). 50 bonds a page ("+N bağ daha").
// Live mode reads and changes everything on the server (lib/live/bonds); the offline demo keeps it on the phone.
// Drawn on the profile's light glass cards (the client's profile package, components/profile-design), the same in
// either scheme; the profile screen puts the tab's Koruma, İlişki Duvarı, Ajans, Aile and connections above it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { ActionSheet } from '@/components/ActionSheet';
import { Art } from '@/components/Art';
import { BondMark } from '@/components/bond-mark';
import { GiftArt } from '@/components/GiftArt';
import { Text } from '@/components/text';
import { Avatar } from '@/components/ui';
import { BOND_DECAY, BOND_KINDS, BOND_ORDER, BOND_REWARDS, bondDays, bondEndText, bondPointsOf, bondRulesText, bondTier, demoBondsOf, hasReward, levelFloor, openBondKinds, sortBonds, tierLook, topBond, type Bond, type BondKind } from '@/data/bonds';
import { isServerId, userById, type User } from '@/data/mock';
import { showAlert } from '@/lib/alert';
import { ApiError, rawMessage } from '@/lib/api';
import { liveMode, message, toServer } from '@/lib/live';
import { bondsSource } from '@/lib/demo-only';
import { bondLevelsNow, isSoonGift, liveCatalog, useLiveCatalog } from '@/lib/live/catalog-live';
import { bondKindNow, bondRefusal, liveBondGift, liveEndBond, liveRequestBond, liveRespondBond, liveSetBondsHidden, liveWithdrawBond, loadBondRequests, loadBonds } from '@/lib/live/bonds';
import { useApp } from '@/store';
import { PROFILE_GRADIENT } from '@/components/profile-design';
import { KalpHeart } from '@/components/kalp-heart';
import { EndSheet, ProposalSheet } from '@/components/relationship';
import { makeStyles, useTheme } from '@/theme';
import { useHeartSteps } from '@/lib/live/relationships';
import { heartOf, heartProgressText } from '@/lib/relationship-view';

/** How many of a bond gift go at once from a row (the server's gift counts). */
const BOND_GIFT_COUNTS = [1, 5, 10, 25, 50, 100];

// --- Offline demo: my requests and endings on this phone, until the app closes ---------------------------
type Demo = { sent: Bond[]; ended: Set<string>; hidden: boolean };
let demo: Demo = { sent: [], ended: new Set(), hidden: false };
const listeners = new Set<() => void>();
const setDemo = (d: Partial<Demo>) => {
  demo = { ...demo, ...d };
  listeners.forEach((l) => l());
};
const useDemo = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => demo,
  );

/** A request I sent on this phone (offline demo): nobody answers it, I can withdraw it. */
const demoRequest = (to: string, kind: BondKind): Bond => ({
  id: `d-sent-${to}-${kind}`,
  kind,
  status: 'pending',
  requester: true,
  partnerId: to,
  price: BOND_KINDS[kind].price,
  score: 0,
  level: 1,
  nextLevelAt: 10,
  since: null,
  expiresAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
});

type Requests = { incoming: Bond[]; outgoing: Bond[] };
export type BondsState = {
  live: boolean;
  bonds: Bond[];
  hidden: boolean;
  requests: Requests;
  loading: boolean;
  reload: () => void;
  /** Bonds not loaded yet (50 a page); `more` loads the next page. */
  left: number;
  more: () => void;
};
type Loaded = { key: string; hidden: boolean; bonds: Bond[]; requests: Requests; next: number | null; total: number };

/** Bonds on `userId`'s profile, and my requests. */
export function useBonds(userId: string): BondsState {
  // Live: the server's, for me once signed in and for real people; my own before sign-in is done: nothing yet.
  const source = bondsSource(liveMode(), userId, toServer('me'), isServerId(userId));
  const live = source === 'server';
  const d = useDemo();
  const [now] = useState(() => Date.now());
  const [server, setServer] = useState<Loaded | null>(null);
  const [tick, setTick] = useState(0);
  const [paging, setPaging] = useState(false);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const key = `${userId}:${tick}`;

  useEffect(() => {
    if (!live) return;
    let alive = true;
    Promise.all([loadBonds(userId), loadBondRequests().catch(() => ({ incoming: [], outgoing: [] }))])
      .then(([b, requests]) => alive && setServer({ key: `${userId}:${tick}`, ...b, requests }))
      .catch(() => alive && setServer((s) => (s ? { ...s, key: `${userId}:${tick}` } : { key: `${userId}:${tick}`, hidden: false, bonds: [], requests: { incoming: [], outgoing: [] }, next: null, total: 0 })));
    return () => {
      alive = false;
    };
  }, [live, userId, tick]);

  if (live) {
    // A reload keeps showing the last answer for the same person until the new one comes.
    const mine = server && server.key.startsWith(`${userId}:`) ? server : null;
    const more = () => {
      if (!mine || mine.next === null || paging) return;
      setPaging(true);
      loadBonds(userId, mine.next)
        .then((p) => setServer((s) => (s && s.key === mine.key ? { ...s, bonds: [...s.bonds, ...p.bonds.filter((b) => !s.bonds.some((x) => x.id === b.id))], next: p.next, total: p.total } : s)))
        .catch(() => {})
        .finally(() => setPaging(false));
    };
    const left = mine && mine.next !== null ? Math.max(0, mine.total - mine.bonds.length) : 0;
    return { live, bonds: mine?.bonds ?? [], hidden: mine?.hidden ?? false, requests: mine?.requests ?? { incoming: [], outgoing: [] }, loading: mine?.key !== key, reload, left, more };
  }

  // Live build, my own profile before sign-in has given my server id (offline, the server down): none of the demo's
  // sample bonds. Live, so any action goes to the server (which refuses until signed in), never the demo's coins.
  if (source === 'waiting') return { live: true, bonds: [], hidden: false, requests: { incoming: [], outgoing: [] }, loading: true, reload, left: 0, more: () => {} };

  // Demo: the person's sample bonds, minus the ones I ended on this phone.
  const bonds = demoBondsOf(userId, now).filter((b) => !d.ended.has(b.id));
  const hidden = userId === 'me' ? d.hidden : false;
  return { live, bonds, hidden, requests: { incoming: [], outgoing: d.sent }, loading: false, reload, left: 0, more: () => {} };
}

/** The highest active bond, when the owner shows bonds (header badge and frame). */
export const shownTopBond = (s: BondsState, isMe: boolean) => (isMe || !s.hidden ? topBond(s.bonds) : null);

// --- Header pieces --------------------------------------------------------------------------------------

/** Lv2+: a small chip next to the name. */
export function BondBadge({ bond, onPress }: { bond: Bond | null; onPress: () => void }) {
  const styles = useStyles();
  // İlişki: the Kalp Seviyesi only (none shown when its partners hide the level); never the bond's own level.
  if (bond?.relationship) {
    if (!bond.heartLevel) return null;
    return (
      <Pressable onPress={onPress} hitSlop={{ top: 8, bottom: 13, left: 6, right: 6 }} accessibilityLabel={`İlişki, Kalp Seviyesi ${bond.heartLevel}`}>
        <LinearGradient colors={['#FF6F91', '#C2185B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.badge}>
          <KalpHeart level={bond.heartLevel} size={16} small still />
          <Text style={styles.badgeText}>Kalp Lv.{bond.heartLevel}</Text>
        </LinearGradient>
      </Pressable>
    );
  }
  if (!bond || !hasReward(bond.level, 'rozet')) return null;
  const k = BOND_KINDS[bond.kind];
  return (
    <Pressable onPress={onPress} hitSlop={{ top: 8, bottom: 13, left: 6, right: 6 }} accessibilityLabel={`${k.label} bağı, seviye ${bond.level}`}>
      <LinearGradient colors={bond.kind === 'cift' ? ['#FF6F91', '#C2185B'] : ['#22B8CF', '#3B5BDB']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.badge}>
        <BondMark kind={bond.kind} level={bond.level} size={16} label={false} />
        <Text style={styles.badgeText}>
          {k.label} Lv.{bond.level}
        </Text>
      </LinearGradient>
    </Pressable>
  );
}

/** Lv6+: a ring around the profile photo. Without one, the photo as it is. */
export function BondFrame({ bond, size, children }: { bond: Bond | null; size: number; children: ReactNode }) {
  // İlişki: the frame its points had opened stays; from Kalp Lv3 (Özel ilişki kartı) it comes with the relationship.
  const framed = !!bond && (hasReward(bond.level, 'cerceve') || (!!bond.relationship && (bond.heartLevel ?? 0) >= 3));
  if (!bond || !framed) return <>{children}</>;
  const pad = 4;
  return (
    <LinearGradient
      colors={bond.kind === 'cift' ? ['#FFC1D3', '#FF4F7B', '#B0174E'] : ['#B5F0FF', '#3BA7FF', '#3B3FD8']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width: size + pad * 2, height: size + pad * 2, borderRadius: (size + pad * 2) / 2, alignItems: 'center', justifyContent: 'center', margin: -pad }}
    >
      {children}
    </LinearGradient>
  );
}

// --- The tab -------------------------------------------------------------------------------------------

type Seg = 'cift' | 'diger';

export function BondsTab({ user, isMe, state, isBlocked, onMeetInvite }: { user: User; isMe: boolean; state: BondsState; isBlocked: boolean; onMeetInvite: () => void }) {
  const { glass } = useTheme();
  // Bond prices may be changed in the panel: shown and sent as the catalog says now (bondKindNow).
  useLiveCatalog();
  const styles = useStyles();
  const { me, spendCoins, addCoins } = useApp();
  const [seg, setSeg] = useState<Seg>('cift');
  const [kindSheet, setKindSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  const { live, bonds, hidden, requests, reload, left, more } = state;
  // The bond gift again: which row's, and to whom (the count is picked in a sheet).
  const [giftFor, setGiftFor] = useState<{ bond: Bond; to: User } | null>(null);
  // İlişki (live): a Çift request goes through the proposal sheet; ending one through the end sheet.
  const [proposing, setProposing] = useState(false);
  const [endFor, setEndFor] = useState<Bond | null>(null);

  const shown = isMe || !hidden;
  const list = sortBonds(bonds).filter((b) => (seg === 'cift' ? b.kind === 'cift' : b.kind !== 'cift'));
  // Viewing someone else: what is already between us, and the kinds still open (one of each, data/bonds openBondKinds).
  const between = (l: Bond[]) => (isMe ? [] : l.filter((b) => b.partnerId === user.id));
  const myRequests = between(requests.outgoing);
  const theirRequests = between(requests.incoming);
  const openKinds = isMe ? [] : openBondKinds(bonds.filter((b) => b.partnerId === 'me'), [...myRequests, ...theirRequests]);

  const act = async (run: () => Promise<unknown>, done?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await run();
      if (done) showAlert(done);
    } catch (e) {
      // The server's code; an older server says it in words only.
      if (e instanceof ApiError && e.status === 409 && (e.data?.code === 'insufficient' || /Bakiye/.test(rawMessage(e)))) noCoins();
      else showAlert('Olmadı', message(e));
    } finally {
      setBusy(false);
      reload();
    }
  };

  const noCoins = () =>
    showAlert('Yetersiz jeton', 'Bağ isteği bir bağ hediyesiyle gider. Jeton yükleyip yeniden dene.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') },
    ]);

  // Yakında (owners, 22 Nov 2026): a kind whose bond gift waits on its shelf can't be asked for (the server refuses too).
  const soonKind = (kind: BondKind) => live && isSoonGift(`bag-${kind}`);
  const request = (kind: BondKind) => {
    const k = bondKindNow(kind);
    if (soonKind(kind)) return showAlert('Yakında', `${k.label} bağı yakında açılacak.`);
    if (isBlocked) return showAlert('Engelli kullanıcı', 'Engellediğin biriyle bağ kuramazsın.');
    if (live && kind === 'cift') return void setProposing(true);
    if (live) return act(() => liveRequestBond(user.id, kind, undefined, k.price), `${k.label} isteği gönderildi. ${user.name} kabul edince ${k.gift} ona geçer; ${liveCatalog()?.bonds?.answerDays ?? 3} gün içinde yanıt gelmezse jetonların geri gelir.`);
    // Demo: the same limits the server checks, coins from this phone.
    if (!openKinds.includes(kind)) return showAlert('Zaten var', `${user.name} ile zaten bir ${k.label} bağın ya da bekleyen isteğin var.`);
    const mine = [...demoBondsOf('me', now), ...state.requests.outgoing].filter((b) => !demo.ended.has(b.id) && b.kind === kind).length;
    if (mine >= k.max) return showAlert('Sınır doldu', k.max === 1 ? `Zaten bir ${k.label} bağın var.` : `En fazla ${k.max} ${k.label} bağın olabilir.`);
    if (!spendCoins(k.price, `Bağ isteği: ${k.label} (${k.gift}) → ${user.name}`)) return noCoins();
    setDemo({ sent: [...demo.sent, demoRequest(user.id, kind)] });
    showAlert('İstek gönderildi', `${user.name} kabul edince ${k.gift} ona geçer; 3 gün içinde yanıt gelmezse jetonların geri gelir.`);
  };

  const withdraw = (b: Bond) => {
    if (live) return act(() => liveWithdrawBond(b.id), 'İstek geri çekildi, jetonların iade edildi.');
    setDemo({ sent: demo.sent.filter((x) => x.id !== b.id) });
    addCoins(b.price, `Bağ isteği iadesi: ${BOND_KINDS[b.kind].label}`);
    showAlert('İstek geri çekildi', 'Jetonların iade edildi.');
  };

  const respond = (b: Bond, accept: boolean) => {
    const answer = () => answerNow(b, accept);
    // Accepting a relationship ends the two's family bonds: asked first when there are any.
    if (!accept || b.kind !== 'cift' || !bonds.some((x) => x.kind !== 'cift' && x.partnerId === (isMe ? b.partnerId : 'me'))) return void answer();
    showAlert('İlişkiyi kabul et', `Kabul edince ${userById(b.partnerId).name} ile aranızdaki aile ve dost bağları kapanır; seviyeleri geri gelmez.`, [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Kabul et', onPress: () => void answer() },
    ]);
  };
  const answerNow = (b: Bond, accept: boolean) =>
    act(
      () => liveRespondBond(b.id, accept),
      b.kind === 'cift' ? (accept ? 'İlişkiniz başladı 💗' : `Teklif reddedildi${b.price > 0 ? ', jetonlar gönderene döndü' : ''}.`) : accept ? `${BOND_KINDS[b.kind].label} bağınız kuruldu.` : 'İstek reddedildi, jetonlar gönderene döndü.',
    );

  const end = (b: Bond) => {
    // İlişki: what ending ends and what stays first (spec §26).
    if (live && b.kind === 'cift') return void setEndFor(b);
    const partner = b.partnerId === 'me' ? me : userById(b.partnerId);
    // Whose bond it is on someone else's profile: ours, so the other one is the profile's owner.
    const other = isMe ? partner : user;
    showAlert('Bağı bitir', bondEndText(other.name, b.kind, (live && liveCatalog()?.bonds) || undefined), [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Bitir',
        style: 'destructive',
        onPress: () => {
          if (live) return void act(() => liveEndBond(b.id), 'Bağ bitti.');
          setDemo({ ended: new Set([...demo.ended, b.id]) });
        },
      },
    ]);
  };

  /**
   * The bond gift again, `count` of it, to the other one of `b` (an ordinary gift that adds bond points: no request, no
   * waiting). If the bond is gone meanwhile the server refuses it and nothing is taken.
   */
  const sendAgain = (b: Bond, to: User, count: number) => {
    const k = bondKindNow(b.kind);
    const total = k.price * count;
    if (isBlocked) return showAlert('Engelli kullanıcı', 'Engellediğin birine hediye gönderemezsin.');
    if (live)
      return act(async () => {
        try {
          await liveBondGift(to.id, b.kind, count, k.price);
        } catch (e) {
          const why = bondRefusal(e);
          if (why?.code === 'bond_needed') throw new Error(`${to.name} ile ${k.label} bağın artık yok; yeniden kurmak için bağ isteği gönder.`);
          throw e;
        }
      }, `${k.gift} ×${count} ${to.name} kişisine gitti: +${bondPointsOf(total).toLocaleString('tr-TR')} bağ puanı.`);
    if (!spendCoins(total, `Hediye: ${k.gift} ×${count} → ${to.name}`)) return noCoins();
    showAlert('Gönderildi', `${k.gift} ×${count} ${to.name} kişisine gitti: +${bondPointsOf(total).toLocaleString('tr-TR')} bağ puanı.`);
  };

  const togglePrivacy = () => {
    if (live) return void act(() => liveSetBondsHidden(!hidden));
    setDemo({ hidden: !demo.hidden });
  };

  // A kind picked from the shelf: its price said once before the bond gift goes (the sheet's "Bağ kur" sends at once).
  const ask = (kind: BondKind) => {
    const k = bondKindNow(kind);
    if (soonKind(kind)) return showAlert('Yakında', `${k.label} bağı yakında açılacak.`);
    showAlert(`${k.label} bağı kur`, `${user.name} ile ${k.label} bağı için ${k.gift} gider: ${k.price.toLocaleString('tr-TR')} jeton. Kabul etmezse jetonların geri gelir.`, [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'İstek gönder', onPress: () => void request(kind) },
    ]);
  };

  const rules = () => showAlert('Bağlar nasıl işler?', [...bondRulesText((live && liveCatalog()?.bonds) || undefined), '', 'Ödüller: ' + BOND_REWARDS.map((r) => `Lv.${r.level} ${r.label}`).join(' · ')].join('\n'));

  return (
    <View style={{ gap: 12 }}>
      <View style={styles.card}>
        <View style={styles.row}>
          <Pressable style={styles.iconBtn} onPress={rules} hitSlop={5} accessibilityLabel="Bağlar nasıl işler?">
            <Ionicons name="help" size={18} color={glass.deep} />
          </Pressable>
          <View style={styles.segment}>
            {(['cift', 'diger'] as const).map((k) => (
              <Pressable key={k} style={[styles.segmentItem, seg === k && styles.segmentActive]} onPress={() => setSeg(k)} accessibilityRole="tab" accessibilityState={{ selected: seg === k }}>
                <Text style={[styles.segmentText, seg === k && { color: '#fff' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {k === 'cift' ? 'Çift' : 'Aile ve Dost'}
                </Text>
              </Pressable>
            ))}
          </View>
          {isMe ? (
            <Pressable style={styles.iconBtn} onPress={togglePrivacy} hitSlop={5} accessibilityLabel={hidden ? 'Bağlarımı göster' : 'Bağlarımı gizle'}>
              <Ionicons name={hidden ? 'eye-off' : 'eye'} size={18} color={glass.deep} />
            </Pressable>
          ) : (
            <View style={{ width: 34 }} />
          )}
        </View>
        {isMe && hidden && <Text style={[styles.meta, { marginTop: 8, textAlign: 'center', fontSize: 12 }]}>Bağların başkalarından gizli. Göz simgesiyle açabilirsin.</Text>}
        {seg === 'diger' && shown && list.length > 0 && (
          <Text style={[styles.meta, { marginTop: 8, textAlign: 'center', fontSize: 12 }]}>
            {BOND_ORDER.filter((kind) => kind !== 'cift')
              .map((kind) => BOND_KINDS[kind].label)
              .join(' · ')}
          </Text>
        )}

        <View style={{ gap: 12, marginTop: 14 }}>
          {!shown ? (
            <View style={styles.emptyBox}>
              <Ionicons name="lock-closed" size={22} color={glass.plum} />
              <Text style={styles.meta}>{user.name} bağlarını gizli tutuyor.</Text>
            </View>
          ) : list.length ? (
            <>
              {list.map((b) => {
                const mine = isMe || b.partnerId === 'me';
                const to = isMe ? (b.partnerId === 'me' ? me : userById(b.partnerId)) : user;
                return <BondRow key={b.id} owner={isMe ? me : user} bond={b} now={now} mine={mine} onEnd={() => end(b)} onGift={() => setGiftFor({ bond: b, to })} />;
              })}
              {seg === 'diger' && left > 0 && (
                <Pressable onPress={more} style={({ pressed }) => [styles.more, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel={`${left} bağ daha göster`}>
                  <Text style={styles.moreText}>+{left.toLocaleString('tr-TR')} bağ daha</Text>
                </Pressable>
              )}
            </>
          ) : (
            <View style={styles.emptyBox}>
              <Text style={styles.meta}>{seg === 'cift' ? 'Henüz Çift bağı yok.' : 'Henüz aile ya da dost bağı yok.'}</Text>
              {seg === 'diger' && <KindShelf onPick={busy ? undefined : ask} open={openKinds} />}
            </View>
          )}
        </View>
      </View>

      {/* Requests: all of mine on my profile; on someone else's, those between us. */}
      {(isMe ? requests.incoming : theirRequests).map((b) => (
        <RequestRow key={b.id} bond={b} now={now}>
          <SmallButton title="Reddet" onPress={() => respond(b, false)} disabled={busy} />
          <SmallButton title="Kabul et" primary onPress={() => respond(b, true)} disabled={busy} />
        </RequestRow>
      ))}
      {(isMe ? requests.outgoing : myRequests).map((b) => (
        <RequestRow key={b.id} bond={b} now={now} mine>
          <SmallButton title="Geri çek" onPress={() => withdraw(b)} disabled={busy} />
        </RequestRow>
      ))}

      {openKinds.length > 0 && (
        <Pressable onPress={() => setKindSheet(true)} disabled={busy} style={({ pressed }) => ({ opacity: pressed || busy ? 0.85 : 1 })} accessibilityRole="button">
          <LinearGradient colors={PROFILE_GRADIENT.cta} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.cta}>
            <Ionicons name="link" size={18} color="#fff" />
            <Text style={styles.ctaText}>Bağ kur</Text>
          </LinearGradient>
        </Pressable>
      )}
      {isMe && (
        <>
          <Text style={[styles.meta, { textAlign: 'center' }]}>Bağ kurmak için birinin profilini aç, Bağlar sekmesinden “Bağ kur”a dokun.</Text>
          <Pressable onPress={onMeetInvite} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })} accessibilityRole="button">
            <LinearGradient colors={PROFILE_GRADIENT.cta} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.cta}>
              <Art name="iliski-bulusma-odasi" size={24} />
              <Text style={styles.ctaText}>Buluşma Odasına Davet Et</Text>
            </LinearGradient>
          </Pressable>
        </>
      )}

      <ActionSheet
        visible={!!giftFor}
        title={giftFor ? `${bondKindNow(giftFor.bond.kind).gift} → ${giftFor.to.name}` : undefined}
        onClose={() => setGiftFor(null)}
        options={
          giftFor
            ? BOND_GIFT_COUNTS.map((n) => {
                const k = bondKindNow(giftFor.bond.kind);
                return {
                  label: `×${n} · ${(k.price * n).toLocaleString('tr-TR')} jeton · +${bondPointsOf(k.price * n).toLocaleString('tr-TR')} puan`,
                  icon: 'gift' as const,
                  onPress: () => void sendAgain(giftFor.bond, giftFor.to, n),
                };
              })
            : []
        }
      />
      {live && !isMe && (
        <ProposalSheet
          visible={proposing}
          to={{ id: user.id, name: user.name, avatarUrl: user.avatar ?? null }}
          me={{ id: 'me', name: me.name, avatarUrl: me.avatar ?? null }}
          closes={bonds.some((b) => b.partnerId === 'me' && b.kind !== 'cift')}
          onClose={() => setProposing(false)}
          onSent={() => {
            setProposing(false);
            reload();
          }}
        />
      )}
      {endFor && (
        <EndSheet
          id={Number(endFor.id)}
          visible
          onClose={() => setEndFor(null)}
          onEnded={() => {
            setEndFor(null);
            reload();
            showAlert('İlişki bitti');
          }}
        />
      )}
      <ActionSheet
        visible={kindSheet}
        title={`${user.name} ile bağ kur`}
        onClose={() => setKindSheet(false)}
        options={openKinds.map((kind) => {
          const k = bondKindNow(kind);
          // İlişki (live): Çift is a relationship proposal, its gift picked in the sheet (İlk Bağ is free).
          if (live && kind === 'cift') return { label: 'İlişki teklifi · hediyeni seç', icon: k.icon, onPress: () => void request(kind) };
          return { label: soonKind(kind) ? `${k.label} · Yakında` : `${k.label} · ${k.gift} · ${k.price.toLocaleString('tr-TR')} jeton`, icon: k.icon, onPress: () => void request(kind) };
        })}
      />
    </View>
  );
}

function BondRow(props: { owner: User; bond: Bond; now: number; mine: boolean; onEnd: () => void; onGift: () => void }) {
  // İlişki: the row is the relationship's (its Kalp Seviyesi), never the Çift bond's own level and points.
  return props.bond.relationship ? <RelationshipRow {...props} /> : <PlainBondRow {...props} />;
}

/** A relationship in Bağlar: the two, the Kalp Seviyesi's heart, its title and İDP, the way into İlişki Merkezi. */
function RelationshipRow({ owner, bond, now, mine, onEnd }: { owner: User; bond: Bond; now: number; mine: boolean; onEnd: () => void; onGift: () => void }) {
  const styles = useStyles();
  const { me } = useApp();
  const steps = useHeartSteps();
  const partner = bond.partnerId === 'me' ? me : userById(bond.partnerId);
  const open = (id: string) => router.push(`/kullanici/${id}`);
  const heart = bond.heartLevel ? (bond.heartXp !== null && bond.heartXp !== undefined ? heartOf(bond.heartXp, steps) : null) : null;
  const title = bond.heartLevel ? (heart?.title ?? steps[bond.heartLevel - 1]?.title ?? '') : '';
  return (
    <View style={styles.bondRow}>
      <View style={styles.rowTop}>
        <View style={[styles.lv, { backgroundColor: '#C2185B' }]}>
          <Text style={styles.lvText}>{bond.heartLevel ? `Kalp Lv.${bond.heartLevel}` : 'İlişki'}</Text>
        </View>
        {mine && (
          <Pressable style={styles.endBtn} onPress={onEnd} hitSlop={8} accessibilityRole="button" accessibilityLabel="İlişkiyi bitir">
            <Text style={styles.endText}>İlişkiyi bitir</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.pair}>
        <Pressable style={styles.person} onPress={() => open(owner.id)}>
          <Avatar uri={owner.avatar} size={56} name={owner.name} />
          <Text style={styles.name} numberOfLines={1}>
            {owner.name}
          </Text>
        </Pressable>
        <View style={styles.middle}>
          <LinearGradient colors={['#FF8FC0', '#FF4F8B', '#FF8FC0']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={styles.tie} />
          <KalpHeart level={bond.heartLevel ?? 1} size={56} />
          <Text style={[styles.kindLabel, { marginTop: 6 }]} numberOfLines={1}>
            {title || 'İlişki'}
          </Text>
          <Text style={[styles.meta, { fontSize: 11 }]}>{bondDays(bond.since, now)} gün</Text>
        </View>
        <Pressable style={styles.person} onPress={() => open(partner.id)}>
          <Avatar uri={partner.avatar} size={56} name={partner.name} />
          <Text style={styles.name} numberOfLines={1}>
            {partner.name}
          </Text>
        </Pressable>
      </View>
      {heart && (
        <>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${heart.progress}%`, backgroundColor: '#FF5FA2' }]} />
          </View>
          <Text style={[styles.meta, { fontSize: 11, textAlign: 'center', marginTop: 4 }]}>
            {heartProgressText(heart)}
            {heart.next ? ` · Lv.${heart.next.level} ${heart.next.title}` : ''}
          </Text>
        </>
      )}
      {mine && (
        <Pressable onPress={() => router.push('/iliski')} style={({ pressed }) => [styles.giftBtn, { backgroundColor: '#C2185B' }, pressed && { opacity: 0.8 }]} accessibilityRole="button">
          <Ionicons name="heart" size={15} color="#fff" />
          <Text style={styles.giftText} numberOfLines={1}>
            İlişki Merkezi
          </Text>
        </Pressable>
      )}
    </View>
  );
}

function PlainBondRow({ owner, bond, now, mine, onEnd, onGift }: { owner: User; bond: Bond; now: number; mine: boolean; onEnd: () => void; onGift: () => void }) {
  const styles = useStyles();
  const { me } = useApp();
  const partner = bond.partnerId === 'me' ? me : userById(bond.partnerId);
  const k = BOND_KINDS[bond.kind];
  const levels = bondLevelsNow();
  const from = levelFloor(bond.level, levels);
  const progress = bond.nextLevelAt ? Math.min(1, Math.max(0, (bond.score - from) / (bond.nextLevelAt - from))) : 1;
  const look = tierLook(bond.kind, bondTier(bond.level));
  const open = (id: string) => router.push(`/kullanici/${id}`);
  // Quiet days: the points drop each night with no gift, and the bond ends after Canlı ayarlar' days (data/bonds).
  const warnDays = liveCatalog()?.bonds?.idleWarnDays ?? BOND_DECAY.idleWarnDays;
  const quiet = mine && bond.quietDays != null && bond.quietDays >= 2 ? bond.quietDays : null;
  const ending = quiet !== null && bond.endsInDays != null && bond.endsInDays <= Math.max(warnDays, 1) ? bond.endsInDays : null;
  return (
    <View style={styles.bondRow}>
      <View style={styles.rowTop}>
        <View style={styles.lv}>
          <Text style={styles.lvText}>
            {k.label} Lv.{bond.level}
          </Text>
        </View>
        {mine && (
          <Pressable style={styles.endBtn} onPress={onEnd} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${k.label} bağını bitir`}>
            <Text style={styles.endText}>Bağı bitir</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.pair}>
        <Pressable style={styles.person} onPress={() => open(owner.id)}>
          <Avatar uri={owner.avatar} size={56} name={owner.name} />
          <Text style={styles.name} numberOfLines={1}>
            {owner.name}
          </Text>
        </Pressable>
        <View style={styles.middle}>
          {/* The tie between the two faces, in the mark's colours, behind the mark. */}
          <LinearGradient colors={[look.ring[0], look.ring[1], look.ring[0]]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={styles.tie} />
          <BondMark kind={bond.kind} level={bond.level} size={52} />
          <Text style={[styles.kindLabel, { marginTop: 14 }]}>{k.label}</Text>
          <Text style={[styles.meta, { fontSize: 11 }]}>{bondDays(bond.since, now)} gün</Text>
        </View>
        <Pressable style={styles.person} onPress={() => open(partner.id)}>
          <Avatar uri={partner.avatar} size={56} name={partner.name} />
          <Text style={styles.name} numberOfLines={1}>
            {partner.name}
          </Text>
        </Pressable>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} />
      </View>
      <Text style={[styles.meta, { fontSize: 11, textAlign: 'center', marginTop: 4 }]}>
        {bond.nextLevelAt ? `${bond.score.toLocaleString('tr-TR')} / ${bond.nextLevelAt.toLocaleString('tr-TR')} puan · Lv.${bond.level + 1} için ${(bond.nextLevelAt - bond.score).toLocaleString('tr-TR')} puan` : `${bond.score.toLocaleString('tr-TR')} puan · en yüksek seviye`}
      </Text>
      {quiet !== null && (
        <Text style={[styles.meta, { fontSize: 11, textAlign: 'center', marginTop: 2 }, ending !== null && styles.warn]}>
          {ending !== null ? `${quiet} gündür hediye puanı yok: bağ ${ending} gün içinde biter` : `${quiet} gündür hediye puanı yok: puan her gece düşüyor`}
        </Text>
      )}
      {mine && (
        <Pressable onPress={onGift} style={({ pressed }) => [styles.giftBtn, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel={`${k.gift} gönder, bağ puanı kazan`}>
          <Ionicons name="gift" size={15} color="#fff" />
          <Text style={styles.giftText} numberOfLines={1}>
            Bağ hediyesi gönder
          </Text>
        </Pressable>
      )}
    </View>
  );
}

function RequestRow({ bond, now, mine, children }: { bond: Bond; now: number; mine?: boolean; children: ReactNode }) {
  const styles = useStyles();
  const partner = userById(bond.partnerId);
  // The gift's name as the panel has it now.
  useLiveCatalog();
  const k = bondKindNow(bond.kind);
  const left = bond.expiresAt ? Math.max(0, Math.ceil((Date.parse(bond.expiresAt) - now) / 3_600_000)) : 0;
  // İlişki: a Çift request is a proposal with its own gift (İlk Bağ: free) and maybe a note.
  const rel = bond.kind === 'cift';
  const gift = rel && bond.proposalGift ? bond.proposalGift.name : k.gift;
  const cost = bond.price > 0 ? `${bond.price.toLocaleString('tr-TR')} jeton` : 'ücretsiz';
  return (
    <View style={styles.request}>
      <Pressable onPress={() => router.push(`/kullanici/${partner.id}`)}>
        <Avatar uri={partner.avatar} size={40} name={partner.name} />
      </Pressable>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.requestText} numberOfLines={2}>
          {rel ? (mine ? `${partner.name} · ilişki teklifin` : `${partner.name} sana ilişki teklif etti`) : mine ? `${partner.name} · ${k.label} isteğin` : `${partner.name} seninle ${k.label} bağı kurmak istiyor`}
        </Text>
        <Text style={[styles.meta, { fontSize: 12 }]} numberOfLines={2}>
          {gift} · {cost} · {left > 24 ? `${Math.ceil(left / 24)} gün` : `${left} saat`} içinde {mine ? 'yanıt bekleniyor' : 'yanıtla'}
        </Text>
        {rel && bond.note ? (
          <Text style={[styles.meta, { fontSize: 12, fontStyle: 'italic' }]} numberOfLines={3}>
            “{bond.note}”
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'flex-end', marginTop: 6 }}>{children}</View>
      </View>
    </View>
  );
}

/**
 * Aile ve Dost's kinds (Kardeş, Bacı, Ağabey, Abla, Yenge, Enişte, Kanka) with their bond gifts, so an empty list still
 * shows what can be formed; on someone else's profile a kind can be picked from here (`onPick`, the `open` ones).
 */
function KindShelf({ onPick, open }: { onPick?: (kind: BondKind) => void; open: readonly BondKind[] }) {
  useLiveCatalog();
  const styles = useStyles();
  return (
    <View style={styles.shelf}>
      {BOND_ORDER.filter((kind) => kind !== 'cift').map((kind) => {
        const k = bondKindNow(kind);
        const pick = onPick && open.includes(kind) ? onPick : undefined;
        return (
          <Pressable
            key={kind}
            disabled={!pick}
            onPress={() => pick?.(kind)}
            style={({ pressed }) => [styles.shelfItem, pressed && { opacity: 0.7 }]}
            accessibilityRole={pick ? 'button' : undefined}
            accessibilityLabel={`${k.label}: ${k.gift}, ${k.price.toLocaleString('tr-TR')} jeton`}
          >
            <GiftArt giftId={`bag-${kind}`} emoji="🤝" size={44} />
            <Text style={styles.kindLabel}>{k.label}</Text>
            <Text style={styles.shelfPrice}>{k.price.toLocaleString('tr-TR')} jeton</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function SmallButton({ title, onPress, primary, disabled }: { title: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={{ top: 7, bottom: 7 }} style={({ pressed }) => [styles.small, primary && styles.smallPrimary, (pressed || disabled) && { opacity: 0.7 }]} accessibilityRole="button">
      <Text style={[styles.smallText, primary && { color: '#fff' }]}>{title}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ glass }) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { backgroundColor: glass.white, borderRadius: 20, padding: 14, borderWidth: 1, borderColor: glass.line, boxShadow: glass.shadow },
  iconBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: glass.well, alignItems: 'center', justifyContent: 'center' },
  segment: { flex: 1, flexDirection: 'row', backgroundColor: glass.fill, borderRadius: 999, padding: 3, borderWidth: 1, borderColor: glass.line },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 999 },
  segmentActive: { backgroundColor: glass.solid },
  segmentText: { color: glass.plum, fontWeight: '800', fontSize: 14 },
  meta: { color: glass.plum, fontSize: 13 },
  warn: { color: '#B42318', fontWeight: '700' },
  emptyBox: { alignItems: 'center', gap: 6, paddingVertical: 18 },
  bondRow: { backgroundColor: glass.fill, borderRadius: 18, padding: 12, paddingTop: 10, borderWidth: 1, borderColor: glass.line },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, minHeight: 24 },
  lv: { backgroundColor: '#E0287D', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 },
  lvText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  endBtn: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: glass.line, backgroundColor: glass.white },
  endText: { color: glass.plum, fontSize: 12, fontWeight: '700' },
  pair: { flexDirection: 'row', alignItems: 'center' },
  middle: { alignItems: 'center', width: 96 },
  tie: { position: 'absolute', top: 24, left: -18, right: -18, height: 4, borderRadius: 2 },
  heartChip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, alignSelf: 'center', marginTop: 8, borderRadius: 999, paddingLeft: 6, paddingRight: 10, paddingVertical: 3, backgroundColor: 'rgba(224,40,125,0.08)', borderWidth: 1, borderColor: 'rgba(224,40,125,0.28)' },
  heartChipText: { color: glass.pink, fontWeight: '800', fontSize: 12 },
  giftBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, alignSelf: 'center', marginTop: 10, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: glass.solid },
  giftText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  more: { alignSelf: 'center', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: glass.well },
  moreText: { color: glass.deep, fontWeight: '800', fontSize: 13 },
  person: { alignItems: 'center', gap: 4, flex: 1 },
  name: { color: glass.ink, fontSize: 13, fontWeight: '600', maxWidth: 96 },
  kindLabel: { color: glass.ink, fontSize: 13, fontWeight: '800' },
  shelf: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 8 },
  shelfItem: { width: 76, alignItems: 'center', gap: 2, paddingVertical: 8, borderRadius: 14, backgroundColor: glass.fill, borderWidth: 1, borderColor: glass.line },
  shelfPrice: { color: glass.plum, fontSize: 11 },
  track: { height: 6, borderRadius: 3, backgroundColor: glass.well, marginTop: 12, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: glass.pink },
  request: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: glass.white, borderRadius: 18, padding: 12, borderWidth: 1, borderColor: glass.line, boxShadow: glass.shadow },
  requestText: { color: glass.ink, fontWeight: '700' },
  small: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: glass.well },
  smallPrimary: { backgroundColor: glass.solid },
  smallText: { color: glass.ink, fontWeight: '700', fontSize: 13 },
  cta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 999, minHeight: 48, paddingVertical: 13 },
  ctaText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
}));
