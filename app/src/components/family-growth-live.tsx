// Görev Merkezi in a live build with the new levels on (lib/live/family growth → server/api/family-score.mjs, Aile
// Faz 3): the family's level and experience, my personal level and contribution, today's points by source against
// each daily cap, the tasks (daily, weekly, the family's together, a special period's) with their rewards, and my last
// points. Everything is the server's count; a reward is taken once. Family points never become coins or diamonds.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SCENES } from '@/components/fx/scenes';
import { Backdrop } from '@/components/fx/surface';
import { Text, TextInput } from '@/components/text';
import { Card, Header } from '@/components/ui';
import { KABILE_ROUTES } from '@/data/kabile';
import { showAlert } from '@/lib/alert';
import { message } from '@/lib/live';
import * as fam from '@/lib/live/family';
import { makeStyles, useTheme, inMyTone } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');
type IconName = keyof typeof Ionicons.glyphMap;
const METRIC_ICON: Record<string, IconName> = {
  visit: 'home-outline',
  chat: 'chatbubbles-outline',
  members_chat: 'chatbubbles-outline',
  room_min: 'mic-outline',
  members: 'people-outline',
  members_visit: 'home-outline',
  peers: 'hand-left-outline',
  voice_sec: 'radio-outline',
  gift_coins: 'gift-outline',
};
const SOURCE_ICON: Record<string, IconName> = { visit: 'home-outline', chat: 'chatbubbles-outline', room: 'mic-outline', voice: 'radio-outline', event: 'calendar-outline', task: 'checkbox-outline', newbie: 'person-add-outline', peers: 'hand-left-outline', gift: 'gift-outline' };
const SCOPE_TITLE: Record<fam.GrowthTask['scope'], string> = { daily: 'Günlük görevler', weekly: 'Haftalık görevler', family: 'Ortak aile görevleri', special: 'Özel dönem' };
const SCOPE_HINT: Record<fam.GrowthTask['scope'], string> = {
  daily: 'Her gün 00:00’da yenilenir (Türkiye saati).',
  weekly: 'Her Pazartesi 00:00’da yenilenir.',
  family: 'Ailece birlikte; ödülü birlik puanı olarak aileye yazılır ve bir kez alınır.',
  special: 'Belirli tarihler arasında.',
};
const ACTIVITY_TINT: Record<fam.FamilyActivity, string> = { cok_aktif: '#16A34A', aktif: '#22C55E', sakin: '#F59E0B', hareketsiz: '#94A3B8' };
/** What a task's progress counts, as the row says it. */
const unitOf = (metric: string) => (metric === 'room_min' ? ' dk' : metric === 'voice_sec' ? ' sn' : metric === 'gift_coins' ? ' jeton' : metric.startsWith('members') ? ' üye' : '');
/** Where a task is done. */
const whereTo = (metric: string) => (metric.includes('chat') || metric === 'peers' ? KABILE_ROUTES.sohbet : metric === 'room_min' || metric === 'members' || metric === 'voice_sec' ? KABILE_ROUTES.profile : null);

function Bar({ value, tint }: { value: number; tint?: readonly [string, string] }) {
  const styles = useStyles();
  return (
    <View style={styles.bar}>
      <LinearGradient colors={tint ?? [inMyTone('#FF5FA2'), '#F6BD60']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.barFill, { width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }]} />
    </View>
  );
}

/** Görev Merkezi with the server's growth `g`; `reload` reads it again (after a reward, on focus). */
export function FamilyGrowth({ g, onChange }: { g: fam.Growth; onChange: (next: fam.Growth) => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const claim = async (t: fam.GrowthTask) => {
    if (busy) return;
    setBusy(t.id);
    try {
      const r = await fam.claimTask(t.id);
      if (r.growth) onChange(r.growth);
      showAlert('Ödül alındı', r.abp && !r.akp ? `Ailene ${fmt(r.abp)} birlik puanı yazıldı.` : `${fmt(r.akp)} katkı puanı kazandın${r.abp ? `, ailene ${fmt(r.abp)} birlik puanı yazıldı` : ''}.`);
    } catch (e) {
      showAlert('Ödül alınamadı', message(e));
    } finally {
      setBusy(null);
    }
  };
  const f = g.family;
  const me = g.me;
  const scopes = (['daily', 'weekly', 'family', 'special'] as const).filter((s) => g.tasks.some((t) => t.scope === s));
  const todayTotal = g.sources.reduce((a, s) => a + s.earned, 0);
  return (
    <SafeAreaView style={styles.safe}>
      <Backdrop scene={SCENES.family} />
      <Header title="Görev Merkezi" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {g.held && <HeldCard />}
        <LinearGradient colors={[inMyTone('#3B0D3A'), '#1F0A2A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <View style={styles.rowBetween}>
            <View style={styles.lvBadge}>
              <Text style={styles.lvText}>Lv.{f.level}</Text>
            </View>
            <View style={[styles.activity, { borderColor: ACTIVITY_TINT[f.activity] }]}>
              <View style={[styles.dot, { backgroundColor: ACTIVITY_TINT[f.activity] }]} />
              <Text style={styles.activityText}>{f.activityName}</Text>
            </View>
          </View>
          <Text style={styles.heroName}>{f.name}</Text>
          <Bar value={fam.stepProgress(f.xp, f.from, f.next)} />
          <View style={styles.rowBetween}>
            <Text style={styles.heroDim}>
              <Text style={styles.heroStrong}>{fmt(f.xp)}</Text>
              {f.next !== null ? ` / ${fmt(f.next)} aile deneyimi` : ' aile deneyimi · en yüksek seviye'}
            </Text>
            <Text style={styles.heroDim}>Kapasite {f.capacity}</Text>
          </View>
          {f.nextName && <Text style={styles.heroDim}>Sıradaki: {f.nextName}</Text>}
          <View style={styles.heroStats}>
            <View style={styles.heroStat}>
              <Ionicons name="diamond-outline" size={16} color="#F6BD60" />
              <Text style={styles.heroStatValue}>{fmt(f.abp)}</Text>
              <Text style={styles.heroDim}>birlik puanı</Text>
            </View>
            <View style={styles.heroStat}>
              <Ionicons name="flash-outline" size={16} color={inMyTone("#FF94C2")} />
              <Text style={styles.heroStatValue}>+{fmt(todayTotal)}</Text>
              <Text style={styles.heroDim}>bugün katkım</Text>
            </View>
          </View>
        </LinearGradient>

        <Card style={{ gap: 10 }}>
          <View style={styles.rowBetween}>
            <View style={styles.row}>
              <View style={styles.meBadge}>
                <Text style={styles.meBadgeText}>{me.level}</Text>
              </View>
              <View>
                <Text style={styles.dim}>Kişisel seviyem</Text>
                <Text style={styles.title}>{me.name}</Text>
              </View>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.dim}>Bu hafta</Text>
              <Text style={[styles.title, { color: colors.gold }]}>+{fmt(me.week)}</Text>
            </View>
          </View>
          <Bar value={fam.stepProgress(me.akp, me.from, me.next)} tint={['#7C5CFF', inMyTone('#FF5FA2')]} />
          <Text style={styles.dim}>
            {fmt(me.akp)} katkı{me.next !== null ? ` · ${me.nextName}: ${fmt(me.next)}` : ' · en yüksek seviye'}. Kişisel seviye yetki vermez; ailedeki emeğini gösterir.
          </Text>
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={styles.title}>Bugün nereden katkı kazanırım</Text>
          {g.sources
            .filter((s) => s.points > 0 && s.cap > 0)
            .map((s) => (
              <View key={s.id} style={styles.source}>
                <Ionicons name={SOURCE_ICON[s.id] ?? 'star-outline'} size={18} color={colors.primary} />
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.name} numberOfLines={1}>
                      {s.label}
                    </Text>
                    <Text style={[styles.dim, s.earned >= s.cap && { color: colors.green, fontWeight: '800' }]}>
                      {fmt(s.earned)}/{fmt(s.cap)}
                    </Text>
                  </View>
                  <Bar value={s.cap ? s.earned / s.cap : 0} tint={['#22C55E', '#16A34A']} />
                </View>
              </View>
            ))}
          <Text style={styles.dim}>Her kaynağın günlük sınırı var; aynı şey iki kez puan vermez. Tekrarlanan ya da çok kısa mesaj sayılmaz.</Text>
        </Card>

        {scopes.map((scope) => (
          <Card key={scope} style={{ gap: 6 }}>
            <Text style={styles.title}>{SCOPE_TITLE[scope]}</Text>
            <Text style={styles.dim}>{SCOPE_HINT[scope]}</Text>
            {g.tasks
              .filter((t) => t.scope === scope)
              .map((t) => {
                const to = whereTo(t.metric);
                return (
                  <View key={t.id} style={styles.task}>
                    <View style={styles.row}>
                      <View style={[styles.taskIcon, t.claimed && { opacity: 0.5 }]}>
                        <Ionicons name={METRIC_ICON[t.metric] ?? 'checkbox-outline'} size={22} color={colors.primary} />
                      </View>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text style={styles.taskTitle}>{t.name}</Text>
                        {!!t.description && <Text style={styles.dim}>{t.description}</Text>}
                        <View style={styles.row}>
                          {t.akp > 0 && <Text style={styles.reward}>+{t.akp} katkı</Text>}
                          {t.abp > 0 && <Text style={[styles.reward, { color: colors.gold }]}>+{t.abp} birlik</Text>}
                          <Text style={styles.dim}>
                            {fmt(t.progress)}/{fmt(t.goal)}
                            {unitOf(t.metric)}
                          </Text>
                        </View>
                      </View>
                      {t.claimed ? (
                        <View style={[styles.btn, { backgroundColor: colors.border }]}>
                          <Ionicons name="checkmark" size={16} color={colors.textDim} />
                        </View>
                      ) : t.claimable ? (
                        <Pressable onPress={() => void claim(t)} style={[styles.btn, { backgroundColor: colors.gold }]} accessibilityRole="button" accessibilityLabel={`${t.name}: ödülü al`}>
                          {busy === t.id ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Al</Text>}
                        </Pressable>
                      ) : t.waiting ? (
                        <View style={[styles.btn, { backgroundColor: colors.cardAlt }]} accessibilityLabel={`${t.name}: ödül inceleme bitince`}>
                          <Ionicons name="hourglass-outline" size={16} color={colors.gold} />
                        </View>
                      ) : t.blocked ? (
                        <View style={[styles.btn, { backgroundColor: colors.cardAlt }]}>
                          <Ionicons name="lock-closed" size={14} color={colors.textDim} />
                        </View>
                      ) : to ? (
                        <Pressable onPress={() => router.push(to)} style={styles.btn} accessibilityRole="button" accessibilityLabel={`${t.name}: git`}>
                          <Text style={styles.btnText}>Git</Text>
                        </Pressable>
                      ) : (
                        <View style={[styles.btn, { backgroundColor: colors.cardAlt }]}>
                          <Ionicons name="time-outline" size={16} color={colors.textDim} />
                        </View>
                      )}
                    </View>
                    <Bar value={t.progress / t.goal} />
                    {t.blocked && <Text style={styles.dim}>Bu görev için ailede en az {t.minMembers} üye olmalı.</Text>}
                  </View>
                );
              })}
          </Card>
        ))}

        {g.recent.length > 0 && (
          <Card style={{ gap: 6 }}>
            <Text style={styles.title}>Son katkılarım</Text>
            {g.recent.slice(0, 10).map((r, i) => (
              <View key={i} style={styles.rowBetween}>
                <Text style={[styles.dim, { flex: 1 }, r.reversed && { textDecorationLine: 'line-through' }]} numberOfLines={1}>
                  {r.label}
                </Text>
                <Text style={[styles.name, { color: r.reversed ? colors.textDim : colors.green }]}>{r.akp >= 0 ? `+${r.akp}` : r.akp}</Text>
              </View>
            ))}
          </Card>
        )}
        <Text style={[styles.dim, { textAlign: 'center' }]}>Aile puanları jetona, elmasa ya da paraya dönmez; satılmaz, devredilmez.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

/** My points in this family wait while staff look (Faz 6); I can write why it's all right. */
function HeldCard() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const send = () => {
    if (busy || text.trim().length < 10) return showAlert('Biraz daha yaz', 'İtirazın en az 10 harf olmalı.');
    setBusy(true);
    fam.appeal(text.trim()).then(
      () => setSent(true),
      (e) => showAlert('Gönderilemedi', message(e)),
    ).finally(() => setBusy(false));
  };
  return (
    <View style={[styles.held, { borderColor: colors.gold }]}>
      <View style={styles.row}>
        <Ionicons name="hourglass-outline" size={20} color={colors.gold} />
        <Text style={[styles.title, { flex: 1 }]}>Katkı puanların inceleniyor</Text>
      </View>
      <Text style={styles.dim}>Hesabında olağan dışı bir durum görüldü; yönetim bakarken bu ailedeki yeni puanların bekletiliyor. Hiçbir şey silinmedi.</Text>
      {sent ? (
        <Text style={[styles.dim, { color: colors.green }]}>İtirazın yönetime iletildi.</Text>
      ) : (
        <>
          <TextInput value={text} onChangeText={setText} placeholder="Durumu açıkla (ör. telefonu kardeşimle paylaşıyorum)" placeholderTextColor={colors.textDim} style={styles.input} multiline maxLength={500} />
          <Pressable onPress={send} style={[styles.btn, { alignSelf: 'flex-start' }]} accessibilityRole="button">
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>İtiraz gönder</Text>}
          </Pressable>
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors, surface }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  title: { color: colors.text, fontWeight: '800', fontSize: 15 },
  name: { color: colors.text, fontWeight: '600', fontSize: 13.5 },
  dim: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  bar: { width: '100%', height: 8, borderRadius: 4, backgroundColor: 'rgba(127,127,127,0.18)', overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4 },
  hero: { borderRadius: 22, padding: 16, gap: 8 },
  lvBadge: { backgroundColor: '#F6BD60', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3 },
  lvText: { color: '#3B0D3A', fontWeight: '900', fontSize: 13 },
  activity: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  activityText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  heroName: { color: '#fff', fontWeight: '900', fontSize: 22 },
  heroDim: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5 },
  heroStrong: { color: '#F6BD60', fontWeight: '800' },
  heroStats: { flexDirection: 'row', gap: 10, marginTop: 4 },
  heroStat: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8 },
  heroStatValue: { color: '#fff', fontWeight: '800', fontSize: 14 },
  meBadge: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#7C5CFF', alignItems: 'center', justifyContent: 'center' },
  meBadgeText: { color: '#fff', fontWeight: '900', fontSize: 16 },
  source: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 3 },
  task: { gap: 6, paddingVertical: 8, borderTopWidth: 1, borderTopColor: surface.hairline },
  taskIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.cardAlt, alignItems: 'center', justifyContent: 'center' },
  taskTitle: { color: colors.text, fontWeight: '700', fontSize: 14 },
  reward: { color: colors.primary, fontWeight: '800', fontSize: 12.5 },
  btn: { minWidth: 52, height: 34, borderRadius: 17, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  held: { borderWidth: 1, borderRadius: 18, padding: 14, gap: 8, backgroundColor: 'rgba(246,189,96,0.08)' },
  input: { backgroundColor: colors.cardAlt, borderRadius: 14, color: colors.text, fontSize: 15, paddingHorizontal: 12, paddingVertical: 10, minHeight: 70 },
}));
