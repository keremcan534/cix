// Güzellik ve filtre (docs/GUZELLIK.md): the panel at the bottom of the studio. On top the slider of the chosen
// setting with "Karşılaştır" beside it, then the two tabs, the groups, and one row of icons or looks. Dark glass over
// the camera in either scheme, as the call and the room are.
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, useMemo, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, View, type ScrollViewInstance } from 'react-native';

import { ICONS, LOOK_ART } from '@/components/beauty/art';
import { BeautySlider } from '@/components/beauty/slider';
import { Text } from '@/components/text';
import { EMPTY, GROUPS, ITEMS, itemOf, LOOK_GROUPS, LOOKS, lookOf, lookStrength, SETS, setOf, setStrength, withLook, withLookStrength, withSet, withSetStrength, withValue, withZoom, ZOOM_MOST, zoomOf, type BeautyId, type BeautyState, type LookId, type SetId } from '@/lib/beauty-core';
import { tapHaptic } from '@/lib/haptics';
import { colors, tonedSheet } from '@/theme';
import { hasZoom } from '../../../modules/similar-beauty';

type Tab = 'guzellik' | 'filtre' | 'yakinlik';
/** What the slider moves on the Güzellik tab: a ready set or one setting. */
type Pick = { set: SetId } | { item: BeautyId } | null;

const READY = 'Hazır';
const BEAUTY_GROUPS = [READY, ...GROUPS] as const;
const SET_ICON: Record<SetId, keyof typeof Ionicons.glyphMap> = { dogal: 'leaf-outline', taze: 'water-outline', isiltili: 'sparkles-outline', sahne: 'star-outline' };
const ITEM_W = 62;
const LOOK_W = 64;

export function BeautyPanel({ state, onChange, onCompare }: { state: BeautyState; onChange: (next: BeautyState, keep: boolean) => void; /** Held down: my picture as it was. */ onCompare: (on: boolean) => void }) {
  const [tab, setTab] = useState<Tab>('guzellik');
  const ready = useMemo(() => setOf(state), [state]);
  const [pick, setPick] = useState<Pick>(() => (ready ? { set: ready.id } : { item: 'smooth' }));
  const beauty = tab === 'guzellik';
  const near = tab === 'yakinlik';
  const zoom = zoomOf(state);
  const zoomTo = (v: number) => (tapHaptic(), onChange(withZoom(state, v), true));

  const set = beauty && pick && 'set' in pick ? pick.set : null;
  const item = beauty && pick && 'item' in pick ? itemOf(pick.item) : null;
  const look = beauty || near ? null : lookOf(state.look);
  // A set's slider keeps the finger's own number: two strengths can round to the same settings.
  const [setAt, setSetAt] = useState(100);
  const slider = near
    ? { name: 'Yakınlaştır', value: Math.round(((zoom - 1) / (ZOOM_MOST - 1)) * 100), said: times(zoom), both: false, move: (v: number, done: boolean) => onChange(withZoom(state, 1 + (v / 100) * (ZOOM_MOST - 1)), done) }
    : set
    ? { name: SETS.find((x) => x.id === set)!.name, value: ready?.id === set ? (withSet(state, set, setAt).values.smooth === state.values.smooth ? setAt : ready.strength) : setAt, both: false, move: (v: number, done: boolean) => (setSetAt(v), onChange(withSetStrength(state, set, v), done)) }
    : item
      ? { name: item.name, value: state.values[item.id] ?? 0, both: !!item.both, move: (v: number, done: boolean) => onChange(withValue(state, item.id, v), done) }
      : look
        ? { name: look.name, value: lookStrength(state, look.id), both: false, move: (v: number, done: boolean) => onChange(withLookStrength(state, look.id, v), done) }
        : null;

  const dirty = near ? zoom !== 1 : beauty ? Object.keys(state.values).length > 0 : !!state.look;
  const reset = () => {
    tapHaptic();
    if (near) onChange(withZoom(state, 1), true);
    else if (beauty) {
      onChange({ ...state, values: EMPTY.values }, true);
      if (set) setPick(null);
    } else onChange(withLook(state, null), true);
  };
  const onItem = (id: BeautyId) => (tapHaptic(), setPick({ item: id }));
  const onSet = (id: SetId | null) => {
    tapHaptic();
    if (!id) {
      setPick(null);
      return onChange({ ...state, values: EMPTY.values }, true);
    }
    setPick({ set: id });
    const strength = setStrength(state, id);
    setSetAt(strength);
    onChange(withSet(state, id, strength), true);
  };
  const onLook = (id: LookId | null) => (tapHaptic(), onChange(withLook(state, id), true));

  return (
    <View style={s.panel}>
      <View style={s.sliderRow}>
        {slider ? (
          <>
            <View style={s.valueBox}>
              <Text style={s.valueName} numberOfLines={1}>
                {slider.name}
              </Text>
              <Text style={s.value}>{'said' in slider ? slider.said : slider.value > 0 && slider.both ? `+${slider.value}` : slider.value}</Text>
            </View>
            <BeautySlider value={slider.value} both={slider.both} label={slider.name} onChange={slider.move} />
          </>
        ) : (
          <Text style={s.hint}>{beauty ? 'Bir hazır ayar seç ya da tek tek ayarla' : 'Bir filtre seç'}</Text>
        )}
        <Pressable onPressIn={() => onCompare(true)} onPressOut={() => onCompare(false)} hitSlop={6} style={({ pressed }) => [s.compare, pressed && s.compareOn]} accessibilityRole="button" accessibilityLabel="Karşılaştır: basılı tut, ilk hâlini gör">
          <Image source={ICONS.compare} style={s.compareIcon} />
        </Pressable>
      </View>

      <View style={s.tabs}>
        <TabName text="Güzellik" on={beauty} onPress={() => setTab('guzellik')} />
        <TabName text="Filtre" on={tab === 'filtre'} onPress={() => setTab('filtre')} />
        {hasZoom() && <TabName text="Yakınlaştır" on={near} onPress={() => setTab('yakinlik')} />}
        <View style={{ flex: 1 }} />
        <Pressable onPress={reset} disabled={!dirty} hitSlop={8} style={[s.reset, !dirty && { opacity: 0.4 }]} accessibilityRole="button" accessibilityState={{ disabled: !dirty }}>
          <Ionicons name="refresh" size={14} color="#fff" />
          <Text style={s.resetText}>Sıfırla</Text>
        </Pressable>
      </View>

      {near ? (
        <View style={s.zoom}>
          <Pressable onPress={() => zoomTo(zoom - 0.1)} disabled={zoom <= 1} hitSlop={6} style={[s.well, zoom <= 1 && { opacity: 0.4 }]} accessibilityRole="button" accessibilityLabel="Uzaklaştır">
            <Ionicons name="remove" size={22} color="#fff" />
          </Pressable>
          {[1, 1.5, 2, 3].map((z) => (
            <Pressable key={z} onPress={() => zoomTo(z)} hitSlop={4} style={[s.near, zoom === z && s.groupOn]} accessibilityRole="button" accessibilityState={{ selected: zoom === z }}>
              <Text style={[s.groupText, zoom === z && s.groupTextOn]}>{times(z)}</Text>
            </Pressable>
          ))}
          <Pressable onPress={() => zoomTo(zoom + 0.1)} disabled={zoom >= ZOOM_MOST} hitSlop={6} style={[s.well, zoom >= ZOOM_MOST && { opacity: 0.4 }]} accessibilityRole="button" accessibilityLabel="Yakınlaştır">
            <Ionicons name="add" size={22} color="#fff" />
          </Pressable>
        </View>
      ) : beauty ? (
        <Row key="b" groups={BEAUTY_GROUPS} counts={[SETS.length + 1, ...GROUPS.map((g) => ITEMS.filter((i) => i.group === g).length)]} cell={ITEM_W}>
          <Cell name="Yok" icon={ICONS.none} on={!pick && !Object.keys(state.values).length} onPress={() => onSet(null)} />
          {SETS.map((x) => (
            <Cell key={x.id} name={x.name} glyph={SET_ICON[x.id]} on={set === x.id} dot={ready?.id === x.id} onPress={() => onSet(x.id)} />
          ))}
          {ITEMS.map((i) => (
            <ItemCell key={i.id} id={i.id} name={i.name} on={item?.id === i.id} dot={!!state.values[i.id]} onPick={onItem} />
          ))}
        </Row>
      ) : (
        <Row key="f" groups={LOOK_GROUPS} counts={LOOK_GROUPS.map((g, k) => LOOKS.filter((l) => l.group === g).length + (k === 0 ? 1 : 0))} cell={LOOK_W} start={LOOKS.findIndex((l) => l.id === state.look) + 1}>
          <LookCell id={null} name="Orijinal" on={!state.look} onPick={onLook} />
          {LOOKS.map((l) => (
            <LookCell key={l.id} id={l.id} name={l.name} on={state.look === l.id} onPick={onLook} />
          ))}
        </Row>
      )}
    </View>
  );
}

const times = (z: number) => `${String(z).replace('.', ',')}×`;

/** The groups' names over one long row: a name takes the row to its group, and the row's place marks its name. */
function Row({ groups, counts, cell, start = 0, children }: { groups: readonly string[]; counts: number[]; cell: number; start?: number; children: React.ReactNode }) {
  const row = useRef<ScrollViewInstance>(null);
  const names = useRef<ScrollViewInstance>(null);
  const width = useRef(0);
  const from = useMemo(() => counts.map((_, k) => counts.slice(0, k).reduce((a, b) => a + b, 0) * cell), [counts, cell]);
  const [at, setAt] = useState(() => Math.max(0, from.findLastIndex((x) => x <= start * cell)));
  const spots = useRef<number[]>([]);
  // A name was tapped: the row's own scroll on the way there doesn't move the mark.
  const going = useRef(false);
  const mark = (k: number) => {
    if (k === at) return;
    setAt(k);
    names.current?.scrollTo({ x: Math.max(0, (spots.current[k] ?? 0) - 80), animated: true });
  };
  return (
    <>
      <ScrollView ref={names} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.groups} style={{ flexGrow: 0 }}>
        {groups.map((g, k) => (
          <Pressable
            key={g}
            onLayout={(e) => (spots.current[k] = e.nativeEvent.layout.x)}
            onPress={() => {
              tapHaptic();
              going.current = true;
              row.current?.scrollTo({ x: from[k], animated: true });
              mark(k);
            }}
            hitSlop={{ top: 6, bottom: 6 }}
            style={[s.group, k === at && s.groupOn]}
            accessibilityRole="button"
            accessibilityState={{ selected: k === at }}>
            <Text style={[s.groupText, k === at && s.groupTextOn]}>{g}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView
        ref={row}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.row}
        contentOffset={{ x: Math.max(0, start * cell - cell), y: 0 }}
        onLayout={(e) => (width.current = e.nativeEvent.layout.width)}
        onScrollBeginDrag={() => (going.current = false)}
        scrollEventThrottle={64}
        onScroll={(e) => {
          if (going.current) return;
          const { contentOffset, contentSize } = e.nativeEvent;
          // At the row's end the last group is the one in sight, however few it has.
          if (contentOffset.x + width.current >= contentSize.width - 4) return mark(groups.length - 1);
          const x = contentOffset.x + cell * 1.5;
          let k = 0;
          while (k + 1 < from.length && from[k + 1] <= x) k++;
          mark(k);
        }}>
        {children}
      </ScrollView>
    </>
  );
}

function TabName({ text, on, onPress }: { text: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={() => (tapHaptic(), onPress())} hitSlop={8} style={s.tab} accessibilityRole="tab" accessibilityState={{ selected: on }}>
      <Text style={[s.tabText, on && s.tabTextOn]}>{text}</Text>
      <View style={[s.tabLine, on && { backgroundColor: colors.primaryText }]} />
    </Pressable>
  );
}

function Cell({ name, icon, glyph, on, dot, onPress }: { name: string; icon?: number; glyph?: keyof typeof Ionicons.glyphMap; on: boolean; dot?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={s.cell} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected: on }}>
      <View style={[s.well, on && s.wellOn]}>
        {icon ? <Image source={icon} style={[s.icon, on && s.iconOn]} /> : <Ionicons name={glyph} size={22} color={on ? colors.primaryText : '#fff'} />}
        {dot && <View style={s.dot} />}
      </View>
      <Text style={[s.cellText, on && s.cellTextOn]} numberOfLines={2}>
        {name}
      </Text>
    </Pressable>
  );
}
// The slider redraws the panel with every step of the finger; the cells that didn't change stay.
const ItemCell = memo(
  function ItemCell({ id, name, on, dot, onPick }: { id: BeautyId; name: string; on: boolean; dot: boolean; onPick: (id: BeautyId) => void }) {
    return <Cell name={name} icon={ICONS[id]} on={on} dot={dot} onPress={() => onPick(id)} />;
  },
  (a, b) => a.on === b.on && a.dot === b.dot && a.name === b.name,
);
const LookCell = memo(function LookCell({ id, name, on, onPick }: { id: LookId | null; name: string; on: boolean; onPick: (id: LookId | null) => void }) {
  return (
    <Pressable onPress={() => onPick(id)} style={s.lookCell} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected: on }}>
      <View style={[s.look, on && s.lookOn]}>
        <Image source={LOOK_ART[id ?? 'orijinal']} style={s.lookArt} />
      </View>
      <Text style={[s.cellText, on && s.cellTextOn]} numberOfLines={1}>
        {name}
      </Text>
    </Pressable>
  );
});

const s = tonedSheet({
  panel: { backgroundColor: 'rgba(22,14,18,0.78)', borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: 1, borderColor: 'rgba(255,255,255,0.10)', paddingTop: 6 },
  sliderRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 16, paddingRight: 12, height: 46 },
  valueBox: { width: 92 },
  valueName: { color: 'rgba(255,255,255,0.75)', fontSize: 11, fontWeight: '600' },
  value: { color: '#fff', fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  hint: { flex: 1, color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600' },
  compare: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  compareOn: { backgroundColor: colors.primary },
  compareIcon: { width: 22, height: 22, tintColor: '#fff' },
  tabs: { flexDirection: 'row', alignItems: 'center', gap: 20, paddingHorizontal: 16, height: 36 },
  tab: { alignItems: 'center', gap: 4 },
  tabText: { color: 'rgba(255,255,255,0.65)', fontSize: 15, fontWeight: '700' },
  tabTextOn: { color: '#fff', fontWeight: '800' },
  tabLine: { width: 22, height: 3, borderRadius: 2 },
  reset: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.12)' },
  resetText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  groups: { gap: 6, paddingHorizontal: 14, paddingTop: 6, paddingBottom: 8 },
  group: { height: 26, paddingHorizontal: 11, borderRadius: 13, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  groupOn: { backgroundColor: colors.primary },
  groupText: { color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: '700' },
  groupTextOn: { color: '#fff' },
  row: { paddingHorizontal: 10, paddingBottom: 6 },
  // As tall as the other tabs' rows, so the panel doesn't jump.
  zoom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 126 },
  near: { height: 34, minWidth: 46, paddingHorizontal: 10, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)' },
  cell: { width: ITEM_W, alignItems: 'center', gap: 4, height: 80 },
  well: { width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'transparent' },
  wellOn: { borderColor: colors.primaryText, backgroundColor: 'rgba(255,255,255,0.06)' },
  icon: { width: 26, height: 26, tintColor: '#fff' },
  iconOn: { tintColor: colors.primaryText },
  dot: { position: 'absolute', bottom: -1, width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primaryText, borderWidth: 1, borderColor: '#160E12' },
  cellText: { color: 'rgba(255,255,255,0.82)', fontSize: 11, lineHeight: 13, fontWeight: '600', textAlign: 'center', paddingHorizontal: 1 },
  cellTextOn: { color: colors.primaryText, fontWeight: '800' },
  lookCell: { width: LOOK_W, alignItems: 'center', gap: 4, height: 92 },
  look: { width: 56, height: 70, borderRadius: 12, borderWidth: 2, borderColor: 'transparent', padding: 2 },
  lookOn: { borderColor: colors.primaryText },
  lookArt: { width: '100%', height: '100%', borderRadius: 8 },
});
