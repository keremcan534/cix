// Çift mikrofon bağlantısı (the owners' relationship spec §21; docs/ILISKI_SISTEMI_PLAN.md, Faz 5): when the two
// partners of a relationship both sit on mics in the same room, a link is drawn between their two seats, in their Kalp
// Seviyesi's look (Lv4 a thin pink line … Lv10 the legendary one; from Lv7 it breathes). The server says which seated
// people are such a couple (both chose "Mikrofon bağlantı efektini göster", Lv4 or more); the line follows the seats'
// real places on the screen (measured as the gift flights are) and leaves with a seat. It is drawn over the stage but
// never catches a tap, nor covers the faces: it stops at each avatar's edge. "Efektleri kapat" hides it; "Animasyonları
// azalt" keeps it still.
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useMemo, useState } from "react";
import { Animated, StyleSheet, View, type HostInstance } from "react-native";

import { Text } from "@/components/text";
import { toLocal, toServer } from "@/lib/live";
import { loadRoomCouples } from "@/lib/live/relationships";
import { useSettings } from "@/store";

type Line = {
  key: string;
  level: number;
  x: number;
  y: number;
  len: number;
  deg: number;
};
/** Each level's colours and thickness (spec §21). */
const LOOK: Record<
  number,
  {
    colors: readonly [string, string, ...string[]];
    h: number;
    mark: string | null;
  }
> = {
  4: { colors: ["#FF8FC0", "#FF5FA2"], h: 2, mark: null },
  5: { colors: ["#FF4F6B", "#C2185B"], h: 3, mark: "💗" },
  6: { colors: ["#BDE8FF", "#FFC4E1", "#BDE8FF"], h: 3, mark: "💎" },
  7: { colors: ["#FFE08A", "#E7A93A", "#FFE08A"], h: 3, mark: "✨" },
  8: { colors: ["#FFFFFF", "#9BD7FF", "#FFFFFF"], h: 3, mark: "💎" },
  9: { colors: ["#FF8FC0", "#FFD36B", "#FF8FC0"], h: 4, mark: "♾️" },
  10: { colors: ["#FFD36B", "#FF4F8B", "#FFD36B"], h: 4, mark: "👑" },
};
const lookOf = (level: number) => LOOK[Math.min(10, Math.max(4, level))];

/** The couples seated now (local ids), read again when the seats change. */
function useSeatedCouples(seats: (string | null)[], real: boolean) {
  const seated = useMemo(() => seats.filter((s): s is string => !!s), [seats]);
  const key = seated.join(",");
  const on = real && seated.length >= 2;
  // The answer is kept with the seats it is for: other seats show nothing until their own answer.
  const [got, setGot] = useState<{
    key: string;
    pairs: { a: string; b: string; level: number }[];
  }>({ key: "", pairs: [] });
  useEffect(() => {
    if (!on) return;
    let alive = true;
    const ids = seated.map((s) => toServer(s)).filter((s): s is string => !!s);
    loadRoomCouples(ids)
      .then(
        (list) =>
          alive &&
          setGot({
            key,
            pairs: list
              .map((p) => ({
                a: toLocal(p.a),
                b: toLocal(p.b),
                level: p.level,
              }))
              .filter((p) => seated.includes(p.a) && seated.includes(p.b)),
          }),
      )
      .catch(() => alive && setGot({ key, pairs: [] }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, on]);
  return on && got.key === key ? got.pairs : NONE;
}
const NONE: { a: string; b: string; level: number }[] = [];

export function CoupleLinks({
  seats,
  views,
  real,
}: {
  seats: (string | null)[];
  views: Map<string, HostInstance>;
  real: boolean;
}) {
  const settings = useSettings();
  const pairs = useSeatedCouples(seats, real);
  const [lines, setLines] = useState<Line[]>([]);
  const [pulse] = useState(() => new Animated.Value(0));
  const calm = settings.reduceMotion;
  // The seats move with the layout (a seat changes, the keyboard, the stage's size): measured again every moment.
  const off = !pairs.length || settings.effectsOff;
  useEffect(() => {
    if (off) return;
    let alive = true;
    const rect = (v: HostInstance) =>
      new Promise<{ x: number; y: number; w: number } | null>((done) =>
        v.measureInWindow((x, y, w) => done(w ? { x, y, w } : null)),
      );
    const measure = async () => {
      const out: Line[] = [];
      for (const p of pairs) {
        const va = views.get(p.a);
        const vb = views.get(p.b);
        if (!va || !vb) continue;
        const [ra, rb] = await Promise.all([rect(va), rect(vb)]);
        if (!ra || !rb) continue;
        const ax = ra.x + ra.w / 2;
        const ay = ra.y + ra.w / 2;
        const bx = rb.x + rb.w / 2;
        const by = rb.y + rb.w / 2;
        const full = Math.hypot(bx - ax, by - ay);
        // From one avatar's edge to the other's: the faces stay clear.
        const len = full - ra.w / 2 - rb.w / 2;
        if (len < 6) continue;
        out.push({
          key: `${p.a}:${p.b}`,
          level: p.level,
          x: (ax + bx) / 2,
          y: (ay + by) / 2,
          len,
          deg: (Math.atan2(by - ay, bx - ax) * 180) / Math.PI,
        });
      }
      if (alive) setLines(out);
    };
    void measure();
    const t = setInterval(() => void measure(), 1500);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pairs, views, off]);
  useEffect(() => {
    if (calm || !lines.some((l) => l.level >= 7)) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1100,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 1100,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [calm, lines, pulse]);
  if (off || !lines.length) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {lines.map((l) => {
        const look = lookOf(l.level);
        const breathe = l.level >= 7 && !calm;
        return (
          <Animated.View
            key={l.key}
            style={[
              s.line,
              {
                left: l.x - l.len / 2,
                top: l.y - 9,
                width: l.len,
                transform: [{ rotate: `${l.deg}deg` }],
              },
              breathe && {
                opacity: pulse.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.75, 1],
                }),
              },
            ]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <LinearGradient
              colors={look.colors}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={{ width: "100%", height: look.h, borderRadius: look.h }}
            />
            {look.mark && (
              <Text
                style={[s.mark, { transform: [{ rotate: `${-l.deg}deg` }] }]}
              >
                {look.mark}
              </Text>
            )}
          </Animated.View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  line: {
    position: "absolute",
    height: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  mark: { position: "absolute", fontSize: 13 },
});
