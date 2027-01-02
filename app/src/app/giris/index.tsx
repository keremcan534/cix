import Ionicons from '@expo/vector-icons/Ionicons';
import { AppleAuthenticationButton, AppleAuthenticationButtonStyle, AppleAuthenticationButtonType } from 'expo-apple-authentication';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { useEffect, useState } from 'react';
import { Image, Platform, Pressable, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { AdConsentBox } from '@/components/ad-consent';
import { GoogleConsentBox } from '@/components/google-consent';
import { useIntroLanding } from '@/components/fx/intro';
import { SCENES } from '@/components/fx/scenes';
import { Backdrop } from '@/components/fx/surface';
import { GradientButton } from '@/components/ui';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';
import { IS_DEMO } from '@/lib/build';
import { openLegal } from '@/lib/legal';
import { showAlert } from '@/lib/alert';
import { pendingDelete } from '@/lib/delete-wait';
import { liveMode, message } from '@/lib/live';
import { ApiError, hasDeviceAccount } from '@/lib/api';
import { appleAvailable } from '@/lib/apple-sign-in';
import { raw } from '@/lib/i18n';
import { googleNeedsApple } from '@/lib/sign-in-rules';
import { forgetEndedSignIn, googleSignInOffered, profileFromServer, signInWithApple, signInWithDevice, signInWithGoogle } from '@/lib/live/account';
import { deviceAccountText } from '@/lib/verify-code';
import { refreshRemoteConfig, useRemoteConfig } from '@/lib/remote-control';

type IconName = keyof typeof Ionicons.glyphMap;
type SignInOption = { key: string; title: string; icon: IconName; onPress: () => void; busy?: boolean };

// The delivered brand mark (two people forming a heart); app icons are generated from the same file.
const LOGO = require('../../../assets/brand/logo.png');

/** Coins given to the demo account on quick login (no real payment). */
const DEMO_TEST_COINS = 1_000_000;

export default function WelcomeScreen() {
  const { updateMe, login, addCoins, coins } = useApp();
  const { colors, semantic, dark } = useTheme();
  const styles = useStyles();
  // A short phone with every sign-in way on: the logo block starts higher and smaller, clear of the first button.
  const short = useWindowDimensions().height < 700;
  // On the first launch the opening's mark flies onto this logo (its name toward the title) as its navy rises off the
  // screen; the logo's load tells it the screen has drawn.
  const { box: landing, onLogo, onTitle, onLogoLoad } = useIntroLanding();
  const demoLogin = () => {
    updateMe({ name: 'Demo', age: 25, birthDate: '2001-03-14', verified: true, bio: raw('🎧 Müzik 🎮 Oyun'), interests: raw(['🎧 Müzik', '🎮 Oyun', '💬 Sohbet']) });
    // Test balance so every paid flow (gifts, store, VIP) can be tried without the payment step.
    // Balance is saved between launches, so only top up to the test amount instead of adding it every login.
    if (coins < DEMO_TEST_COINS) addCoins(DEMO_TEST_COINS - coins, 'Demo test bakiyesi');
    login();
  };

  // Live mode with Google set up: Google's account picker, then a new account goes through the profile screen.
  const [googleBusy, setGoogleBusy] = useState(false);
  const google = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    try {
      const r = await signInWithGoogle();
      if (!r) return;
      updateMe(profileFromServer(r.user));
      if (r.needsProfile) router.push({ pathname: '/giris/profil', params: { ad: r.user.name === 'Yeni üye' ? '' : r.user.name } });
      else login();
    } catch (e) {
      if (pendingDelete()) return router.push('/giris/geri-al');
      showAlert('Google ile giriş yapılamadı', e instanceof ApiError && e.data.code === 'device_has_account' ? deviceAccountText(message(e), e.data.method) : message(e));
    } finally {
      setGoogleBusy(false);
    }
  };

  // iPhone, live mode: Apple's sheet, then the same path as Google (App Store guideline 4.8: offered beside Google).
  const [appleBusy, setAppleBusy] = useState(false);
  const apple = async () => {
    if (appleBusy) return;
    setAppleBusy(true);
    try {
      const r = await signInWithApple();
      if (!r) return;
      updateMe(profileFromServer(r.user));
      if (r.needsProfile) router.push({ pathname: '/giris/profil', params: { ad: r.user.name === 'Yeni üye' ? '' : r.user.name } });
      else login();
    } catch (e) {
      if (pendingDelete()) return router.push('/giris/geri-al');
      showAlert('Apple ile giriş yapılamadı', e instanceof ApiError && e.data.code === 'device_has_account' ? deviceAccountText(message(e), e.data.method) : message(e));
    } finally {
      setAppleBusy(false);
    }
  };
  // Only an iOS build on iOS 13+ has Apple's sheet; asked once.
  const [appleHere, setAppleHere] = useState(false);
  useEffect(() => {
    if (liveMode()) void appleAvailable().then(setAppleHere);
  }, []);

  // Live mode: the server says which ways are on (GET /api/config signIn). An older server sends none: then Google
  // when it is set up here, otherwise this phone's account, as before.
  const { signIn: flags } = useRemoteConfig();
  const [asked, setAsked] = useState(!liveMode());
  useEffect(() => {
    if (asked) return;
    void refreshRemoteConfig().finally(() => setAsked(true));
  }, [asked]);
  const live = liveMode();
  // A server without the switch has no Apple route either: off.
  const appleOn = live && appleHere && !!flags?.apple;
  // App Store guideline 4.8 (Google only beside Apple) binds the App Store build only (lib/sign-in-rules): the iPhone
  // build signed and installed outside the store shows Google alone, while Apple sign-in is off there.
  const googleOn = live && googleSignInOffered() && (flags ? flags.google : true) && (!googleNeedsApple(Platform.OS) || appleOn);
  const emailOn = live && !!flags?.email;
  const phoneOn = live && !!flags?.phone;
  const deviceOn = live && (flags ? flags.dev : asked && !googleOn);

  // This phone's account (test servers): a phone that already has its account (signed out with "Çıkış yap") signs
  // back in to it. One phone holds one account, so "Hesap oluştur" is not offered again there.
  const [hasAccount, setHasAccount] = useState<boolean | null>(null);
  useEffect(() => {
    if (!deviceOn || hasAccount !== null) return;
    hasDeviceAccount().then(setHasAccount, () => setHasAccount(false));
  }, [deviceOn, hasAccount]);
  const [deviceBusy, setDeviceBusy] = useState(false);
  const deviceLogin = async () => {
    if (deviceBusy) return;
    setDeviceBusy(true);
    try {
      const r = await signInWithDevice();
      updateMe(profileFromServer(r.user));
      if (r.needsProfile) router.push({ pathname: '/giris/profil', params: { ad: r.user.name === 'Yeni üye' ? '' : r.user.name } });
      else login();
    } catch (e) {
      showAlert('Giriş yapılamadı', message(e));
    } finally {
      setDeviceBusy(false);
    }
  };

  // Live mode: the first way on is the big button, the others sit under it.
  const options: SignInOption[] = [];
  if (googleOn) options.push({ key: 'google', title: googleBusy ? 'Google ile bağlanılıyor…' : 'Google ile devam et', icon: 'logo-google', onPress: google, busy: googleBusy });
  if (appleOn) options.push({ key: 'apple', title: 'Apple ile devam et', icon: 'logo-apple', onPress: apple, busy: appleBusy });
  if (emailOn) options.push({ key: 'email', title: 'E-posta ile devam et', icon: 'mail', onPress: () => router.push({ pathname: '/giris/telefon', params: { kind: 'email' } }) });
  if (phoneOn) options.push({ key: 'phone', title: 'Telefonla devam et', icon: 'call', onPress: () => router.push({ pathname: '/giris/telefon', params: { kind: 'phone' } }) });
  const deviceAlone = !options.length;
  if (deviceOn && hasAccount) options.push({ key: 'device', title: deviceBusy ? 'Giriş yapılıyor…' : deviceAlone ? 'Giriş yap' : 'Bu telefondaki hesapla giriş yap', icon: 'log-in', onPress: deviceLogin, busy: deviceBusy });
  else if (deviceOn && hasAccount === false) options.push({ key: 'device', title: deviceAlone ? 'Hesap oluştur' : 'Bu telefonla hesap oluştur', icon: 'person-add', onPress: () => void forgetEndedSignIn().then(() => router.push('/giris/profil')) });
  const deciding = live && !options.length && (!asked || (deviceOn && hasAccount === null));
  // The account's password (docs/SIFRE.md), under the ways that also open a new account.
  if (live && flags?.password) options.push({ key: 'password', title: 'Şifreyle giriş', icon: 'lock-closed', onPress: () => router.push('/giris/sifre-giris') });
  const [primary, ...more] = options;

  return (
    <LinearGradient colors={[dark ? '#4A1630' : '#FCE4EE', colors.bg, colors.bg]} style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }}>
        <Backdrop scene={SCENES.login} />
        <View style={styles.hero}>
          <View ref={landing} collapsable={false} style={[styles.center, short && { top: '12%' }]}>
            <Image source={LOGO} onLayout={onLogo} onLoad={onLogoLoad} style={[styles.logoMark, short && { width: 72, height: 72 }]} resizeMode="contain" accessibilityIgnoresInvertColors />
            <Text onLayout={onTitle} style={styles.logo} accessibilityRole="header">
              Similar Club
            </Text>
            <Text style={styles.tagline}>Sana benzeyen insanlarla{'\n'}aynı odada buluş.</Text>
          </View>
        </View>

        <View style={styles.actions}>
          {/* Live mode: the ways the server has on (Google, e-mail, phone; this phone's account on test servers only). */}
          {!live ? (
            <GradientButton title="Telefon numarası ile devam et" icon="call" onPress={() => router.push('/giris/telefon')} />
          ) : deciding ? (
            <View style={styles.placeholder} />
          ) : primary ? (
            <>
              {primary.key === 'apple' ? (
                <AppleButton onPress={primary.onPress} busy={primary.busy} />
              ) : (
                <GradientButton title={primary.title} icon={primary.icon} onPress={primary.onPress} style={primary.busy ? { opacity: 0.6 } : undefined} />
              )}
              {more.map((o) =>
                o.key === 'apple' ? <AppleButton key={o.key} onPress={o.onPress} busy={o.busy} /> : <SocialButton key={o.key} icon={o.icon} title={o.title} onPress={o.onPress} busy={o.busy} />,
              )}
              {primary.key === 'device' && hasAccount && <Text style={styles.terms}>Bu telefondaki hesabınla devam edersin. Bir telefonda tek hesap açılabilir.</Text>}
            </>
          ) : (
            <>
              <Text style={styles.closed}>Giriş şu an kapalı. Biraz sonra tekrar dene.</Text>
              <GradientButton title="Tekrar dene" icon="refresh" onPress={() => void refreshRemoteConfig(true)} />
            </>
          )}
          {!liveMode() && <SocialButton icon="logo-google" title="Google ile devam et" />}
          {!liveMode() && <SocialButton icon="logo-apple" title="Apple ile devam et" />}
          {IS_DEMO && !liveMode() && (
            <Pressable onPress={demoLogin} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 4 }}>
              <Ionicons name="flash" size={14} color={semantic.tonalText} />
              <Text style={styles.link}>Demo hesabıyla hızlı giriş</Text>
            </Pressable>
          )}
          <AdConsentBox />
          <GoogleConsentBox />
          <Text style={styles.terms}>
            Devam ederek{' '}
            <Text style={styles.link} onPress={() => openLegal('terms')} accessibilityRole="link">
              Kullanım Koşulları
            </Text>{' '}
            ve{' '}
            <Text style={styles.link} onPress={() => openLegal('privacy')} accessibilityRole="link">
              Gizlilik Politikası
            </Text>
            &apos;nı kabul etmiş olursun. 18 yaşından büyük olmalısın.
          </Text>
        </View>
      </SafeAreaView>
    </LinearGradient>
  );
}

/**
 * Apple's own button (Apple's rules: its title, logo and colours, not ours), the same height and roundness as the
 * other ways in. It says "Apple ile devam et" in the phone's language.
 */
function AppleButton({ onPress, busy }: { onPress: () => void; busy?: boolean }) {
  const { dark } = useTheme();
  const styles = useStyles();
  return (
    <AppleAuthenticationButton
      buttonType={AppleAuthenticationButtonType.CONTINUE}
      buttonStyle={dark ? AppleAuthenticationButtonStyle.WHITE : AppleAuthenticationButtonStyle.BLACK}
      cornerRadius={24}
      onPress={busy ? () => {} : onPress}
      style={[styles.apple, busy && { opacity: 0.6 }]}
    />
  );
}

function SocialButton({ icon, title, onPress, busy }: { icon: IconName; title: string; onPress?: () => void; busy?: boolean }) {
  // Prototype (no onPress): social sign-in skips phone verification and goes straight to profile setup.
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      style={({ pressed }) => [styles.social, (pressed || busy) && { opacity: busy ? 0.6 : 0.8 }]}
      onPress={onPress ?? (() => router.push('/giris/profil'))}
      accessibilityRole="button"
    >
      <Ionicons name={icon} size={20} color={colors.text} />
      <Text style={styles.socialText}>{title}</Text>
    </Pressable>
  );
}

// The light scheme lays the photo under a paper veil, so the hero text turns navy (with a paper halo instead of a shadow).
const useStyles = makeStyles(({ colors, semantic, dark, lift }) => ({
  hero: { flex: 1 },
  center: { position: 'absolute', top: '22%', left: 0, right: 0, alignItems: 'center', gap: 12 },
  logoMark: { width: 96, height: 96 },
  logo: { color: colors.text, fontSize: 38, fontWeight: '900', letterSpacing: -1 },
  // White with a soft shadow: the hero photo behind it is a bright sky.
  tagline: { color: colors.text, fontSize: 16, fontWeight: '600', textAlign: 'center', lineHeight: 23, textShadowColor: dark ? 'rgba(22,14,18,0.85)' : 'rgba(251,244,247,0.9)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
  actions: { paddingHorizontal: 20, paddingBottom: 16, gap: 12 },
  placeholder: { height: 52 },
  social: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    ...(dark ? null : { boxShadow: lift.boxShadow }),
  },
  socialText: { color: colors.text, fontWeight: '600', fontSize: 15 },
  apple: { width: '100%', height: 48 },
  terms: { color: colors.textDim, fontSize: 12, textAlign: 'center', lineHeight: 16, marginTop: 4 },
  closed: { color: colors.text, fontSize: 14, fontWeight: '600', textAlign: 'center', lineHeight: 20 },
  link: { color: semantic.tonalText, fontWeight: '600' },
}));
