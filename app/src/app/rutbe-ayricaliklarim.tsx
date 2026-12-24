// Rütbe Ayrıcalıklarım (the owners' Rütbe şartnamesi §28, §39): my Rütbe on top (tier, days left, renew / upgrade),
// then every Rütbe right by its group with its state as the server says it (§6: Aktif, Kapalı → Etkinleştir, Kilitli →
// Rütbeni Yükselt, Süresi bitti → Rütbeni Yenile, Kullanım Hakkın Doldu, Geçici Olarak Kullanılamıyor, Yakında), the
// on/off of the ones I may turn off, and the username style. My choices are kept on the server, so another phone has
// them too; turning a right off never touches the membership, and a locked right never reads as on. Without a server
// (the demo) it shows my local tier and keeps the choices on this phone. Opened from the Rütbe page and Profil.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Art } from '@/components/Art';
import { CustomEntryCard } from '@/components/rank/custom-entry-card';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { MovingImage } from '@/components/moving-image';
import { playEntryMusic } from '@/components/rank/entry-music';
import { RankName } from '@/components/rank/rank-name';
import { useTierName } from '@/components/rank/rank-badge';
import { Text } from '@/components/text';
import { activeFirst } from '@/lib/vip-screen';
import { ENTRY_MUSICS, NAME_STYLES, RANK_CATEGORIES } from '@/data/rank';
import { nobleInfo } from '@/data/status';
import { showAlert } from '@/lib/alert';
import { shown } from '@/lib/i18n';
import { liveMode, message } from '@/lib/live';
import { usePerkChoice } from '@/lib/live/privacy';
import { refreshRank, saveRankChoice, useMyRank, useMyRankFailed, useRankPrefs } from '@/lib/live/rank';
import { pickMovingSource, removeMyAnimatedAvatar, setMyAnimatedAvatar, useMyAnimatedAvatar } from '@/lib/live/rank-media';
import { lockText } from '@/lib/rank-media';
import { goBack } from '@/lib/nav';
import { STATUS_TEXT, daysLeftOf, demoNameStyles, demoRank, type MyRank, type RankPrivilege } from '@/lib/rank-core';
import { useApp } from '@/store';

const GOLD = '#F5D7A1';
const NIGHT = ['#0E2A33', '#123844'] as const;
const MEMBER_TEXT = { active: 'Aktif', suspended: 'Geçici olarak durduruldu', expired: 'Süresi bitti', none: 'Rütbe yok' } as const;
const toRankPage = () => router.push({ pathname: '/vip', params: { tab: 'noble' } });

export default function RankPrivilegesScreen() {
  const live = liveMode();
  const app = useApp();
  const server = useMyRank(live);
  const failed = useMyRankFailed(live);
  const serverPrefs = useRankPrefs(live);
  // The demo's own choices (no server): kept on this phone while the screen is open.
  const [demoPrefs, setDemoPrefs] = useState<Record<string, boolean>>({});
  const [demoStyle, setDemoStyle] = useState<string | null>(null);
  const [demoTune, setDemoTune] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const rank: MyRank | null = live ? server : demoRank(app.nobleTier, demoPrefs);
  const styleKey = live ? (serverPrefs?.nameStyle ?? null) : demoStyle;
  const styles = live ? (serverPrefs?.nameStyles ?? []) : demoNameStyles(app.nobleTier);
  const tierName = useTierName(rank?.tier ?? 0);

  const toggle = async (p: RankPrivilege, on: boolean) => {
    if (!live) return setDemoPrefs((x) => ({ ...x, [p.key]: on }));
    setBusy(p.key);
    try {
      await saveRankChoice({ prefs: { [p.key]: on } });
    } catch (e) {
      showAlert('Değiştirilemedi', message(e));
    } finally {
      setBusy(null);
    }
  };
  const pickStyle = async (key: string | null) => {
    if (!live) return setDemoStyle(key);
    setBusy('style');
    try {
      await saveRankChoice({ choices: { nameStyle: key } });
    } catch (e) {
      showAlert('Seçilemedi', message(e));
    } finally {
      setBusy(null);
    }
  };

  // Oda giriş müziği: the tune I pick (none until I do), heard first with ▶ on this phone only.
  const tuneKey = live ? (serverPrefs?.entryMusic ?? null) : demoTune;
  const musicRight = rank?.privileges.find((p) => p.key === 'RANK_ROOM_ENTRY_MUSIC');
  const tunesOpen = !!musicRight?.available && (live ? !!serverPrefs?.musicOpen : app.nobleTier >= 4);
  const pickTune = async (key: string | null) => {
    if (!live) return setDemoTune(key);
    setBusy('tune');
    try {
      await saveRankChoice({ choices: { entryMusic: key } });
    } catch (e) {
      showAlert('Seçilemedi', message(e));
    } finally {
      setBusy(null);
    }
  };

  // Sessiz ziyaret: a VIP or Rütbe right kept with my privacy (server/api/privacy.mjs): the same setting as Ayarlar ›
  // VIP ayrıcalıklarım, shown here too.
  const silent = usePerkChoice('silentVisit');
  const styleRight = rank?.privileges.find((p) => p.key === 'RANK_USERNAME_STYLE');
  const customRight = rank?.privileges.find((p) => p.key === 'RANK_CUSTOM_ENTRY_EFFECT');
  const art = rank?.tier ? nobleInfo(rank.tier)?.art : undefined;
  return (
    <LinearGradient colors={NIGHT} style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <View style={s.head}>
          <Pressable onPress={() => goBack()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Geri">
            <Ionicons name="chevron-back" size={26} color={GOLD} />
          </Pressable>
          <Text style={s.title} accessibilityRole="header">
            Rütbe Ayrıcalıklarım
          </Text>
          <View style={{ width: 26 }} />
        </View>
        {!rank && failed ? (
          // No connection: a compact box that says so and tries again, not "yükleniyor" for ever.
          <View style={s.center}>
            <View style={s.errorBox} accessibilityRole="alert">
              <Ionicons name="cloud-offline-outline" size={28} color={GOLD} />
              <Text style={s.errorTitle}>Bağlantı kurulamadı</Text>
              <Text style={[s.dim, { textAlign: 'center' }]}>Ayrıcalıkların şu an yüklenemedi. İnternetini kontrol edip tekrar dene.</Text>
              <Pressable onPress={() => void refreshRank()} style={s.retry} hitSlop={6} accessibilityRole="button">
                <Ionicons name="refresh" size={15} color={GOLD} />
                <Text style={s.retryText}>Tekrar dene</Text>
              </Pressable>
            </View>
          </View>
        ) : !rank ? (
          <View style={s.center}>
            <ActivityIndicator color={GOLD} />
            <Text style={s.dim}>Ayrıcalıkların yükleniyor…</Text>
          </View>
        ) : (
          <KeyboardAvoid style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
            <View style={s.top}>
              {art ? <Art name={art} size={64} /> : <Ionicons name="ribbon-outline" size={48} color={GOLD} />}
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.topName}>{rank.tier ? tierName : 'Rütben yok'}</Text>
                <Text style={s.dim}>
                  {shown(MEMBER_TEXT[rank.status])}
                  {rank.status === 'active' && rank.expiresAt ? ` · ${daysLeftOf(rank.expiresAt)} gün kaldı` : rank.status === 'active' && !live ? ` · ${app.nobleDays} gün kaldı` : ''}
                </Text>
              </View>
              <Pressable style={s.topBtn} onPress={toRankPage} accessibilityRole="button" accessibilityLabel={rank.tier ? 'Rütbeni yenile ya da yükselt' : 'Rütbe al'}>
                <Text style={s.topBtnText}>{rank.tier ? 'Yenile / Yükselt' : 'Rütbe al'}</Text>
              </Pressable>
            </View>
            {rank.status === 'suspended' && <Text style={s.note}>Rütbe ayrıcalıkların yönetim tarafından geçici olarak durduruldu; üyelik süren işlemeye devam ediyor. Destek ekibine yazabilirsin.</Text>}

            {styleRight && styleRight.status !== 'soon' && (
              <View style={s.card}>
                <Text style={s.cardTitle}>Kullanıcı adı stili</Text>
                <Text style={s.dim}>Adın odada, profilinde ve kartında böyle görünür. Rütben yükseldikçe yeni stiller açılır.</Text>
                <View style={s.styles}>
                  <Pressable onPress={() => pickStyle(null)} disabled={busy === 'style'} style={[s.style, styleKey === null && s.styleOn]} accessibilityRole="radio" accessibilityState={{ selected: styleKey === null }} accessibilityLabel="Stil yok">
                    <Text style={s.styleText}>{app.me.name}</Text>
                    <Text style={s.styleSub}>Sade</Text>
                  </Pressable>
                  {NAME_STYLES.map((st) => {
                    const it = styles.find((x) => x.key === st.key);
                    const open = !!it?.unlocked && styleRight.available;
                    const on = styleKey === st.key;
                    return (
                      <Pressable
                        key={st.key}
                        onPress={() => (open ? pickStyle(st.key) : showAlert(st.name, `${nobleInfo(st.minTier)?.name ?? 'Üst kademe'} ve üzeri rütbelerde açılır.`, [{ text: 'Tamam', style: 'cancel' }, { text: 'Rütbeni Yükselt', onPress: toRankPage }]))}
                        disabled={busy === 'style'}
                        style={[s.style, on && s.styleOn, !open && { opacity: 0.45 }]}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on, disabled: !open }}
                        accessibilityLabel={`${st.name}${open ? '' : `, ${nobleInfo(st.minTier)?.name ?? ''} ile açılır`}`}
                      >
                        <RankName style={s.styleText} styleKey={st.key} tier={Math.max(st.minTier, rank.tier)}>
                          {app.me.name}
                        </RankName>
                        <Text style={s.styleSub}>{open ? st.name : `🔒 ${nobleInfo(st.minTier)?.name ?? ''}`}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {musicRight && musicRight.status !== 'soon' && (
              <View style={s.card}>
                <Text style={s.cardTitle}>Giriş müziği</Text>
                <Text style={s.dim}>
                  {tunesOpen
                    ? 'Odaya girdiğinde kısa ve kısık sesle çalar; sesleri açık olanlar duyar, oda sahibi giriş efektlerini kısarsa çalmaz.'
                    : `${nobleInfo(musicRight.requiredRank ?? 4)?.name ?? 'Üst kademe'} ve üzeri rütbelerde açılır.`}
                </Text>
                <View style={s.styles}>
                  <Pressable onPress={() => pickTune(null)} disabled={busy === 'tune'} style={[s.style, tuneKey === null && s.styleOn]} accessibilityRole="radio" accessibilityState={{ selected: tuneKey === null }} accessibilityLabel="Giriş müziği yok">
                    <Text style={s.styleText}>Yok</Text>
                    <Text style={s.styleSub}>Sessiz giriş</Text>
                  </Pressable>
                  {ENTRY_MUSICS.map((m) => {
                    const on = tuneKey === m.key;
                    return (
                      <View key={m.key} style={[s.style, on && s.styleOn, !tunesOpen && { opacity: 0.45 }, { flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
                        <Pressable onPress={() => playEntryMusic(m.key, 0.7)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${m.name} müziğini dinle`}>
                          <Ionicons name="play-circle" size={26} color={GOLD} />
                        </Pressable>
                        <Pressable
                          onPress={() => (tunesOpen ? pickTune(m.key) : showAlert(m.name, `${nobleInfo(musicRight.requiredRank ?? 4)?.name ?? 'Üst kademe'} ve üzeri rütbelerde açılır.`, [{ text: 'Tamam', style: 'cancel' }, { text: 'Rütbeni Yükselt', onPress: toRankPage }]))}
                          disabled={busy === 'tune'}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: on, disabled: !tunesOpen }}
                          accessibilityLabel={m.name}
                        >
                          <Text style={s.styleText}>{m.name}</Text>
                          <Text style={s.styleSub}>{on ? 'Seçili' : tunesOpen ? 'Seç' : '🔒'}</Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              </View>
            )}

            {silent.shown && (
              <View style={s.card}>
                <Text style={s.cardTitle}>Ziyaret</Text>
                <View style={s.row}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[s.rowName, !silent.open && { color: 'rgba(230,230,230,0.6)' }]}>Sessiz ziyaret</Text>
                    <Text style={s.rowDesc}>Açıkken profillere girdiğinde ziyaretçilerde görünmezsin, bildirim gitmez. Ayarlar&apos;daki düğmeyle aynıdır.</Text>
                    <Text style={[s.rowState, silent.value && { color: '#7BE0B0' }]}>{silent.open ? (silent.value ? 'Aktif' : 'Kapalı') : `Kilitli · ${silent.lock}`}</Text>
                  </View>
                  {silent.open ? (
                    <Switch value={silent.value} onValueChange={silent.set} accessibilityLabel={`Sessiz ziyaret ${silent.value ? 'açık' : 'kapalı'}`} trackColor={{ true: '#B8955A', false: '#3A4A50' }} thumbColor={GOLD} />
                  ) : (
                    <Pressable onPress={toRankPage} style={s.rowBtn} accessibilityRole="button" accessibilityLabel="Sessiz ziyaret: Rütbeni Yükselt">
                      <Text style={s.rowBtnText}>Rütbeni Yükselt</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            )}
            {customRight && customRight.status !== 'soon' && <CustomEntryCard right={customRight} name={app.me.name} />}
            {live && <AnimatedAvatarCard />}

            {RANK_CATEGORIES.map((c) => {
              // Mine now first (on or off by my choice), then the ones my tier doesn't open yet, "Yakında" last (owners, 18 Dec 2026).
              const list = activeFirst(
                rank.privileges.filter((p) => p.category === c.key),
                (p) => (p.status === 'available' || p.status === 'off' ? 0 : p.status === 'soon' ? 2 : 1),
              );
              if (!list.length) return null;
              return (
                <View key={c.key} style={s.card}>
                  <Text style={s.cardTitle}>{c.name}</Text>
                  {list.map((p) => (
                    <Row key={p.key} p={p} busy={busy === p.key} onToggle={(on) => toggle(p, on)} />
                  ))}
                </View>
              );
            })}
            <Text style={[s.dim, { textAlign: 'center' }]}>Ayarların sunucuda saklanır; telefon değiştirsen de kalır. Bir ayrıcalığı kapatmak rütbeni etkilemez.</Text>
          </ScrollView>
          </KeyboardAvoid>
        )}
      </SafeAreaView>
    </LinearGradient>
  );
}

/**
 * Hareketli profil fotoğrafı (Vikont and above as the server says): pick a short video or GIF, the server makes a small
 * looping picture from it; others see it while the right applies, the still photo otherwise (and on older apps).
 */
function AnimatedAvatarCard() {
  const v = useMyAnimatedAvatar();
  const need = useTierName(v?.right.requiredRank ?? 0);
  const [busy, setBusy] = useState(false);
  if (!v || v.right.status === 'soon') return null;
  const open = v.right.active;
  const pick = async () => {
    if (busy) return;
    if (!open) return showAlert('Hareketli profil fotoğrafı', lockText(v.right, need || null), [{ text: 'Tamam', style: 'cancel' }, { text: 'Rütbeni Yükselt', onPress: toRankPage }]);
    const src = await pickMovingSource(v.limits).catch(() => null);
    if (!src) return;
    setBusy(true);
    try {
      await setMyAnimatedAvatar(src);
      showAlert('Hareketli fotoğrafın hazır', 'Profilinde ve odalarda görünür. Eski uygulamalar durağan fotoğrafını gösterir.');
    } catch (e) {
      showAlert('Hazırlanamadı', message(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = () =>
    showAlert('Hareketli fotoğraf kaldırılsın mı?', 'Durağan profil fotoğrafın kalır.', [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Kaldır',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await removeMyAnimatedAvatar();
          } catch (e) {
            showAlert('Kaldırılamadı', message(e));
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  return (
    <View style={s.card}>
      <Text style={s.cardTitle}>Hareketli profil fotoğrafı</Text>
      <Text style={s.dim}>
        {open
          ? `Kısa bir video ya da GIF seç; ilk ${v.limits.maxSeconds} saniyesi sessiz ve döngülü, kare olarak kullanılır.`
          : `🔒 ${lockText(v.right, need || null)}`}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={s.animFace}>
          {v.url ? <MovingImage source={{ uri: v.url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <Ionicons name="film-outline" size={34} color={GOLD} />}
        </View>
        <View style={{ flex: 1, gap: 8 }}>
          {v.url && <Text style={[s.rowState, v.shown && { color: '#7BE0B0' }]}>{v.shown ? 'Profilinde görünüyor' : 'Saklanıyor; hak açılınca yine görünür'}</Text>}
          <Pressable onPress={pick} disabled={busy} style={[s.topBtn, { alignSelf: 'flex-start' }, !open && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel={open ? 'Video ya da GIF seç' : 'Hareketli profil fotoğrafı kilitli'}>
            {busy ? <ActivityIndicator color="#3B2A12" /> : <Text style={s.topBtnText}>{open ? (v.url ? 'Değiştir' : 'Video ya da GIF seç') : 'Rütbeni Yükselt'}</Text>}
          </Pressable>
          {v.url && (
            <Pressable onPress={remove} disabled={busy} style={[s.rowBtn, { alignSelf: 'flex-start' }]} accessibilityRole="button" accessibilityLabel="Hareketli fotoğrafı kaldır">
              <Text style={s.rowBtnText}>Kaldır</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

function Row({ p, busy, onToggle }: { p: RankPrivilege; busy: boolean; onToggle: (on: boolean) => void }) {
  const need = useTierName(p.requiredRank ?? 0);
  const text = STATUS_TEXT[p.status];
  const showSwitch = p.toggle && (p.status === 'available' || p.status === 'off');
  const quota = p.quotaType === 'none' || p.status === 'soon' ? null : p.quotaType === 'catalog' ? (p.quota === null ? 'Tümü' : `${p.quota} adet`) : p.quotaType === 'days' ? `${p.quota ?? 0} gün` : `${p.remainingQuota ?? 0}/${p.quota ?? 0}`;
  return (
    <View style={s.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.rowName, !p.available && { color: 'rgba(230,230,230,0.6)' }]}>{p.displayName}</Text>
        <Text style={s.rowDesc}>{p.description}</Text>
        <Text style={[s.rowState, p.status === 'available' && { color: '#7BE0B0' }]}>
          {text.label}
          {p.status === 'rank_required' && need ? ` · ${need} ve üzeri` : ''}
          {quota ? ` · ${quota}` : ''}
        </Text>
      </View>
      {showSwitch ? (
        <Switch value={p.status === 'available'} onValueChange={onToggle} disabled={busy} accessibilityLabel={`${p.displayName} ${p.status === 'available' ? 'açık' : 'kapalı'}`} trackColor={{ true: '#B8955A', false: '#3A4A50' }} thumbColor={GOLD} />
      ) : text.action && (p.status === 'rank_required' || p.status === 'expired') ? (
        <Pressable onPress={toRankPage} style={s.rowBtn} accessibilityRole="button" accessibilityLabel={`${p.displayName}: ${text.action}`}>
          <Text style={s.rowBtnText}>{text.action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 10 },
  title: { color: GOLD, fontSize: 19, fontWeight: '900' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  errorBox: { alignItems: 'center', gap: 8, marginHorizontal: 32, paddingVertical: 20, paddingHorizontal: 20, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(245,215,161,0.3)', backgroundColor: 'rgba(255,255,255,0.05)' },
  errorTitle: { color: GOLD, fontSize: 16, fontWeight: '800' },
  retry: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, paddingHorizontal: 16, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: GOLD },
  retryText: { color: GOLD, fontSize: 13, fontWeight: '800' },
  dim: { color: 'rgba(245,215,161,0.75)', fontSize: 13, lineHeight: 18 },
  note: { color: '#FFD7A8', fontSize: 13, lineHeight: 18, backgroundColor: 'rgba(229,72,77,0.18)', borderRadius: 12, padding: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 18, padding: 14, borderWidth: 1, borderColor: 'rgba(245,215,161,0.35)' },
  topName: { color: '#FFF4DE', fontSize: 18, fontWeight: '900' },
  topBtn: { backgroundColor: GOLD, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
  topBtnText: { color: '#3B2A12', fontWeight: '900', fontSize: 13 },
  card: { backgroundColor: 'rgba(0,0,0,0.22)', borderRadius: 18, padding: 14, gap: 10 },
  cardTitle: { color: GOLD, fontSize: 16, fontWeight: '900' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(245,215,161,0.18)' },
  rowName: { color: '#FFF4DE', fontSize: 15, fontWeight: '800' },
  rowDesc: { color: 'rgba(234,242,242,0.7)', fontSize: 12.5, lineHeight: 17 },
  rowState: { color: GOLD, fontSize: 12.5, fontWeight: '700' },
  rowBtn: { borderWidth: 1, borderColor: GOLD, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  rowBtnText: { color: GOLD, fontWeight: '800', fontSize: 12 },
  styles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  animFace: { width: 88, height: 88, borderRadius: 44, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 2, borderColor: GOLD },
  style: { minWidth: '30%', flexGrow: 1, alignItems: 'center', gap: 4, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 2, borderColor: 'transparent' },
  styleOn: { borderColor: GOLD, backgroundColor: 'rgba(245,215,161,0.12)' },
  styleText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  styleSub: { color: 'rgba(245,215,161,0.8)', fontSize: 11.5, fontWeight: '700' },
});
