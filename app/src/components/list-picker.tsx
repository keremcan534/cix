// Fields picked from a list instead of typed (owners, 4 Dec 2026): the city ("şehri listeden seçilir yapalım") and
// the birth date as day, month and year ("gün ay yıl listeden seçilir yapalım"), on sign-up (giris/profil) and in
// Profili düzenle. A field looks like the screen's own input (its `style`); a tap opens the list from the bottom, the
// chosen row marked and scrolled into sight; the city list has a search box. The data: data/cities, lib/birth-date.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { Text, TextInput } from '@/components/text';
import { cityChoices } from '@/data/cities';
import { MONTHS, birthParts, birthText, birthYears, daysIn, setPart, type BirthParts } from '@/lib/birth-date';
import { SCRIM, useTheme } from '@/theme';

type Item = { key: string; label: string };

/** A list's row height (fixed, so the chosen row can be scrolled to at once). */
const ROW = 48;

/** A field that opens a list: the chosen value, or the placeholder dimmed, and a down arrow. */
export function PickerField({ value, placeholder, onPress, style, textStyle, label }: { value: string; placeholder: string; onPress: () => void; style?: StyleProp<TextStyle>; textStyle?: StyleProp<TextStyle>; label: string }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}: ${value || 'seçilmedi'}. Seçmek için dokun`} style={({ pressed }) => [style, s.field, pressed && { opacity: 0.8 }]}>
      <Text style={[textStyle, s.fieldText, !value && { color: colors.textDim }]} numberOfLines={1}>
        {value || placeholder}
      </Text>
      <Ionicons name="chevron-down" size={16} color={colors.textDim} />
    </Pressable>
  );
}

/** Turkish letters and case set aside, so "izmir" finds İzmir and "sanliurfa" Şanlıurfa. */
const plain = (t: string) =>
  t
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .trim();

/** The list from the bottom: a title, a search box when asked, the rows. */
export function ListSheet({ title, items, selected, onPick, onClose, search }: { title: string; items: Item[]; selected: string | null; onPick: (key: string) => void; onClose: () => void; search?: boolean }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const shown = useMemo(() => (q.trim() ? items.filter((i) => plain(i.label).includes(plain(q))) : items), [items, q]);
  const list = useRef<FlatList<Item>>(null);
  // Each letter shows its results from the first one, not from where the whole list was scrolled to.
  const find = (text: string) => {
    setQ(text);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };
  const at = selected === null ? -1 : shown.findIndex((i) => i.key === selected);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      {/* The window doesn't shrink for the keyboard: without this it covers the search box and the results. */}
      <KeyboardAvoid style={s.wrap}>
        <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Kapat" />
        <View style={[s.sheet, search && s.searchSheet, { backgroundColor: colors.card, paddingBottom: Math.max(16, insets.bottom + 8) }]}>
          <View style={s.head}>
            <Text style={[s.title, { color: colors.text }]}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Kapat">
              <Ionicons name="close" size={22} color={colors.textDim} />
            </Pressable>
          </View>
          {search && (
            <View style={[s.search, { backgroundColor: colors.bg, borderColor: colors.border }]}>
              <Ionicons name="search" size={16} color={colors.textDim} />
              <TextInput value={q} onChangeText={find} placeholder="Ara" placeholderTextColor={colors.textDim} style={[s.searchInput, { color: colors.text }]} autoCorrect={false} accessibilityLabel="Listede ara" />
            </View>
          )}
          <FlatList
            ref={list}
            data={shown}
            keyExtractor={(i) => i.key}
            keyboardShouldPersistTaps="handled"
            initialScrollIndex={at > 3 ? at - 3 : undefined}
            getItemLayout={(_, index) => ({ length: ROW, offset: ROW * index, index })}
            ListEmptyComponent={<Text style={[s.empty, { color: colors.textDim }]}>Bulunamadı</Text>}
            renderItem={({ item }) => {
              const on = item.key === selected;
              return (
                <Pressable
                  onPress={() => onPick(item.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  style={({ pressed }) => [s.row, { borderBottomColor: colors.border }, (on || pressed) && { backgroundColor: colors.bg }]}
                >
                  <Text style={[s.rowText, { color: colors.text }, on && s.rowOn]} numberOfLines={1}>
                    {item.label}
                  </Text>
                  {on && <Ionicons name="checkmark" size={20} color={colors.primary} />}
                </Pressable>
              );
            }}
          />
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}

/**
 * The city, from the list (the country's own cities first). `optional`: a "Belirtme" row first, which leaves the city
 * empty (the profile then shows none). A city typed before (an older app) still shows until another is picked.
 */
export function CityPicker({ value, onChange, country, optional, style, textStyle }: { value: string; onChange: (city: string) => void; country?: string | null; optional?: boolean; style?: StyleProp<TextStyle>; textStyle?: StyleProp<TextStyle> }) {
  const [open, setOpen] = useState(false);
  const items = useMemo(() => [...(optional ? [{ key: '', label: 'Belirtme' }] : []), ...cityChoices(country).map((c) => ({ key: c, label: c }))], [country, optional]);
  return (
    <>
      <PickerField label="Şehir" value={value} placeholder="Şehir seç" onPress={() => setOpen(true)} style={style} textStyle={textStyle} />
      {open && (
        <ListSheet
          title="Şehir"
          search
          items={items}
          selected={value}
          onClose={() => setOpen(false)}
          onPick={(c) => {
            onChange(c);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/**
 * The birth date as three lists, Gün, Ay and Yıl, side by side. `value` is the date as "GG.AA.YYYY" (read once, when
 * the field opens); `onChange` gets it once all three are chosen, '' until then.
 */
export function BirthDatePicker({ value, onChange, style, textStyle }: { value: string; onChange: (text: string) => void; style?: StyleProp<TextStyle>; textStyle?: StyleProp<TextStyle> }) {
  const [parts, setParts] = useState<BirthParts>(() => birthParts(value));
  const [open, setOpen] = useState<keyof BirthParts | null>(null);
  const pick = (part: keyof BirthParts, v: number) => {
    const next = setPart(parts, part, v);
    setParts(next);
    onChange(birthText(next));
    setOpen(null);
  };
  const lists: Record<keyof BirthParts, { title: string; items: Item[] }> = {
    d: { title: 'Gün', items: Array.from({ length: daysIn(parts.m, parts.y) }, (_, i) => ({ key: String(i + 1), label: String(i + 1) })) },
    m: { title: 'Ay', items: MONTHS.map((name, i) => ({ key: String(i + 1), label: name })) },
    y: { title: 'Yıl', items: birthYears().map((y) => ({ key: String(y), label: String(y) })) },
  };
  const field = (part: keyof BirthParts, shown: string, flex: number) => (
    <View style={{ flex }}>
      <PickerField label={lists[part].title} value={shown} placeholder={lists[part].title} onPress={() => setOpen(part)} style={style} textStyle={textStyle} />
    </View>
  );
  return (
    <View style={s.birthRow}>
      {field('d', parts.d === null ? '' : String(parts.d), 1)}
      {field('m', parts.m === null ? '' : MONTHS[parts.m - 1], 1.6)}
      {field('y', parts.y === null ? '' : String(parts.y), 1.3)}
      {open && (
        <ListSheet
          title={lists[open].title}
          items={lists[open].items}
          selected={parts[open] === null ? null : String(parts[open])}
          onClose={() => setOpen(null)}
          onPick={(k) => pick(open, Number(k))}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fieldText: { flex: 1, minWidth: 0 },
  wrap: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: SCRIM },
  sheet: { maxHeight: '70%', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 16, paddingHorizontal: 16, boxShadow: '0 -8px 28px rgba(0,0,0,0.25)' },
  // As tall with one result as with all of them, so the search box doesn't move under the finger with every letter.
  searchSheet: { height: '70%' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  title: { fontSize: 17, fontWeight: '800' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, marginBottom: 8 },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 0 },
  row: { height: ROW, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, borderRadius: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  rowText: { flex: 1, fontSize: 16 },
  rowOn: { fontWeight: '800' },
  empty: { textAlign: 'center', paddingVertical: 24 },
  birthRow: { flexDirection: 'row', gap: 8 },
});
