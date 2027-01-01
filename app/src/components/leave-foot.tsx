// Yayıncı Merkezi's last line for a woman who streams for an agency (owners, 2 Jan 2027: "gözlerine sokmayalım,
// altlara bir yere ekle"): her way to ask to leave, as small dim words under everything else. The agency's own screens
// stay closed to her (lib/me-view agencyScreensHidden), and that was the only place with this button. The steps are
// the ones of components/agency-net-hub (useLeave); the server decides everything.
import { Pressable, View } from 'react-native';

import { useAsk } from '@/components/agency-net';
import { useLeave } from '@/components/agency-net-hub';
import { Text } from '@/components/text';
import { demoMe } from '@/data/agency-net-demo';
import { agencyNet, fmtDate, fmtDateTime, useNet, type Me } from '@/lib/agency-net';
import { feeText, leaveStep, shortBy } from '@/lib/agency-leave-view';
import { showAlert } from '@/lib/alert';
import { useApp } from '@/store';
import { makeStyles } from '@/theme';

/** `onLeft`: her agency may have changed (she paid and left), so the screen above reads it again. */
export function LeaveFoot({ onLeft }: { onLeft: () => void }) {
  const { me } = useApp();
  const q = useNet<Me>(me.name, agencyNet.me, demoMe);
  const [askNode, askFor] = useAsk();
  const s = q.data?.streamer;
  // Only while the centre keeps this way open, and only for a member.
  if (!q.data?.membership || s?.leaveEnabled !== true) return null;
  return (
    <>
      <Lines demo={q.demo} askFor={askFor} reload={() => (q.reload(), onLeft())} decisionDays={s.leaveDecisionDays ?? 7} pickDays={s.pickDays} />
      {askNode}
    </>
  );
}

function Lines(p: Parameters<typeof useLeave>[0]) {
  const styles = useStyles();
  const { state, ask, withdraw, pay } = useLeave(p);
  // Nothing while it is read or when the read fails: this line is never in the way of the earnings above.
  if (!state) return null;
  const { leave, withdrawable, nextAt } = state;
  const step = leaveStep(leave);
  if (!leave || step === 'ask')
    return (
      <View style={styles.foot}>
        <Link
          title="Ajanstan ayrıl"
          onPress={() => (nextAt ? showAlert('Ajanstan ayrıl', `Yeni bir ayrılma talebini ${fmtDateTime(nextAt)} tarihinden sonra açabilirsin.`) : void ask())}
        />
      </View>
    );
  if (step === 'waiting')
    return (
      <View style={styles.foot}>
        <Text style={styles.line}>{fmtDate(leave.createdAt)} tarihinde ayrılma talebi gönderdin. Ajans cevap vermezse {p.decisionDays} gün sonra ücretsiz ayrılırsın.</Text>
        <Link title="Talebi geri çek" onPress={() => withdraw(leave)} />
      </View>
    );
  const fee = leave.fee ?? 0;
  const lack = shortBy(fee, withdrawable);
  return (
    <View style={styles.foot}>
      <Text style={styles.line}>Ajansın ayrılma ücreti yazdı: {feeText(fee)}. Ödeyene kadar ajansındasın.</Text>
      {lack > 0 && <Text style={styles.line}>Bakiye yetersiz: {lack.toLocaleString('tr-TR')} elmas daha gerekli.</Text>}
      <View style={styles.links}>
        {lack === 0 && <Link title="Öde ve ayrıl" onPress={() => pay(leave)} />}
        <Link title="Talebi geri çek" onPress={() => withdraw(leave)} />
      </View>
    </View>
  );
}

function Link({ title, onPress }: { title: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} hitSlop={{ top: 12, bottom: 12, left: 10, right: 10 }} accessibilityRole="button">
      <Text style={styles.link}>{title}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  foot: { alignItems: 'center', gap: 8, paddingTop: 6, paddingHorizontal: 12 },
  line: { color: colors.textDim, fontSize: 12, lineHeight: 17, textAlign: 'center' },
  links: { flexDirection: 'row', gap: 24 },
  link: { color: colors.textDim, fontSize: 12.5, textDecorationLine: 'underline' },
}));
