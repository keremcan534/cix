// Etkinlik Merkezi's guide (owners, 20 Dec 2026: "etkinlik oluşturacaklar net şekilde anlasın"): the five steps from the
// application to the end, what changes in the room while the event runs (a sample room with numbered parts, then before,
// during and after), and every theme with what it is for. The numbers are the live rules (lib/events guideRules).
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { themeRoomArt } from '@/components/events/event-art';
import { RoomSample, ThemePreview, ThemeThumb } from '@/components/events/event-preview';
import { Text } from '@/components/text';
import type { EventMeta, EventTheme } from '@/lib/api';
import { THEMES, guideRules, lookOf } from '@/lib/events';
import { MotionCover } from '@/lib/motion-scope';
import { makeStyles, useTheme } from '@/theme';

/** Where each numbered part is, as shares of the sample room (components/events/event-preview: 360 × 620). */
const PINS = [
  [0.9, 0.015],
  [0.9, 0.125],
  [-0.03, 0.22],
  [0.17, 0.34],
  [0.66, 0.66],
] as const;
const RATIO = 620 / 360;

export function EventGuide({ meta, onClose }: { meta: EventMeta | null; onClose: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [theme, setTheme] = useState<EventTheme | null>(null);
  const r = guideRules(meta?.rules);
  const inner = Math.min(width, 640) - 32;
  const big = inner * 0.52;
  const reminder = [r.reminders.includes('hour') && '1 saat önce', r.reminders.includes('quarter') && '15 dakika önce', r.reminders.includes('start') && 'başlarken'].filter(Boolean).join(', ');
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <MotionCover>
        <View style={[styles.screen, { paddingTop: insets.top }]}>
          <View style={styles.top}>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Geri" style={styles.icon}>
              <Ionicons name="chevron-back" size={24} color={colors.text} />
            </Pressable>
            <Text style={styles.heading}>Etkinlik nasıl yapılır?</Text>
            <View style={styles.icon} />
          </View>
          <ScrollView contentContainerStyle={{ width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 16, paddingBottom: insets.bottom + 32, gap: 18 }}>
            <View style={styles.hero}>
              <Image source={themeRoomArt('sahne')!} style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} resizeMode="cover" />
              <LinearGradient colors={['rgba(0,0,0,0.1)', 'rgba(0,0,0,0.8)']} style={StyleSheet.absoluteFill} />
              <Text style={styles.heroTitle}>Odanda etkinlik yap</Text>
              <Text style={styles.heroText}>Temayı sen seç, odan etkinlik boyunca baştan sona değişsin.</Text>
            </View>

            <Step n={1} title="Başvur" text={`Başvuruyu oda sahibi ya da odanın Süper Yöneticisi yapar. Odamın Etkinlikleri’nde “Etkinlik Oluştur”a dokun. Ad, tür, tema, gün, saat ve süreyi seç. En erken ${r.lead} dakika sonrası için başvurabilirsin; etkinlik en çok ${r.max} dakika sürer.`}>
              <View style={styles.box}>
                <Text style={styles.small}>Etkinlik adı</Text>
                <View style={styles.fake}>
                  <Text style={styles.fakeText}>Canlı Müzik Gecesi</Text>
                </View>
                <Text style={styles.small}>Tema</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {['sahne', 'pk', 'siir', 'sarki'].map((t, i) => (
                    <View key={t} style={[styles.pickArt, i === 0 && { borderColor: colors.primaryText }]}>
                      <ThemeThumb theme={t} height={64} />
                    </View>
                  ))}
                </View>
              </View>
            </Step>
            <Step n={2} title="Onayı bekle" text="Yönetim başvurunu inceler. Onaylanınca bildirim gelir ve etkinliğin Etkinlik Alanı’nda görünür. Reddedilirse nedeni yazar; düzeltip yeniden gönderirsin." />
            <Step n={3} title="Davet et" text={reminder ? `Etkinliğin sayfasında “Paylaş”a dokun: kendi anında paylaş ya da arkadaşlarına gönder. Yer ayırtana hatırlatma gider: ${reminder}.` : 'Etkinliğin sayfasında “Paylaş”a dokun: kendi anında paylaş ya da arkadaşlarına gönder.'}>
              <View style={[styles.box, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
                <Ionicons name="notifications" size={22} color={colors.gold} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.fakeText}>Canlı Müzik Gecesi</Text>
                  <Text style={styles.small}>15 dakika sonra başlıyor</Text>
                </View>
              </View>
            </Step>
            <Step n={4} title="Başlat" text={`Saatine ${r.early} dakika kala odanı açıp “Başlat”a dokunabilirsin. Saati geldiğinde odada biri varsa kendiliğinden başlar.`}>
              <View style={styles.warn}>
                <Text style={styles.warnTitle}>{`${r.grace} dakikayı geçirme`}</Text>
                <Text style={styles.warnText}>{`Başlangıçtan sonra ${r.grace} dakika içinde başlamayan etkinlik biter. 30 günde ${r.strikes} kez olursa ${r.blockDays} gün başvuru yapamazsın.`}</Text>
              </View>
            </Step>
            <Step n={5} title="Bitir" text="Süre dolunca kendiliğinden biter. Erken bitirmek istersen etkinliğin sayfasında “Etkinliği Bitir”e dokun. Oda kapanırsa etkinlik de biter." />

            <Text style={styles.part}>Etkinlik sırasında neler olur?</Text>
            <View style={{ flexDirection: 'row', gap: 14 }}>
              <View>
                <RoomSample theme="sahne" name="Canlı Müzik Gecesi" width={big} />
                {PINS.map(([x, y], i) => (
                  <View key={i} pointerEvents="none" style={[styles.pin, { left: big * x, top: big * RATIO * y }]}>
                    <Text style={styles.pinText}>{i + 1}</Text>
                  </View>
                ))}
              </View>
              <View style={{ flex: 1, gap: 11 }}>
                <Note n={1} title="Arka plan" text="Oda temanın sahnesine döner." />
                <Note n={2} title="Etkinlik şeridi" text="Etkinliğin adı, geçen süre ve katılan sayısı görünür." />
                <Note n={3} title="Çerçeveler" text="Mikrofondaki herkes temanın çerçevesini takar." />
                <Note n={4} title="Ses dalgası" text="Konuşanın yüzünde temanın ışığı döner." />
                <Note n={5} title="Balonlar" text="Odadaki mesajlar temanın balonuyla yazılır." />
              </View>
            </View>

            <Text style={styles.part}>Bitince her şey eskiye döner</Text>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {(
                [
                  ['Önce', false],
                  ['Sırasında', true],
                  ['Bitince', false],
                ] as const
              ).map(([label, on]) => (
                <View key={label} style={{ alignItems: 'center', gap: 6 }}>
                  <RoomSample theme="sahne" name="Canlı Müzik Gecesi" width={inner * 0.31} on={on} still />
                  <Text style={styles.small}>{label}</Text>
                </View>
              ))}
            </View>
            <Text style={styles.text}>Kimsenin çerçevesi, balonu ya da odanın arka planı silinmez. Etkinlik sürerken yaptığın değişiklik saklanır, etkinlik bitince görünür.</Text>

            <Text style={styles.part}>Temalar</Text>
            <Text style={styles.text}>Temaya dokun, odanda nasıl duracağını gör.</Text>
            <View style={{ gap: 8 }}>
              {(meta?.themes ?? THEMES).map((t) => (
                <Pressable key={t.id} onPress={() => setTheme(t)} style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]} accessibilityRole="button">
                  <ThemeThumb theme={t.id} height={56} width={78} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.rowTitle}>{t.name}</Text>
                    <Text style={styles.small}>{lookOf(t.id).blurb}</Text>
                  </View>
                  <Text style={styles.level}>{t.minLevel > 1 ? `Oda Lv.${t.minLevel}` : 'Her oda'}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          {theme && <ThemePreview theme={theme} onClose={() => setTheme(null)} />}
        </View>
      </MotionCover>
    </Modal>
  );
}

function Step({ n, title, text, children }: { n: number; title: string; text: string; children?: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={styles.no}>
        <Text style={styles.noText}>{n}</Text>
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={styles.stepTitle}>{title}</Text>
        <Text style={styles.text}>{text}</Text>
        {children}
      </View>
    </View>
  );
}

function Note({ n, title, text }: { n: number; title: string; text: string }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 1 }}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        <Text style={styles.noteNo}>{n}.</Text>
        <Text style={[styles.noteTitle, { flex: 1 }]}>{title}</Text>
      </View>
      <Text style={styles.small}>{text}</Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors, semantic }) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, textAlign: 'center', color: colors.text, fontSize: 18, fontWeight: '800' },
  hero: { height: 150, borderRadius: 18, overflow: 'hidden', justifyContent: 'flex-end', padding: 16, gap: 3 },
  heroTitle: { color: '#fff', fontSize: 22, fontWeight: '800' },
  heroText: { color: 'rgba(255,255,255,0.9)', fontSize: 13.5, lineHeight: 18 },
  no: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: semantic.action },
  noText: { color: semantic.actionInk, fontSize: 16, fontWeight: '800' },
  stepTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 4 },
  text: { color: colors.textDim, fontSize: 14, lineHeight: 20 },
  small: { color: colors.textDim, fontSize: 12, lineHeight: 16 },
  box: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 7 },
  fake: { backgroundColor: colors.cardAlt, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  fakeText: { color: colors.text, fontSize: 13.5, fontWeight: '700' },
  pickArt: { flex: 1, borderRadius: 10, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent' },
  warn: { borderRadius: 14, borderWidth: 1, borderColor: colors.gold, padding: 12, gap: 3 },
  warnTitle: { color: colors.gold, fontSize: 14, fontWeight: '800' },
  warnText: { color: colors.text, fontSize: 13, lineHeight: 19 },
  part: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: 8 },
  pin: { position: 'absolute', width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#fff', backgroundColor: semantic.action, alignItems: 'center', justifyContent: 'center' },
  pinText: { color: semantic.actionInk, fontSize: 11, lineHeight: 14, fontWeight: '800' },
  noteTitle: { color: colors.text, fontSize: 13.5, fontWeight: '800' },
  noteNo: { color: colors.primaryText, fontSize: 13.5, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 6, paddingRight: 12 },
  rowTitle: { color: colors.text, fontSize: 14.5, fontWeight: '800' },
  level: { color: colors.primaryText, fontSize: 12, fontWeight: '800' },
}));
