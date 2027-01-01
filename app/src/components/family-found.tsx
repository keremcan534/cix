// Aile kur (docs/aile-tasarim/kur.jpg): the family's name, tag, slogan, category, language, who may join, its emblem
// and color, the founding conditions with where I stand on each (GET /api/family/found-check), and the fee the
// server asks. The server checks everything again; a moved fee comes back as price_changed and is shown.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FamilyEmblem } from '@/components/family-ui';
import { Backdrop } from '@/components/fx/surface';
import { SCENES } from '@/components/fx/scenes';
import { Icon3D } from '@/components/Icon3D';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { Text, TextInput } from '@/components/text';
import { Card, GradientButton, Header } from '@/components/ui';
import { FAMILY_CATEGORIES, FAMILY_COLORS, FAMILY_EMBLEMS } from '@/data/family-look';
import { showAlert } from '@/lib/alert';
import { raw, shown } from '@/lib/i18n';
import { applyServerUser, message, once } from '@/lib/live';
import * as fam from '@/lib/live/family';
import { LANGUAGE_OPTIONS, languageName } from '@/lib/profile-more';
import { makeStyles, useTheme } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');
const ACCESS_CHOICES: fam.FamilyAccess[] = ['open', 'approve', 'invite'];

export function FoundFamily({ price: shownPrice, onBack, onDone }: { price: number; onBack: () => void; onDone: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [check, setCheck] = useState<fam.FoundCheck | null>(null);
  const [price, setPrice] = useState(shownPrice);
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [slogan, setSlogan] = useState('');
  const [category, setCategory] = useState('');
  const [language, setLanguage] = useState(raw('Türkçe'));
  const [access, setAccess] = useState<fam.FamilyAccess>('approve');
  const [emblem, setEmblem] = useState('cadir');
  const [color, setColor] = useState('turkuaz');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fam.foundCheck().then(
      (c) => (setCheck(c), setPrice(c.price)),
      // An older server has no list: the founding itself says what is missing.
      () =>
        setCheck({
          price: shownPrice,
          ok: true,
          conditions: [],
          categories: FAMILY_CATEGORIES,
        }),
    );
  }, [shownPrice]);
  const categories = check?.categories.length ? check.categories : FAMILY_CATEGORIES;
  const blocked = !!check && !check.ok;

  const found = async () => {
    const n = name.trim();
    if (n.length < 2) return showAlert('Aile adı en az 2 karakter olmalı');
    if (tag && !/^[\p{L}\p{N}]+$/u.test(tag)) return showAlert('Aile etiketi yalnızca harf ve rakam olabilir');
    setBusy(true);
    try {
      const profile: fam.FamilyProfile = {
        emblem,
        color,
        access,
        language,
        ...(tag.trim() && { tag: tag.trim() }),
        ...(slogan.trim() && { slogan: slogan.trim() }),
        ...(category && { category }),
      };
      const r = await once(`family:create:${n}`, (ref) => fam.create(n, ref, price, profile));
      applyServerUser(r, `Aile kurma: ${n}`);
      onDone();
    } catch (e) {
      // The fee moved since the screen read it: show the new one (the message says it).
      const now = (e as { data?: { code?: string; price?: unknown } })?.data;
      if (now?.code === 'price_changed' && typeof now.price === 'number') setPrice(now.price);
      showAlert('Aile kurulamadı', message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <Backdrop scene={SCENES.family} />
      <Header title="Aile kur" onBack={onBack} />
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Card style={styles.hero}>
            <FamilyEmblem emblem={emblem} color={color} size={70} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.big} numberOfLines={1}>
                {name.trim() || 'Ailenin adı'}
              </Text>
              <Text style={styles.dim} numberOfLines={2}>
                {slogan.trim() || 'Armanı ve rengini aşağıdan seç'}
              </Text>
            </View>
          </Card>

          <Field label="Aile adı" count={`${name.length}/24`}>
            <TextInput value={name} onChangeText={setName} placeholder="Örn. Gece Kuşları" placeholderTextColor={colors.textDim} style={styles.input} maxLength={24} />
          </Field>
          <Field label="Kısa etiket · en fazla 8 harf" count={`${tag.length}/8`}>
            <TextInput
              value={tag}
              onChangeText={(t) => setTag(t.toLocaleUpperCase('tr-TR'))}
              placeholder="Örn. GECE"
              placeholderTextColor={colors.textDim}
              style={styles.input}
              maxLength={8}
              autoCapitalize="characters"
            />
          </Field>
          <Field label="Ailenin dili">
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {LANGUAGE_OPTIONS.map((l) => (
                <Chip key={l} label={languageName(l)} on={language === l} onPress={() => setLanguage(l)} />
              ))}
            </ScrollView>
          </Field>
          <Field label="Slogan" count={`${slogan.length}/60`}>
            <TextInput value={slogan} onChangeText={setSlogan} placeholder="Örn. Birlikte daha güçlüyüz" placeholderTextColor={colors.textDim} style={styles.input} maxLength={60} />
          </Field>

          <Text style={styles.h3}>Arma</Text>
          <View style={styles.grid}>
            {FAMILY_EMBLEMS.map((e) => (
              <Pressable
                key={e.id}
                onPress={() => setEmblem(e.id)}
                style={[styles.pick, emblem === e.id && { borderColor: colors.primaryText }]}
                accessibilityRole="button"
                accessibilityState={{ selected: emblem === e.id }}
                accessibilityLabel={`Arma: ${e.name}`}
              >
                <FamilyEmblem emblem={e.id} color={color} size={40} />
              </Pressable>
            ))}
          </View>
          <Text style={styles.h3}>Renk</Text>
          <View style={styles.grid}>
            {FAMILY_COLORS.map((c) => (
              <Pressable
                key={c.id}
                onPress={() => setColor(c.id)}
                style={[styles.swatchWrap, color === c.id && { borderColor: colors.primaryText }]}
                accessibilityRole="button"
                accessibilityState={{ selected: color === c.id }}
                accessibilityLabel={`Renk: ${c.name}`}
              >
                <View style={[styles.swatch, { backgroundColor: c.colors[0] }]} />
              </Pressable>
            ))}
          </View>

          <Text style={styles.h3}>Kategori</Text>
          <View style={styles.chips}>
            {categories.map((c) => (
              <Chip key={c} label={shown(c)} on={category === c} onPress={() => setCategory(category === c ? '' : c)} />
            ))}
          </View>

          <Text style={styles.h3}>Kimler katılabilir?</Text>
          <View style={styles.tabs}>
            {ACCESS_CHOICES.map((a) => (
              <Pressable key={a} onPress={() => setAccess(a)} style={[styles.tab, access === a && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: access === a }}>
                <Text style={[styles.tabText, access === a && { color: colors.text }]}>{a === 'open' ? 'Herkes' : a === 'approve' ? 'Başvuruyla' : 'Davetle'}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.dim}>
            {access === 'open'
              ? 'Herkes hemen katılır. Seviye ve hesap yaşı koşullarını sonra Aile ayarları’ndan ekleyebilirsin.'
              : access === 'approve'
                ? 'Başvuruları sen, yardımcıların ve yöneticilerin kabul eder.'
                : 'Yalnız davet ettiklerin ve davet bağlantını açanlar katılır.'}
          </Text>

          <Card style={{ gap: 10 }}>
            <Text style={styles.h3}>Aile kurma koşulları</Text>
            {!check ? (
              <Text style={styles.dim}>Yükleniyor…</Text>
            ) : (
              check.conditions.map((c) => (
                <View key={c.id} style={styles.cond}>
                  <View style={[styles.ok, !c.ok && styles.no]}>
                    <Ionicons name={c.ok ? 'checkmark' : 'close'} size={13} color={c.ok ? '#22C55E' : '#FF7A82'} />
                  </View>
                  <Text style={[styles.condText, !c.ok && { color: colors.text }]}>{c.label}</Text>
                  {c.id === 'level' && typeof c.have === 'number' && <Text style={styles.dim}>Sen: {c.have}</Text>}
                  {c.id === 'age' && typeof c.have === 'number' && <Text style={styles.dim}>{c.have} gün</Text>}
                </View>
              ))
            )}
            <View style={styles.sep} />
            <Text style={styles.dim}>Ailen 50 kişiyle başlar ve büyüdükçe genişler. Aile kurmak sana para kazandırmaz, ajansını da değiştirmez.</Text>
          </Card>

          <GradientButton
            title={busy ? 'Kuruluyor…' : blocked ? 'Koşullar tamamlanınca kurabilirsin' : `Aileyi kur · ${price > 0 ? `${fmt(price)} jeton` : 'ücretsiz'}`}
            onPress={busy || blocked ? undefined : found}
          />
          <View style={styles.feeRow}>
            <Icon3D name="coin" size={16} />
            <Text style={styles.dim}>Ekranda gördüğün ücret alınır; kampanyalarda değişebilir.</Text>
          </View>
        </ScrollView>
      </KeyboardAvoid>
    </SafeAreaView>
  );
}

function Field({ label, count, children }: { label: string; count?: string; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={styles.label}>{label}</Text>
        {count && <Text style={styles.dim}>{count}</Text>}
      </View>
      {children}
    </View>
  );
}

export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, semantic, surface }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  big: { color: colors.text, fontWeight: '800', fontSize: 20 },
  h3: { color: colors.text, fontWeight: '800', fontSize: 14 },
  label: { color: colors.textDim, fontWeight: '700', fontSize: 12 },
  dim: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  input: {
    backgroundColor: colors.cardAlt,
    borderRadius: 14,
    color: colors.text,
    fontSize: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: surface.rim,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pick: {
    padding: 6,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: colors.card,
  },
  swatchWrap: {
    padding: 3,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatch: { width: 30, height: 30, borderRadius: 15 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: colors.cardAlt,
  },
  chipOn: { backgroundColor: semantic.action },
  chipText: { color: colors.textDim, fontWeight: '700', fontSize: 12.5 },
  chipTextOn: { color: semantic.actionInk },
  tabs: {
    flexDirection: 'row',
    backgroundColor: colors.cardAlt,
    borderRadius: 14,
    padding: 4,
  },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10 },
  tabOn: { backgroundColor: colors.card },
  tabText: { color: colors.textDim, fontWeight: '700', fontSize: 13 },
  cond: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ok: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(34,197,94,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  no: { backgroundColor: 'rgba(255,122,130,0.16)' },
  condText: {
    flex: 1,
    color: colors.textDim,
    fontSize: 13.5,
    fontWeight: '600',
  },
  sep: { height: 1, backgroundColor: surface.hairline },
  feeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    justifyContent: 'center',
  },
}));
