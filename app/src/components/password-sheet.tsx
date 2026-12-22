// Ayarlar → Şifre: the account's first password, or a new one with the current one (POST /api/me/password). Without the
// current one the server wants a sign-in made in the last minutes (reauth_required): the sheet then says how.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { PasswordField, type PasswordInput } from '@/components/password-field';
import { Text } from '@/components/text';
import { Button, TextLink } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { errorHaptic, successHaptic } from '@/lib/haptics';
import { message } from '@/lib/live';
import { savePassword } from '@/lib/live/account';
import { newPasswordProblem } from '@/lib/password-rules';
import { useApp } from '@/store';
import { SCRIM, makeStyles, useTheme } from '@/theme';

type Props = { open: boolean; onClose: () => void; /** Signs out, so the person can sign in again. */ onSignOut: () => void };

/** Each opening starts empty (key); the last one stays drawn while the sheet slides away. */
export function PasswordSheet({ open, onClose, onSignOut }: Props) {
  const [n, setN] = useState(0);
  const [prev, setPrev] = useState(open);
  if (open !== prev) {
    setPrev(open);
    if (open) setN(n + 1);
  }
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      {n > 0 && <SheetBody key={n} onClose={onClose} onSignOut={onSignOut} />}
    </Modal>
  );
}

type Field = 'current' | 'password' | 'again';

function SheetBody({ onClose, onSignOut }: Omit<Props, 'open'>) {
  const { hasPassword, phoneVerified, hasIdentity } = useApp();
  const { colors, semantic } = useTheme();
  const s = useStyles();
  const paddingBottom = Math.max(28, useSafeAreaInsets().bottom + 8);
  // As it was when the sheet opened: a success updates the store while the result still shows.
  const [changing] = useState(hasPassword);
  const [step, setStep] = useState<'form' | 'done' | 'again-in'>('form');
  // "Hatırlamıyorum": sent without the current one.
  const [forgot, setForgot] = useState(false);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState<{ field: Field | null; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const newBox = useRef<PasswordInput>(null);
  const againBox = useRef<PasswordInput>(null);
  const askCurrent = changing && !forgot;
  const of = (f: Field) => (problem?.field === f ? problem.text : null);
  const edit = (set: (t: string) => void) => (t: string) => {
    set(t);
    setProblem(null);
  };

  const submit = async () => {
    if (busy) return;
    const p = askCurrent && !current ? { field: 'current' as const, text: 'Şu anki şifreni yaz.' } : newPasswordProblem(password, again);
    if (p) {
      errorHaptic();
      return setProblem(p);
    }
    setBusy(true);
    setProblem(null);
    try {
      await savePassword(password, askCurrent ? current : undefined);
      successHaptic();
      setStep('done');
    } catch (e) {
      errorHaptic();
      const code = e instanceof ApiError ? e.data.code : null;
      if (code === 'reauth_required') setStep('again-in');
      else setProblem({ field: code === 'wrong_password' ? 'current' : code === 'weak_password' ? 'password' : null, text: message(e) });
    } finally {
      setBusy(false);
    }
  };

  const title = changing ? 'Şifreni değiştir' : 'Şifre belirle';
  let content;
  if (step === 'form') {
    content = (
      <>
        <Text style={s.sub}>{changing ? 'Değişince diğer cihazlardaki oturumların kapanır.' : 'SMS beklemeden, ID’n ya da telefon numaran ve bu şifreyle girersin.'}</Text>
        {askCurrent && <PasswordField onSheet label="Şu anki şifre" value={current} onChange={edit(setCurrent)} autoFocus error={of('current')} onSubmit={() => newBox.current?.focus()} />}
        <PasswordField ref={newBox} key={askCurrent ? 'new' : 'new-first'} onSheet label="Yeni şifre" value={password} onChange={edit(setPassword)} fresh autoFocus={!askCurrent} error={of('password')} onSubmit={() => againBox.current?.focus()} />
        <PasswordField ref={againBox} onSheet label="Yeni şifre (tekrar)" value={again} onChange={edit(setAgain)} fresh last error={of('again')} onSubmit={() => void submit()} />
        {problem && !problem.field ? <Text style={s.error}>{problem.text}</Text> : <Text style={s.fine}>En az 8 karakter olsun, içinde harf olsun. Adını, doğum tarihini ya da ID’ni kullanma.</Text>}
        <Button title={busy ? 'Kaydediliyor…' : 'Şifreyi kaydet'} disabled={busy || !password || !again} onPress={() => void submit()} />
        {askCurrent && (
          <View style={s.center}>
            <TextLink
              title="Şu anki şifremi hatırlamıyorum"
              color={colors.textDim}
              onPress={() => {
                setForgot(true);
                setProblem(null);
              }}
              center
            />
          </View>
        )}
      </>
    );
  } else {
    const done = step === 'done';
    content = (
      <>
        <View style={s.hero}>
          <View style={[s.heroIcon, { backgroundColor: `${done ? semantic.successText : semantic.actionText}1F` }]}>
            <Ionicons name={done ? 'checkmark' : 'lock-closed'} size={30} color={done ? semantic.successText : semantic.actionText} />
          </View>
          <Text style={s.heroTitle}>{done ? (changing ? 'Şifren değişti' : 'Şifren hazır') : 'Önce yeniden giriş yap'}</Text>
          <Text style={s.heroBody}>
            {done
              ? changing
                ? 'Artık yeni şifrenle gireceksin. Diğer cihazlardaki oturumların kapatıldı.'
                : 'Giriş ekranında “Şifreyle giriş”e dokunup ID’n ya da telefon numaran ve şifrenle girebilirsin.'
              : phoneVerified && !hasIdentity
                ? changing
                  ? 'Hesabını korumak için: çıkış yap, giriş ekranında “Şifreyle giriş”, sonra “Şifremi unuttum”a dokun. SMS koduyla yeni şifreni belirlersin.'
                  : 'Hesabını korumak için: çıkış yap, telefon numaranla yeniden gir. Girince şifreni belirlersin.'
                : 'Hesabını korumak için: çıkış yap, Google, Apple ya da e-postayla yeniden gir ve 10 dakika içinde buradan şifreni belirle.'}
          </Text>
        </View>
        {done ? (
          <Button title="Tamam" onPress={onClose} />
        ) : (
          <>
            <Button title="Çıkış yap" onPress={onSignOut} />
            <Button title="Vazgeç" variant="ghost" onPress={onClose} />
          </>
        )}
      </>
    );
  }

  return (
    <KeyboardAvoid style={{ flex: 1 }}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Kapat" />
      <View style={[s.sheet, { paddingBottom }]}>
        <View style={s.handle} />
        <View style={s.head}>
          <Text style={s.title}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={10} style={s.closeBtn} accessibilityLabel="Kapat">
            <Ionicons name="close" size={18} color={colors.textDim} />
          </Pressable>
        </View>
        {/* Three boxes and the keyboard don't fit a small phone: what is under the title scrolls. */}
        <ScrollView style={s.scroll} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {content}
        </ScrollView>
      </View>
    </KeyboardAvoid>
  );
}

const useStyles = makeStyles(({ colors, semantic, ink, dark }) => ({
  backdrop: { flexGrow: 1, flexShrink: 0, flexBasis: 24, backgroundColor: SCRIM },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 8,
    gap: 12,
    flexShrink: 1,
    borderTopWidth: 1,
    borderColor: ink(0.12),
    boxShadow: dark ? '0 -10px 30px rgba(0,0,0,0.45)' : '0 -1px 2px rgba(64,20,40,0.05), 0 -10px 30px rgba(64,20,40,0.12)',
  },
  scroll: { flexGrow: 0 },
  body: { gap: 12, paddingTop: 4 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  title: { color: colors.text, fontSize: 20, fontWeight: '800' },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.cardAlt, alignItems: 'center', justifyContent: 'center' },
  sub: { color: colors.textDim, fontSize: 13, lineHeight: 19, marginTop: -4 },
  fine: { color: colors.textDim, fontSize: 12, lineHeight: 17, marginLeft: 4 },
  error: { color: semantic.danger, fontSize: 13, lineHeight: 18, marginLeft: 4 },
  center: { alignItems: 'center' },
  hero: { alignItems: 'center', gap: 10, paddingVertical: 8 },
  heroIcon: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  heroBody: { color: colors.textDim, fontSize: 14, lineHeight: 20, textAlign: 'center', paddingHorizontal: 8 },
}));
