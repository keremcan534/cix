// Draws a room's mic layout from its schema (data/room-layouts); one with camera seats is room/camera-stage's. Seats themselves are the room's normal Seat
// (gifts, menus, reactions, PK points keep working): this only decides where each numbered mic goes and how big
// it is. The sizes come from lib/seat-fit, which the room also uses to fit the stage to the height the chat
// leaves it (`face`), so what is measured there is what is drawn here. Everything is in normal flow (no absolute
// positioning), so the stage never overlaps the chat. A frame's crown may rise into the room above its face (lib/seat-cell
// SEAT_TOP: the row gap and the row above's points line); every row of seats has that room, the first one
// included (lib/stage-rows), and a row higher on the screen is drawn over the rows under it, so its
// names and points pills cover a lower crown's tip.
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Text } from '@/components/text';
import type { LayoutSlot, RoomLayout } from '@/data/room-layouts';
import { Art } from '@/components/Art';
import type { ArenaSlot } from '@/components/room/pk';
import { PAIR_HEART, rowBeside, type Beside } from '@/lib/bond-link';
import { ROW_GAP, SEAT_TOP, STAGE_PAD_TOP, layoutPlan, layoutSizes } from '@/lib/seat-fit';
import { layoutRows } from '@/lib/stage-rows';
import { colors, radius, semantic, space, tonedSheet } from '@/theme';

const PAD = 12;
const TEAM = { red: { name: 'Kırmızı', color: '#FF6576' }, blue: { name: 'Mavi', color: '#38BDF8' } } as const;

export function StageLayout({
  layout,
  width,
  face,
  seats,
  pkRoom,
  top = SEAT_TOP,
  bonded,
  renderSeat,
}: {
  layout: RoomLayout;
  width: number;
  /** The mic face that fits the stage's height (lib/seat-fit fitLayout); the host and main seats follow it. */
  face: number;
  seats: (string | null)[];
  /** PK room theme: each team row sits in a labeled red/blue band. Outside PK rooms team rows are plain rows. */
  pkRoom: boolean;
  /**
   * The px free above the first row's faces (lib/stage-rows stageTop: a row's, SEAT_TOP, wherever the stage gives it).
   */
  top?: number;
  /** Whether the bond's mark is drawn between these two seats: it takes the place of a couple room's own heart. */
  bonded: (a: number, b: number) => boolean;
  /**
   * `next` / `prev`: the seats after and before it on the same mic row (and the gap between them), for the Lv4 bond
   * line (the left seat draws the line, the right one its knot: lib/bond-link).
   */
  renderSeat: (index: number, slot: ArenaSlot, next?: { index: number; gap: number }, prev?: { index: number; gap: number }) => ReactNode;
}) {
  const s = layout.layoutSchema;
  const stage = s.slots.filter((x) => x.area === 'stage');
  // Team rows are drawn as rows, the way the "Sahne Düzeni" card shows them; in PK rooms each sits in a tinted
  // band (padding 5 + 5, border 1 + 1). The widest mic row fits on one line with the gaps between its seats (or its
  // last seat would wrap onto a line of its own); six across get a narrower gap.
  const plan = layoutPlan(s, width, pkRoom);
  const { inner, bands, micGap } = plan;
  const sizes = layoutSizes(plan, face);
  const micSlot: ArenaSlot = sizes.mic;
  const paired = new Set(s.pairs.flat());

  const mainSeat = (x: LayoutSlot, top?: number, next?: Beside, prev?: Beside) => renderSeat(x.index, { ...sizes.main, top }, next, prev);
  const heart = (a: number, b: number) => {
    const both = !!seats[a] && !!seats[b];
    return (
      <View key={`h${a}`} style={st.heart} accessibilityLabel={both ? 'Çift tamam: iki ana yuva dolu' : 'Çift yuvası: ana yuvalardan biri boş'}>
        {!bonded(a, b) && <Ionicons name={both ? 'heart' : 'heart-outline'} size={26} color={semantic.social} />}
      </View>
    );
  };
  // The rows with seats, top to bottom (lib/stage-rows layoutRows): the room over each one's faces and its stacking.
  const placed = new Map(layoutRows(s, top).map((p) => [p.row, p]));
  const row = (r: number) => {
    const xs = stage.filter((x) => x.row === r);
    const p = placed.get(r);
    if (!p) return null;
    const over = { zIndex: p.layer };
    const t = xs[0]?.team;
    const band = bands && !!t;
    const above = p.top;
    const line = (
      <View key={r} style={[st.row, { columnGap: micGap }, !band && over]}>
        {xs.map((x, k) => {
          const next = xs[k + 1];
          const linked = paired.has(x.index) && next && s.pairs.some(([a, b]) => a === x.index && b === next.index);
          // Side by side on this row (lib/bond-link rowBeside): where bond lines and a couple's mic link may be drawn.
          const { next: beside, prev: behind } = rowBeside(xs, k, micGap);
          return [
            <View key={x.index}>{x.kind === 'main' ? mainSeat(x, above, beside, behind) : renderSeat(x.index, { ...(x.host && xs.length === 1 ? sizes.host : micSlot), top: above }, beside, behind)}</View>,
            linked ? heart(x.index, next.index) : null,
          ];
        })}
      </View>
    );
    if (!band || !t) return line;
    return (
      <View key={r} style={[st.zone, over, { width: inner, backgroundColor: `${TEAM[t].color}1F`, borderColor: `${TEAM[t].color}88` }]} accessibilityLabel={`${TEAM[t].name} takım bölgesi`}>
        {/* The team's name is drawn over a crown that rises into it. */}
        <View style={{ zIndex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
          <Art name={t === 'red' ? 'pk-kirmizi-takim' : 'pk-mavi-takim'} size={15} />
          <Text style={[st.zoneName, { color: TEAM[t].color }]}>{TEAM[t].name}</Text>
        </View>
        {line}
      </View>
    );
  };

  return <View style={st.wrap}>{[...Array(s.rows).keys()].map(row)}</View>;
}

const st = tonedSheet({
  // Its top padding and the gap between rows are what lib/seat-fit layoutHeight counts.
  wrap: { paddingHorizontal: PAD, paddingTop: STAGE_PAD_TOP, gap: ROW_GAP, alignItems: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: space.sm, rowGap: 10 },
  heart: { width: PAIR_HEART, alignItems: 'center' },
  zone: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 5, gap: 4 },
  // Drawn over a crown that rises into the band's name line: the same shadow as a team PK half's name (pk.tsx).
  zoneName: { fontWeight: '800', fontSize: 12, textAlign: 'center', textShadowColor: 'rgba(0,0,0,0.75)', textShadowRadius: 3 },
});
