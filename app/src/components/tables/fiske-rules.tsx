// How Fiske is played, in pictures: first the hand (slide, pull, let go), then the rules, each beside the piece it is about.
import { Image, StyleSheet, View } from 'react-native';

import { FISKE, GOLD } from '@/components/tables/art';
import { Text } from '@/components/text';

const [LIGHT, DARK, RED] = FISKE.piece;
type Line = { art: 'slide' | 'pull' | 'pieces' | 'red' | 'foul' | 'win'; title: string; text: string };
const HAND: Line[] = [
  { art: 'slide', title: 'Kaydır', text: 'Diski çizgisinin üstünde sağa sola kaydır, istediğin yere koy.' },
  { art: 'pull', title: 'Geri çek ve bırak', text: 'Parmağını vuracağın yönün tersine çek. Ne kadar çekersen o kadar hızlı gider. Vazgeçersen parmağını diske geri getir.' },
];
const RULES: Line[] = [
  { art: 'pieces', title: 'Kendi pulların', text: 'Bir taraf açık, bir taraf koyu pullarla oynar. Kendi pulunu deliğe sokarsan bir daha vurursun, sokamazsan sıra geçer.' },
  { art: 'foul', title: 'Disk deliğe düşerse', text: 'Sıra geçer ve bir pulun ortaya geri döner.' },
  { art: 'red', title: 'Kırmızı pul', text: 'Son puldan önce girmeli. Onu sokunca aynı vuruşta ya da hemen sonrakinde kendi pulunu da sok, yoksa ortaya döner. İki kez döndükten sonra sokanda kalır.' },
  { art: 'win', title: 'Kazanan', text: 'Dokuz pulunu ilk bitiren taraf kazanır. Dört kişide karşılıklı oturanlar eştir.' },
];

export function FiskeRules() {
  return (
    <>
      <Text style={s.head}>Oynama şekli</Text>
      {HAND.map((x) => (
        <Row key={x.art} {...x} />
      ))}
      <Text style={s.head}>Kurallar</Text>
      {RULES.map((x) => (
        <Row key={x.art} {...x} />
      ))}
    </>
  );
}

function Row({ art, title, text }: Line) {
  return (
    <View style={s.row}>
      <View style={s.art}>
        <Art art={art} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.title}>{title}</Text>
        <Text style={s.text}>{text}</Text>
      </View>
    </View>
  );
}

function Art({ art }: Pick<Line, 'art'>) {
  if (art === 'slide')
    return (
      <>
        <View style={s.line} />
        <Image source={FISKE.disk} style={[s.disk, { left: 6, opacity: 0.35 }]} />
        <Image source={FISKE.disk} style={[s.disk, { left: 34 }]} />
      </>
    );
  if (art === 'pull')
    return (
      <>
        <Image source={FISKE.arrow} resizeMode="stretch" style={s.arrow} />
        <Image source={FISKE.disk} style={[s.disk, { left: 6 }]} />
      </>
    );
  if (art === 'pieces')
    return (
      <>
        <Image source={LIGHT} style={[s.piece, { left: 9 }]} />
        <Image source={DARK} style={[s.piece, { left: 35 }]} />
      </>
    );
  if (art === 'red') return <Image source={RED} style={[s.piece, { left: 22 }]} />;
  if (art === 'win')
    return (
      <>
        <View style={[s.hole, { left: 16 }]} />
        <Image source={LIGHT} style={[s.piece, { left: 22, opacity: 0.9 }]} />
      </>
    );
  return (
    <>
      <View style={[s.hole, { left: 16 }]} />
      <Image source={FISKE.disk} style={[s.disk, { left: 21, width: 26, height: 26, top: 9, opacity: 0.75 }]} />
    </>
  );
}

const s = StyleSheet.create({
  head: { marginTop: 4, color: GOLD.base, fontSize: 13, lineHeight: 18, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  art: { width: 68, height: 44, borderRadius: 12, overflow: 'hidden', backgroundColor: '#8A4F1E', borderWidth: 1, borderColor: 'rgba(242,199,110,0.55)' },
  line: { position: 'absolute', left: 8, right: 8, top: 20, height: 2, backgroundColor: 'rgba(255,226,160,0.75)' },
  disk: { position: 'absolute', top: 7, width: 28, height: 28 },
  piece: { position: 'absolute', top: 10, width: 22, height: 22 },
  arrow: { position: 'absolute', left: 24, top: 12, width: 40, height: 18 },
  hole: { position: 'absolute', top: 5, width: 34, height: 34, borderRadius: 17, backgroundColor: '#120807', borderWidth: 1, borderColor: 'rgba(242,199,110,0.6)' },
  title: { color: '#FFF4DC', fontSize: 14, lineHeight: 19, fontWeight: '800' },
  text: { color: 'rgba(255,244,220,0.82)', fontSize: 13, lineHeight: 18 },
});
