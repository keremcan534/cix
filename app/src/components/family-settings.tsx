// Aile ayarları and Aile geçmişi (docs/AILE_SISTEMI_PLAN.md Faz 1, 2): the profile, the look (emblem, color, cover,
// theme), who may join and on what conditions, the announcement, the leader's disband (with its way back), and the
// family's history; for everyone, their own notifications and whether their profile shows the family (Faz 2). Each
// part shows only to the ranks Canlı ayarlar › Aile yetkileri allow; the server checks again.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Chip } from '@/components/family-found';
import { usePhotoPicker } from '@/components/photo-picker';
import { FamilyEmblem } from '@/components/family-ui';
import { Backdrop } from '@/components/fx/surface';
import { SCENES } from '@/components/fx/scenes';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { interestWords } from '@/components/person-showcase';
import { LoadError } from '@/components/load-error';
import { Text, TextInput } from '@/components/text';
import { Card, GradientButton, Header } from '@/components/ui';
import { FAMILY_CATEGORIES, FAMILY_COLORS, FAMILY_EMBLEMS, RANK_FAMILY_EMBLEMS } from '@/data/family-look';
import { KABILE_ROUTES, KABILE_THEMES } from '@/data/kabile';
import { INTERESTS } from '@/data/mock';
import { showAlert } from '@/lib/alert';
import { shown } from '@/lib/i18n';
import { message } from '@/lib/live';
import { liveCatalog } from '@/lib/live/catalog-live';
import * as fam from '@/lib/live/family';
import { putPhoto } from '@/lib/live/profile';
import { LANGUAGE_OPTIONS, languageName } from '@/lib/profile-more';
import { pickRoomPicture } from '@/lib/room-picture';
import { makeStyles, useTheme, inMyTone } from '@/theme';

const ACCESS: fam.FamilyAccess[] = ['open', 'approve', 'invite', 'closed'];
const DAYS = [0, 7, 30, 90];
const LEVELS = [0, 3, 5, 10, 20];
const COVER = { width: 1280, height: 720 };
const RANK_EMBLEM_IDS = RANK_FAMILY_EMBLEMS.map((e) => e.id);
const toRankPage = () => router.push({ pathname: '/vip', params: { tab: 'noble' } });
/** The words under Rütbe armaları for my right's status (the server's). */
function rankEmblemHint(r: fam.RankEmblems): string {
  if (r.available) return 'Rütben bu armaları ailen için açıyor. Rütben bitse de seçtiğin arma ailede kalır; değiştirene kadar.';
  if (r.status === 'expired') return 'Rütbenin süresi bitti; yeni bir rütbe arması seçmek için rütbeni yenile. Ailenin taşıdığı arma kalır.';
  if (r.status === 'suspended' || r.status === 'disabled') return 'Rütbe armaları şu an kullanılamıyor. Ailenin taşıdığı arma kalır.';
  return r.requiredRankName ? `${r.requiredRankName} ve üzeri rütbelerde açılır.` : 'Rütbe armaları şu an hiçbir rütbede açık değil.';
}
const timeText = (iso: string) =>
  new Date(iso).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });

export function LiveFamilySettings() {
  const styles = useStyles();
  const [d, setD] = useState<fam.FamilyDetail | null>(null);
  const [categories, setCategories] = useState<string[]>(FAMILY_CATEGORIES);
  const load = useCallback(() => fam.family().then(setD, (e) => showAlert('Yüklenemedi', message(e))), []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  useEffect(() => {
    fam.foundCheck().then(
      (c) => c.categories.length && setCategories(c.categories),
      () => undefined,
    );
  }, []);
  const f = d?.family;
  if (!d || !f) {
    return (
      <SafeAreaView style={styles.safe}>
        <Header title="Aile ayarları" />
        <Text style={[styles.dim, { padding: 24 }]}>{d ? 'Bir ailede değilsin.' : 'Yükleniyor…'}</Text>
      </SafeAreaView>
    );
  }
  // The form starts from the family as read; a new family (or none) starts it again.
  return <SettingsBody key={f.id} d={d} setD={setD} load={load} categories={categories} />;
}

function SettingsBody({ d, setD, load, categories }: { d: fam.FamilyDetail; setD: React.Dispatch<React.SetStateAction<fam.FamilyDetail | null>>; load: () => Promise<unknown>; categories: string[] }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const f = d.family!;
  const [form, setForm] = useState<fam.FamilySettings>(() => ({
    name: f.name,
    tag: f.tag,
    slogan: f.slogan,
    description: f.description,
    category: f.category,
    language: f.language,
    interests: f.interests,
  }));
  const [note, setNote] = useState(f.announcement);
  // Rütbe armaları (Gelişmiş Aile arması): what my Rütbe opens, as the server answers (null: none to show).
  const [rankArms, setRankArms] = useState<fam.RankEmblems | null>(null);
  useEffect(() => {
    if (!d.may.profile) return;
    fam.rankEmblems(RANK_EMBLEM_IDS).then(setRankArms, () => setRankArms(null));
  }, [d.may.profile]);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (s: fam.FamilySettings, done?: string) => {
    setBusy(true);
    try {
      const r = await fam.settings(s);
      setD((x) => (x ? { ...x, family: r.family } : x));
      if (done) showAlert(done);
    } catch (e) {
      showAlert('Kaydedilemedi', message(e));
    } finally {
      setBusy(false);
    }
  };
  const photo = usePhotoPicker();
  const cover = async (remove = false) => {
    try {
      let url: string | null = null;
      if (!remove) {
        const img = await pickRoomPicture(COVER, photo.pick);
        if (!img) return;
        url = await putPhoto('familycover', img);
      }
      const r = await fam.setCover(url);
      setD((x) => (x ? { ...x, family: r.family } : x));
    } catch (e) {
      showAlert('Kapak değiştirilemedi', message(e));
    }
  };
  const disband = async () => {
    try {
      await fam.disband(typed);
      setTyped('');
      await load();
    } catch (e) {
      showAlert('Dağıtılamadı', message(e));
    }
  };
  const cancelDisband = async () => {
    try {
      await fam.cancelDisband();
      await load();
    } catch (e) {
      showAlert('Olmadı', message(e));
    }
  };

  const may = d.may;
  const themeLevel = (t: (typeof KABILE_THEMES)[number]) => liveCatalog()?.familyThemes?.[t.id] ?? t.minLevel;
  const set = (patch: fam.FamilySettings) => setForm((x) => ({ ...x, ...patch }));
  const toggleInterest = (i: string) =>
    set({
      interests: (form.interests ?? []).includes(i) ? (form.interests ?? []).filter((x) => x !== i) : [...(form.interests ?? []), i].slice(0, 5),
    });

  return (
    <SafeAreaView style={styles.safe}>
      <Backdrop scene={SCENES.family} />
      <Header title="Aile ayarları" />
      {photo.sheet}
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
          {f.status !== 'active' && (
            <Card style={styles.warn}>
              <Ionicons name="alert-circle" size={20} color={colors.gold} />
              <Text style={[styles.dim, { flex: 1, color: colors.text }]}>
                {f.status === 'suspended' ? 'Aile yönetim tarafından askıya alındı: şu an değişiklik yapılamaz.' : 'Aile yönetim tarafından kısıtlandı: listelerde görünmez ve yeni üye alamaz.'}
              </Text>
            </Card>
          )}

          {may.profile && (
            <Card style={{ gap: 10 }}>
              <Text style={styles.h3}>Profil</Text>
              <Labeled label="Aile adı">
                <TextInput value={form.name ?? ''} onChangeText={(name) => set({ name })} maxLength={24} style={styles.input} placeholderTextColor={colors.textDim} />
              </Labeled>
              <Labeled label={`Kısa etiket · en fazla 8 harf (${(form.tag ?? '').length}/8)`}>
                <TextInput
                  value={form.tag ?? ''}
                  onChangeText={(tag) => set({ tag: tag.toLocaleUpperCase('tr-TR') })}
                  maxLength={8}
                  autoCapitalize="characters"
                  style={styles.input}
                  placeholder="GECE"
                  placeholderTextColor={colors.textDim}
                />
              </Labeled>
              <Labeled label="Slogan">
                <TextInput
                  value={form.slogan ?? ''}
                  onChangeText={(slogan) => set({ slogan })}
                  maxLength={60}
                  style={styles.input}
                  placeholder="Birlikte daha güçlüyüz"
                  placeholderTextColor={colors.textDim}
                />
              </Labeled>
              <Labeled label="Açıklama">
                <TextInput
                  value={form.description ?? ''}
                  onChangeText={(description) => set({ description })}
                  maxLength={300}
                  multiline
                  style={[styles.input, { minHeight: 80 }]}
                  placeholder="Aileniz kimleri arıyor, neler yapıyorsunuz?"
                  placeholderTextColor={colors.textDim}
                />
              </Labeled>
              <Text style={styles.label}>Kategori</Text>
              <View style={styles.chips}>
                {categories.map((c) => (
                  <Chip key={c} label={shown(c)} on={form.category === c} onPress={() => set({ category: form.category === c ? '' : c })} />
                ))}
              </View>
              <Text style={styles.label}>Dil</Text>
              <View style={styles.chips}>
                {LANGUAGE_OPTIONS.map((l) => (
                  <Chip key={l} label={languageName(l)} on={form.language === l} onPress={() => set({ language: l })} />
                ))}
              </View>
              <Text style={styles.label}>İlgi alanları (en çok 5)</Text>
              <View style={styles.chips}>
                {INTERESTS.map((i) => (
                  <Chip key={i} label={interestWords(i)} on={(form.interests ?? []).includes(i)} onPress={() => toggleInterest(i)} />
                ))}
              </View>
              <GradientButton title={busy ? 'Kaydediliyor…' : 'Profili kaydet'} onPress={busy ? undefined : () => void save(form, 'Profil kaydedildi')} />
            </Card>
          )}

          {may.profile && (
            <Card style={{ gap: 10 }}>
              <Text style={styles.h3}>Görünüm</Text>
              <View style={styles.coverBox}>
                {f.coverUrl ? <Image source={{ uri: f.coverUrl }} style={styles.cover} /> : <LinearGradient colors={[inMyTone('#2F1D27'), inMyTone('#160E12')]} style={styles.cover} />}
                <View style={styles.coverRow}>
                  <Pressable onPress={() => void cover()} style={styles.coverBtn} accessibilityRole="button">
                    <Text style={styles.coverText}>{f.coverUrl ? 'Kapağı değiştir' : 'Kapak ekle'}</Text>
                  </Pressable>
                  {!!f.coverUrl && (
                    <Pressable onPress={() => void cover(true)} style={styles.coverBtn} accessibilityRole="button">
                      <Text style={styles.coverText}>Kaldır</Text>
                    </Pressable>
                  )}
                </View>
              </View>
              {/* The cover's size (COVER here; the server takes JPEG, PNG or WEBP up to 2 MB, media.mjs familycover). */}
              <Text style={styles.dim}>
                Önerilen ölçü {COVER.width} × {COVER.height} piksel (yatay, 16:9). JPEG, PNG ya da WEBP, en çok 2 MB. Seçtiğin fotoğraf bu orana kırpılır; aile sayfasında kenarları biraz kesilebilir, önemli kısmı ortada tut.
              </Text>
              <Text style={styles.label}>Arma</Text>
              <View style={styles.chips}>
                {FAMILY_EMBLEMS.map((e) => (
                  <Pressable
                    key={e.id}
                    onPress={() => void save({ emblem: e.id })}
                    style={[styles.pick, f.emblem === e.id && { borderColor: colors.primaryText }]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: f.emblem === e.id }}
                    accessibilityLabel={`Arma: ${e.name}`}
                  >
                    <FamilyEmblem emblem={e.id} color={f.color} size={38} />
                  </Pressable>
                ))}
              </View>
              {/* Rütbe armaları: shown once the right is built ("Yakında": nothing); locked ones say from which tier. */}
              {rankArms && rankArms.status !== 'soon' && rankArms.emblems.length > 0 && (
                <>
                  <Text style={styles.label}>Rütbe armaları</Text>
                  <Text style={styles.dim}>{rankEmblemHint(rankArms)}</Text>
                  <View style={styles.chips}>
                    {rankArms.emblems.map((e) => {
                      const locked = !e.unlocked;
                      const why = e.fromName ? `${e.fromName} ve üzeri rütbelerde açılır.` : rankEmblemHint(rankArms);
                      return (
                        <Pressable
                          key={e.id}
                          onPress={() =>
                            locked ? showAlert(e.name, why, [{ text: 'Tamam', style: 'cancel' }, ...(e.fromName ? [{ text: 'Rütbeni Yükselt', onPress: toRankPage }] : [])]) : void save({ emblem: e.id })
                          }
                          style={[styles.pick, f.emblem === e.id && { borderColor: colors.primaryText }]}
                          accessibilityRole="button"
                          accessibilityState={{ selected: f.emblem === e.id, disabled: locked }}
                          accessibilityLabel={`Rütbe arması: ${e.name}${locked ? `, ${why}` : ''}`}
                        >
                          <View style={locked && { opacity: 0.45 }}>
                            <FamilyEmblem emblem={e.id} color={f.color} size={38} />
                          </View>
                          {locked && (
                            <View style={styles.lock}>
                              <Ionicons name="lock-closed" size={11} color="#fff" />
                            </View>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              )}
              <Text style={styles.label}>Renk</Text>
              <View style={styles.chips}>
                {FAMILY_COLORS.map((c) => (
                  <Pressable
                    key={c.id}
                    onPress={() => void save({ color: c.id })}
                    style={[styles.swatchWrap, f.color === c.id && { borderColor: colors.primaryText }]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: f.color === c.id }}
                    accessibilityLabel={`Renk: ${c.name}`}
                  >
                    <View style={[styles.swatch, { backgroundColor: c.colors[0] }]} />
                  </Pressable>
                ))}
              </View>
              <Text style={styles.label}>Sohbet teması</Text>
              <View style={styles.chips}>
                {KABILE_THEMES.map((t) => {
                  const locked = f.level < themeLevel(t);
                  return (
                    <Pressable
                      key={t.id}
                      onPress={() => (locked ? showAlert(t.name, `Bu tema Lv.${themeLevel(t)} ailede açılır.`) : void save({ theme: t.id }))}
                      style={[styles.theme, f.theme === t.id && { borderColor: colors.primaryText }]}
                      accessibilityRole="button"
                      accessibilityState={{
                        selected: f.theme === t.id,
                        disabled: locked,
                      }}
                      accessibilityLabel={`${t.name}${locked ? `, Lv.${themeLevel(t)} ailede açılır` : ''}`}
                    >
                      <LinearGradient colors={t.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.themeSwatch}>
                        {locked && <Ionicons name="lock-closed" size={13} color="#fff" />}
                      </LinearGradient>
                      <Text style={styles.themeName} numberOfLines={1}>
                        {t.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </Card>
          )}

          {may.profile && (
            <Card style={{ gap: 10 }}>
              <Text style={styles.h3}>Kimler katılabilir?</Text>
              <View style={styles.chips}>
                {ACCESS.map((a) => (
                  <Chip key={a} label={fam.ACCESS_NAME[a]} on={f.access === a} onPress={() => void save({ access: a })} />
                ))}
              </View>
              <Text style={styles.dim}>Koşullar kendi başına katılan ve başvuranlar için geçerlidir; senin gönderdiğin davetler için değil.</Text>
              <Text style={styles.label}>En düşük Cömertlik ya da Yankı seviyesi</Text>
              <View style={styles.chips}>
                {LEVELS.map((n) => (
                  <Chip key={n} label={n ? `${n}+` : 'Koşul yok'} on={f.conditions.minLevel === n} onPress={() => void save({ minLevel: n })} />
                ))}
              </View>
              <Text style={styles.label}>En az hesap yaşı</Text>
              <View style={styles.chips}>
                {DAYS.map((n) => (
                  <Chip key={n} label={n ? `${n} gün` : 'Koşul yok'} on={f.conditions.minDays === n} onPress={() => void save({ minDays: n })} />
                ))}
              </View>
              <Text style={styles.label}>Dil koşulu</Text>
              <View style={styles.chips}>
                <Chip label="Herkes" on={!f.conditions.language} onPress={() => void save({ joinLanguage: null })} />
                <Chip label={`Yalnız ${languageName(f.language)} konuşanlar`} on={f.conditions.language === f.language} onPress={() => void save({ joinLanguage: f.language })} />
              </View>
            </Card>
          )}

          {may.announce && (
            <Card style={{ gap: 10 }}>
              <Text style={styles.h3}>Duyuru</Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                multiline
                maxLength={200}
                style={[styles.input, { minHeight: 80 }]}
                placeholder="Ailene bir not yaz"
                placeholderTextColor={colors.textDim}
              />
              <GradientButton title="Duyuruyu kaydet" onPress={() => void save({ announcement: note }, 'Duyuru kaydedildi')} />
            </Card>
          )}

          <MyPrefs />

          <Pressable onPress={() => router.push(KABILE_ROUTES.gecmis)} accessibilityRole="link">
            <Card style={styles.navRow}>
              <Ionicons name="time-outline" size={20} color={colors.text} />
              <Text style={[styles.name, { flex: 1 }]}>Aile geçmişi</Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
            </Card>
          </Pressable>

          {may.disband && (
            <Card style={{ gap: 10 }}>
              <Text style={styles.h3}>Aileyi dağıt</Text>
              {f.disbandAt ? (
                <>
                  <Text style={styles.dim}>Aile {timeText(f.disbandAt)} tarihinde kapanacak. Bu süreye kadar vazgeçebilirsin.</Text>
                  <GradientButton title="Dağıtmaktan vazgeç" onPress={() => void cancelDisband()} />
                </>
              ) : (
                <>
                  <Text style={styles.dim}>Dağıtınca üyelere haber gider; aile birkaç gün sonra kapanır ve bu sürede vazgeçebilirsin. Kapanan aile silinmez, arşivde kalır. Odaların sende kalır.</Text>
                  <TextInput value={typed} onChangeText={setTyped} placeholder={`Onay için yaz: ${f.name}`} placeholderTextColor={colors.textDim} style={styles.input} maxLength={24} />
                  <Pressable onPress={typed.trim() ? () => void disband() : undefined} style={[styles.danger, !typed.trim() && { opacity: 0.5 }]} accessibilityRole="button">
                    <Text style={styles.dangerText}>Aileyi dağıt</Text>
                  </Pressable>
                </>
              )}
            </Card>
          )}
        </ScrollView>
      </KeyboardAvoid>
    </SafeAreaView>
  );
}

const CHAT_PREF: [fam.FamilyPrefs['chat'], string][] = [
  ['all', 'Her mesaj'],
  ['mentions', 'Beni etiketleyince'],
  ['off', 'Kapalı'],
];

/** My own choices (Aile Faz 2): which family news reach me as a notification, and whether my profile shows my family. */
function MyPrefs() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [p, setP] = useState<fam.FamilyPrefs | null>(null);
  useEffect(() => {
    fam.prefs().then(setP, () => setP(fam.PREFS_DEFAULT));
  }, []);
  const change = (x: Partial<fam.FamilyPrefs>) => {
    if (!p) return;
    const before = p;
    setP({ ...p, ...x });
    fam.setPrefs(x).then(setP, (e) => (setP(before), showAlert('Kaydedilemedi', message(e))));
  };
  if (!p) return null;
  const row = (label: string, help: string, on: boolean, key: 'announcements' | 'assistant' | 'showOnProfile') => (
    <View style={styles.prefRow}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.name}>{label}</Text>
        <Text style={styles.dim}>{help}</Text>
      </View>
      <Switch value={on} onValueChange={(v) => change({ [key]: v })} trackColor={{ true: colors.primary }} accessibilityLabel={label} />
    </View>
  );
  return (
    <Card style={{ gap: 12 }}>
      <Text style={styles.h3}>Bildirimlerim ve profilim</Text>
      <Text style={styles.label}>Aile sohbeti bildirimi</Text>
      <View style={styles.chips}>
        {CHAT_PREF.map(([k, label]) => (
          <Chip key={k} label={label} on={p.chat === k} onPress={() => change({ chat: k })} />
        ))}
      </View>
      {row('Duyurular', 'Reis ve yöneticilerin duyuruları', p.announcements, 'announcements')}
      {row('Aile Asistanı', 'Yeni seviye, haftanın özeti, yıl dönümü', p.assistant, 'assistant')}
      {row('Profilimde ailemi göster', 'Kapalıyken profiline bakanlar aileni görmez', p.showOnProfile, 'showOnProfile')}
    </Card>
  );
}

/** Aile geçmişi: who joined, left, took a rank or led; the managers' part for the ranks that may read it. */
export function LiveFamilyHistory() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [manage, setManage] = useState(false);
  const [may, setMay] = useState(false);
  // What was read, and for which part: another part shows as loading until its answer comes.
  const [read, setRead] = useState<{
    manage: boolean;
    entries: fam.FamilyLogEntry[];
    more: boolean;
  } | null>(null);
  const entries = read && read.manage === manage ? read.entries : null;
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fam.family().then(
      (d) => setMay(d.may.log),
      () => undefined,
    );
  }, []);
  useEffect(() => {
    let on = true;
    fam.log(manage).then(
      (r) => on && (setRead({ manage, ...r }), setFailed(false)),
      () => on && setFailed(true),
    );
    return () => {
      on = false;
    };
  }, [manage, tries]);
  /** The page before the oldest shown (the server sends 50 at a time). */
  const older = async () => {
    const last = entries?.at(-1);
    if (!last || busy) return;
    setBusy(true);
    try {
      const r = await fam.log(manage, last.id);
      setRead((cur) => (cur?.manage === manage ? { manage, entries: [...cur.entries, ...r.entries.filter((e) => !cur.entries.some((x) => x.id === e.id))], more: r.more } : cur));
    } catch (e) {
      showAlert('Yüklenemedi', message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <SafeAreaView style={styles.safe}>
      <Backdrop scene={SCENES.family} />
      <Header title="Aile geçmişi" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }}>
        {may && (
          <View style={styles.chips}>
            <Chip label="Aile" on={!manage} onPress={() => setManage(false)} />
            <Chip label="Yönetim kayıtları" on={manage} onPress={() => setManage(true)} />
          </View>
        )}
        {entries === null && failed ? (
          <LoadError text="Aile geçmişi okunamadı" onRetry={() => (setFailed(false), setTries((n) => n + 1))} />
        ) : entries === null ? (
          <Text style={styles.dim}>Yükleniyor…</Text>
        ) : entries.length === 0 ? (
          <Text style={styles.dim}>Henüz kayıt yok.</Text>
        ) : (
          <Card style={{ paddingVertical: 4 }}>
            {entries.map((e, i) => (
              <View key={e.id} style={[styles.logRow, i > 0 && styles.rowSep]}>
                <Ionicons name={ICON[e.kind] ?? 'ellipse-outline'} size={18} color={colors.textDim} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{fam.logText(e)}</Text>
                  <Text style={styles.dim}>{timeText(e.at)}</Text>
                </View>
              </View>
            ))}
          </Card>
        )}
        {!!entries?.length && read?.more && <GradientButton title={busy ? 'Yükleniyor…' : 'Daha fazla'} onPress={() => void older()} />}
      </ScrollView>
    </SafeAreaView>
  );
}
const ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  joined: 'enter-outline',
  left: 'exit-outline',
  removed: 'remove-circle-outline',
  kicked: 'remove-circle-outline',
  rank: 'ribbon-outline',
  leader: 'star-outline',
  created: 'sparkles-outline',
  disband_started: 'alert-circle-outline',
  disband_cancelled: 'refresh-outline',
};

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

const useStyles = makeStyles(({ colors, semantic, surface }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  h3: { color: colors.text, fontWeight: '800', fontSize: 15 },
  name: { color: colors.text, fontWeight: '700', fontSize: 14 },
  label: { color: colors.textDim, fontWeight: '700', fontSize: 12 },
  dim: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  input: {
    backgroundColor: colors.cardAlt,
    borderRadius: 14,
    color: colors.text,
    fontSize: 15,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  prefRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  lock: { position: 'absolute', right: 2, bottom: 2, width: 18, height: 18, borderRadius: 9, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  pick: {
    padding: 5,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchWrap: {
    padding: 3,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatch: { width: 28, height: 28, borderRadius: 14 },
  theme: {
    width: '31%',
    borderRadius: 12,
    borderWidth: 2,
    borderColor: 'transparent',
    padding: 4,
    gap: 4,
  },
  themeSwatch: {
    height: 40,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeName: {
    color: colors.text,
    fontSize: 11.5,
    fontWeight: '600',
    textAlign: 'center',
  },
  coverBox: { borderRadius: 14, overflow: 'hidden' },
  cover: { width: '100%', aspectRatio: 16 / 9 },
  coverRow: {
    position: 'absolute',
    right: 8,
    top: 8,
    flexDirection: 'row',
    gap: 6,
  },
  coverBtn: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  coverText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  warn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(246,189,96,0.35)',
  },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  danger: {
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: semantic.danger,
  },
  dangerText: { color: semantic.danger, fontWeight: '800', fontSize: 15 },
  logRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
  },
  rowSep: { borderTopWidth: 1, borderTopColor: surface.hairline },
}));
