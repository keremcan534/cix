// Kalp Seviyesi kutlaması (spec §10; docs/ILISKI_SISTEMI_PLAN.md, Faz 2): when our relationship reaches a new level,
// each phone plays it once, wherever the app is open: the old heart turns into the new one, "Tebrikler! Birlikte …
// seviyesine ulaştınız." and the rights it opened. Several levels at once are one celebration (the server sends the
// last level and every right in between). It comes from the live line the moment the server applies the points, and
// from /me when the app starts or comes back (a level reached while the phone was off); the server remembers what
// each phone played (POST /api/relationships/celebrated), so it never plays twice, on this phone or after a reinstall.
// It waits while a call is open. With "Animasyonları azalt" or "Efektleri kapat" the hearts stand still.
import { LinearGradient } from 'expo-linear-gradient';
import { usePathname } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, Modal, Pressable, StyleSheet, View } from 'react-native';

import { KalpHeart } from '@/components/kalp-heart';
import { Text } from '@/components/text';
import { Avatar } from '@/components/ui';
import { onLine } from '@/lib/live/live-line';
import { liveRelationshipFor, loadRelationshipMe, markCelebrated } from '@/lib/live/relationships';
import type { Celebrate, RelPerson } from '@/lib/relationship-view';
import { useApp, useSettings } from '@/store';
import { SCRIM } from '@/theme';

type Show = Celebrate & { id: number; partner: RelPerson };
/** Screens it waits on: a call is never covered. */
const HOLD = ['/arama', '/tanis'];

export function RelationshipCelebration() {
  const on = liveRelationshipFor('me');
  const [show, setShow] = useState<Show | null>(null);
  const played = useRef(new Set<string>());
  const busy = useRef(false);
  const lastCheck = useRef(0);
  // Coming back to the app reads again only for someone in a relationship (a level-up needs one; a new one starts at Lv1).
  const inRelationship = useRef(true);

  const check = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    lastCheck.current = Date.now();
    try {
      const d = await loadRelationshipMe();
      const r = d.relationship;
      inRelationship.current = !!r;
      if (r?.celebrate && !played.current.has(`${r.id}:${r.celebrate.to}`)) setShow((s) => s ?? { ...r.celebrate!, id: r.id, partner: r.partner });
    } catch {
      // A failed read waits for the next event or start.
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    if (!on) return;
    // At start, after the first screen has drawn; then on the line's level events and when the app comes back.
    const first = setTimeout(() => void check(), 2500);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = onLine((e) => {
      if (e.type !== 'relationship' || e.event !== 'level') return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void check(), 600);
    });
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && inRelationship.current && Date.now() - lastCheck.current > 60_000) void check();
    });
    return () => {
      clearTimeout(first);
      if (timer) clearTimeout(timer);
      off();
      sub.remove();
    };
  }, [on, check]);

  const path = usePathname();
  if (!on || !show || HOLD.some((p) => path.startsWith(p))) return null;
  const done = (open: boolean) => {
    played.current.add(`${show.id}:${show.to}`);
    void markCelebrated(show.id, show.to);
    setShow(null);
    if (open) router.push('/iliski');
  };
  return <Celebration show={show} onDone={done} />;
}

function Celebration({ show, onDone }: { show: Show; onDone: (open: boolean) => void }) {
  const { me } = useApp();
  const settings = useSettings();
  const calm = settings.reduceMotion || settings.effectsOff;
  const [grow] = useState(() => new Animated.Value(calm ? 1 : 0));
  const [fade] = useState(() => new Animated.Value(calm ? 0 : 1));
  const [rise] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (calm) return;
    // The old heart fades as the new one grows in; small hearts rise around it.
    const a = Animated.sequence([
      Animated.delay(450),
      Animated.parallel([
        Animated.timing(fade, { toValue: 0, duration: 420, useNativeDriver: true }),
        Animated.spring(grow, { toValue: 1, friction: 5, tension: 70, useNativeDriver: true }),
        Animated.timing(rise, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ]),
    ]);
    a.start();
    return () => a.stop();
  }, [calm, grow, fade, rise]);
  const many = show.to - show.from > 1;
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={() => onDone(false)}>
      <View style={s.backdrop} accessibilityViewIsModal>
        <LinearGradient colors={['#B0106E', '#62104A', '#2E0B24']} start={{ x: 0, y: 0 }} end={{ x: 0.5, y: 1 }} style={s.card}>
          <Text style={s.kicker}>{many ? `Lv.${show.from} → Lv.${show.to}` : `Kalp Seviyesi ${show.to}`}</Text>
          <View style={s.stage}>
            <Avatar uri={me.avatar ?? undefined} size={54} name={me.name} />
            <View style={s.hearts}>
              {!calm &&
                [0, 1, 2, 3, 4, 5].map((i) => (
                  <Animated.Text
                    key={i}
                    style={[
                      s.spark,
                      { left: 18 + i * 22 },
                      {
                        opacity: rise.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 0] }),
                        transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [20, -70 - (i % 3) * 18] }) }],
                      },
                    ]}
                  >
                    {i % 2 ? '💗' : '✨'}
                  </Animated.Text>
                ))}
              {!calm && (
                <Animated.View style={[StyleSheet.absoluteFill, s.center, { opacity: fade }]}>
                  <KalpHeart level={Math.max(1, show.from)} size={120} still />
                </Animated.View>
              )}
              <Animated.View style={{ opacity: grow, transform: [{ scale: grow.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }}>
                <KalpHeart level={show.to} size={150} />
              </Animated.View>
            </View>
            <Avatar uri={show.partner.avatarUrl ?? undefined} size={54} name={show.partner.name} />
          </View>
          <Text style={s.big}>Tebrikler!</Text>
          <Text style={s.line} accessibilityLiveRegion="polite">
            {show.partner.name} ile birlikte <Text style={s.title}>{show.title}</Text> seviyesine ulaştınız.
          </Text>
          {show.opened.length > 0 && (
            <View style={s.opened}>
              <Text style={s.openedHead}>Açılan ayrıcalıklar</Text>
              {show.opened.map((p) => (
                <Text key={p.key} style={[s.right, !p.ready && { opacity: 0.7 }]}>
                  {p.ready ? '✓' : '•'} {p.label}
                  {p.ready ? '' : ' (yakında)'}
                </Text>
              ))}
            </View>
          )}
          <Pressable onPress={() => onDone(false)} style={({ pressed }) => [s.primary, pressed && { opacity: 0.85 }]} accessibilityRole="button">
            <Text style={s.primaryText}>Harika!</Text>
          </Pressable>
          <Pressable onPress={() => onDone(true)} hitSlop={8} accessibilityRole="button">
            <Text style={s.link}>İlişki Merkezi’ni aç</Text>
          </Pressable>
        </LinearGradient>
      </View>
    </Modal>
  );
}

// Dark in both schemes: a moment over whatever screen is open. Like every popup, the screen behind stays clear (theme
// SCRIM): the card carries its own rim and shadow.
const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: SCRIM, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 380, borderRadius: 28, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 16, alignItems: 'center', gap: 8, borderWidth: 1, borderColor: 'rgba(255,143,192,0.45)', boxShadow: '0 18px 48px rgba(20,0,12,0.55), 0 0 0 1px rgba(255,95,162,0.25)' },
  kicker: { color: '#FFD3E8', fontWeight: '800', fontSize: 13, letterSpacing: 0.4 },
  stage: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, marginVertical: 4 },
  hearts: { width: 170, height: 170, alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', justifyContent: 'center' },
  spark: { position: 'absolute', bottom: 30, fontSize: 18 },
  big: { color: '#FFFFFF', fontSize: 26, fontWeight: '900' },
  line: { color: '#F7D9E8', fontSize: 15, lineHeight: 21, textAlign: 'center' },
  title: { color: '#FFFFFF', fontWeight: '900' },
  opened: { alignSelf: 'stretch', backgroundColor: 'rgba(0,0,0,0.22)', borderRadius: 16, padding: 12, gap: 4, marginTop: 4 },
  openedHead: { color: '#FFD3E8', fontWeight: '800', fontSize: 12.5 },
  right: { color: '#FFFFFF', fontSize: 13.5, lineHeight: 19 },
  primary: { alignSelf: 'stretch', backgroundColor: '#FF5FA2', borderRadius: 999, paddingVertical: 13, alignItems: 'center', marginTop: 8 },
  primaryText: { color: '#2A0A18', fontWeight: '900', fontSize: 16 },
  link: { color: '#FFD3E8', fontWeight: '700', fontSize: 13.5, paddingVertical: 6 },
});
