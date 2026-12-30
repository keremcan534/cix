import Ionicons from '@expo/vector-icons/Ionicons';
import type { ImagePickerAsset } from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { usePhotoPicker } from '@/components/photo-picker';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/text';
import { Art, type ArtName } from '@/components/Art';
import { interestWords } from '@/components/person-showcase';
import { SignupHeader } from '@/components/signup-header';
import { GradientButton } from '@/components/ui';
import { INTERESTS, ME } from '@/data/mock';
import { showAlert } from '@/lib/alert';
import { contactRefusal, isContactBlocked, refusalTitle } from '@/lib/contact-filter';
import { IS_DEMO } from '@/lib/build';
import { raw, shown } from '@/lib/i18n';
import { liveMode, message, saveProfile } from '@/lib/live';
import { uploadAvatar } from '@/lib/live/profile';
import { cleanInviteCode } from '@/lib/invite-view';
import { enterInviteCode, useRewards } from '@/lib/live/rewards';
import { ageOfBirth, birthError, birthIsoOf, firstSignupProblem, signupStep, welcomeText } from '@/lib/signup';
import { BirthDatePicker, CityPicker } from '@/components/list-picker';
import { GENDER_ART, interestParts } from '@/data/profile-art';
import { pendingInvite } from '@/lib/invite-pending';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';

export default function ProfileSetupScreen() {
  const { updateMe, login } = useApp();
  const { colors, gradient } = useTheme();
  const styles = useStyles();
  const [photo, setPhoto] = useState<string | null>(null);
  // The picked file itself: in live mode it is uploaded once the account is saved (güncelleme 6: it never was, so
  // other people saw a blank face on the mic and in the Balkon).
  const [picked, setPicked] = useState<ImagePickerAsset | null>(null);
  // After Google sign-in: the name Google gave, to keep or change.
  const { ad } = useLocalSearchParams<{ ad?: string }>();
  const [name, setName] = useState(typeof ad === 'string' ? ad.slice(0, 20) : '');
  const [gender, setGender] = useState<'Kadın' | 'Erkek' | null>(null);
  // The birth date as "GG.AA.YYYY", '' until day, month and year are all picked.
  const [birth, setBirth] = useState('');
  const [city, setCity] = useState(raw('İstanbul'));
  const [interests, setInterests] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // Contact details in the name or city (lib/contact-filter): said under the fields, cleared when either changes.
  const [contactError, setContactError] = useState<string | null>(null);
  const editName = (t: string) => {
    setName(t);
    setContactError(null);
  };
  const editCity = (t: string) => {
    setCity(t);
    setContactError(null);
  };

  // Under 18 or an impossible date, said under the fields (lib/signup).
  const ageError = birthError(birth);
  const problem = firstSignupProblem({ name, gender, birth });
  const valid = !problem;
  const live = liveMode();
  const { step, total } = signupStep('profil', live);
  // Live mode: the welcome coins the server gave this account, and whether a friend's invite code can go in now.
  const rewards = useRewards();
  const inviteOpen = live && !!rewards?.invite.on && rewards.invite.canEnter;
  const [inviteCode, setInviteCode] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  // A friend's davet bağlantısı (a link, or Google Play's install referrer) fills the code in (lib/invite-pending).
  useEffect(() => {
    if (!inviteOpen) return;
    let alive = true;
    void pendingInvite().then((p) => alive && p?.kind === 'friend' && setInviteCode((t) => t || p.code));
    return () => {
      alive = false;
    };
  }, [inviteOpen]);

  const picker = usePhotoPicker();
  const pickPhoto = async () => {
    const a = await picker.pick({ allowsEditing: true, aspect: [1, 1], quality: 0.7 });
    if (a) {
      setPhoto(a.uri);
      setPicked(a);
    }
  };

  const toggleInterest = (i: string) =>
    setInterests((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : prev.length < 5 ? [...prev, i] : prev));

  const submit = async () => {
    if (busy) return;
    // Devam is never silent: the first missing or wrong field is named.
    if (problem) return showAlert('Profilini tamamla', problem);
    const refusal = contactRefusal(name.trim(), 'profile.name') ?? contactRefusal(city.trim(), 'profile.city');
    if (refusal) return setContactError(refusal);
    // A friend's code (optional, live): checked before anything is saved, so a typo is fixed here.
    const typed = inviteOpen && inviteCode.trim() ? inviteCode : '';
    const code = typed ? cleanInviteCode(typed) : null;
    if (typed && !code) return setInviteError('Davet kodu SIMI-AB23CD gibi 6 harf ve rakamdan oluşur.');
    updateMe({
      name: name.trim(),
      gender: gender!,
      age: ageOfBirth(birth),
      // The same date the server keeps (set once), so the own profile shows the real birthday (sosyal-8).
      birthDate: birthIsoOf(birth) ?? undefined,
      city: city.trim() || raw('İstanbul'),
      interests,
      bio: interests.length ? interests.join(' ') : 'Yeni buradayım 👋',
      verified: false,
      // Live mode: my photo is the server's (uploaded below), never a file only this phone can open.
      ...(photo && !live ? { avatar: photo } : {}),
    });
    // Live mode: the account is opened on the server now, so other phones see this name, age and city. There is
    // no selfie check behind it yet, so sign-up ends here and nothing claims the person is verified (giris-6).
    if (live) {
      setBusy(true);
      if (code) {
        try {
          // Entering the same code again (after a failed save below) is a replay on the server.
          await enterInviteCode(code);
        } catch (e) {
          setInviteError(message(e));
          setBusy(false);
          return;
        }
      }
      try {
        await saveProfile({ ...ME }, birthIsoOf(birth) ?? undefined);
      } catch (e) {
        // The server's contact note is the whole answer: the connection is fine, the text has to change.
        if (isContactBlocked(e)) setContactError(message(e));
        showAlert(refusalTitle(e, 'Hesap açılamadı'), isContactBlocked(e) ? message(e) : `${message(e)}\n\nİnternet bağlantını kontrol edip tekrar dene.`);
        setBusy(false);
        return;
      }
      // The photo goes up now the account exists (the button stays busy, or a second tap opened it again); if it can't, the account still opens and the person is told.
      if (picked) {
        try {
          updateMe(await uploadAvatar(picked));
        } catch (e) {
          showAlert('Profil fotoğrafın yüklenemedi', `${message(e)}

Profil › Düzenle’den fotoğrafını yeniden ekleyebilirsin.`);
        }
      }
      setBusy(false);
      login();
      const invited = code ? ` Davet kodun kaydedildi: ilk odana girdiğinde ikinize de ${rewards!.invite.coins.toLocaleString('tr-TR')} jeton gelir.` : '';
      showAlert('Hoş geldin! 🎉', welcomeText(true, IS_DEMO, rewards?.welcome.coins ?? 0) + invited);
      return;
    }
    router.push('/giris/dogrulama');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoid style={{ flex: 1 }}>
        <SignupHeader step={step} total={total} title="Profilini oluştur" subtitle="Diğer kullanıcılar seni böyle görecek." />
        <ScrollView contentContainerStyle={{ padding: 20, gap: 22 }} keyboardShouldPersistTaps="handled">
          <Pressable style={{ alignSelf: 'center' }} onPress={pickPhoto}>
            <LinearGradient colors={gradient} style={styles.photoRing}>
              {photo ? (
                <Image source={{ uri: photo }} style={styles.photo} />
              ) : (
                <View style={[styles.photo, styles.photoEmpty]}>
                  <Ionicons name="camera" size={34} color={colors.textDim} />
                </View>
              )}
            </LinearGradient>
            <View style={styles.photoPlus}>
              <Ionicons name="add" size={18} color="#fff" />
            </View>
          </Pressable>

          <Field label="Adın">
            <TextInput value={name} onChangeText={editName} placeholder="Örn. Elif" placeholderTextColor={colors.textDim} style={styles.input} maxLength={20} />
          </Field>

          <Field label="Cinsiyet">
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {(['Kadın', 'Erkek'] as const).map((g) => (
                <Chip key={g} label={shown(g)} art={GENDER_ART[g]} active={gender === g} onPress={() => setGender(g)} grow />
              ))}
            </View>
            {/* Kadın yüz doğrulaması (owners, 30 Nov 2026): said before the choice is made for good. */}
            {gender === 'Kadın' && <Text style={{ color: colors.textDim, fontSize: 12, marginTop: 6 }}>Kadın hesaplar yüz doğrulaması yapar; profil fotoğrafınla eşleşen kısa bir selfie.</Text>}
          </Field>

          {/* Picked from lists, never typed (owners, 4 Dec 2026). */}
          <Field label="Doğum tarihi">
            <BirthDatePicker value={birth} onChange={setBirth} style={styles.input} textStyle={styles.pickText} />
          </Field>
          <Field label="Şehir">
            <CityPicker value={city} onChange={editCity} style={styles.input} textStyle={styles.pickText} />
          </Field>
          {ageError && <Text style={styles.error}>{ageError}</Text>}
          {contactError && (
            <Text style={styles.error} accessibilityRole="alert">
              {contactError}
            </Text>
          )}

          {inviteOpen && (
            <Field label="Davet kodu (isteğe bağlı)">
              <TextInput
                value={inviteCode}
                onChangeText={(t) => {
                  setInviteCode(t.toUpperCase());
                  setInviteError(null);
                }}
                placeholder="SIMI-AB23CD"
                placeholderTextColor={colors.textDim}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={14}
                style={styles.input}
                accessibilityLabel="Davet kodu, isteğe bağlı"
              />
              {inviteError ? (
                <Text style={styles.inviteError} accessibilityRole="alert">
                  {inviteError}
                </Text>
              ) : (
                <Text style={styles.hint}>Seni davet eden arkadaşının kodu; ilk odana girdiğinde ikinize de {rewards!.invite.coins.toLocaleString('tr-TR')} jeton.</Text>
              )}
            </Field>
          )}

          <Field label={`İlgi alanları (${interests.length}/5)`}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {INTERESTS.map((i) => (
                <InterestChip key={i} label={i} active={interests.includes(i)} onPress={() => toggleInterest(i)} />
              ))}
            </View>
          </Field>
        </ScrollView>
        <View style={{ padding: 20, paddingTop: 8 }}>
          <GradientButton title={busy ? 'Hesabın açılıyor…' : 'Devam'} onPress={submit} style={{ opacity: valid && !busy ? 1 : 0.4 }} />
        </View>
      </KeyboardAvoid>
      {picker.sheet}
    </SafeAreaView>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

function Chip({ label, art, active, onPress, grow }: { label: string; art?: ArtName; active: boolean; onPress: () => void; grow?: boolean }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={[styles.chip, art && styles.chipRow, grow && { flex: 1, alignItems: 'center', justifyContent: 'center' }, active && styles.chipActive]}>
      {art && <Art name={art} size={18} />}
      <Text style={[styles.chipText, active && { color: colors.text }]}>{label}</Text>
    </Pressable>
  );
}

/** An interest chip: its 3D picture and name, or the stored emoji label when there is no picture. */
function InterestChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const { art, name } = interestParts(label);
  return <Chip label={art ? shown(name) : interestWords(label)} art={art} active={active} onPress={onPress} />;
}

const useStyles = makeStyles(({ colors, dark, lift }) => ({
  photoRing: { width: 116, height: 116, borderRadius: 58, padding: 3 },
  photo: { flex: 1, borderRadius: 56, borderWidth: 3, borderColor: colors.bg },
  photoEmpty: { backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  photoPlus: { position: 'absolute', right: 4, bottom: 4, backgroundColor: colors.primary, borderRadius: 14, padding: 4, borderWidth: 2, borderColor: colors.bg },
  label: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  input: { backgroundColor: colors.card, borderRadius: 14, color: colors.text, fontSize: 16, paddingHorizontal: 16, paddingVertical: 13, ...lift },
  pickText: { color: colors.text, fontSize: 16 },
  error: { color: colors.red, fontSize: 13, marginTop: -12 },
  inviteError: { color: colors.red, fontSize: 13 },
  hint: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
  // Light: white chips carry a hairline-blue outline so they read on the paper background.
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, backgroundColor: colors.card, borderWidth: 1.5, borderColor: dark ? 'transparent' : colors.border },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipActive: { borderColor: colors.primaryText, backgroundColor: dark ? 'rgba(255,95,162,0.18)' : 'rgba(208,46,120,0.11)' },
  chipText: { color: colors.textDim, fontWeight: '600' },
}));
