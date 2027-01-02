import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SwipeRow } from '@/components/swipe-row';
import { Text } from '@/components/text';
import { ChoiceChips, ListBlock, ListGroup, ListRow, ListSwitch } from '@/components/list';
import { AdConsentSwitch } from '@/components/ad-consent';
import { GoogleConsentSwitch } from '@/components/google-consent';
import { useBeautyOffered } from '@/components/beauty/gate';
import { BeautyStudio } from '@/components/beauty/studio';
import { CallQualityChips, useQualityNote } from '@/components/call-quality-sheet';
import { LicensesSheet } from '@/components/licenses-sheet';
import { Avatar, Header } from '@/components/ui';
import { userById } from '@/data/mock';
import { GATES } from '@/data/status';
import { confirmLogout, showAlert } from '@/lib/alert';
import { useApp, type NotifyType, type Settings } from '@/store';
import { makeStyles, useTheme, type Appearance } from '@/theme';
import { IS_DEMO } from '@/lib/build';
import { LANGS } from '@/lib/i18n-core';
import { chooseLang, langChoice, type LangChoice } from '@/lib/language';
import { openLegal } from '@/lib/legal';
import { liveMode } from '@/lib/live';
import { confirmDeleteLiveAccount, liveSignOut } from '@/lib/live/account';
import { briefSeconds } from '@/lib/live/marks-live';
import { useLivePrivacy, usePerkChoice, usePrivacyPerks, usePrivacySetter, type PrivacyKey } from '@/lib/live/privacy';
import { privacyShown, type OnChoice } from '@/lib/privacy-perks';
import { useEventReminderSetting } from '@/lib/live/event-reminders';
import { useNotifySetter } from '@/lib/live/notify-prefs';
import { SNOOZE_HOURS, type NotifySwitch } from '@/lib/notify-prefs';
import { type CodeKind } from '@/lib/live/account';
import { useHiddenDistance } from '@/lib/live/nearby';
import { isOff } from '@/lib/remote-config';
import { useRemoteConfig } from '@/lib/remote-control';
import { installUpdate, useInstallState } from '@/lib/app-install';
import { useAppUpdate, versionLabel } from '@/lib/app-update';
import { raw } from '@/lib/i18n';
import { APP_VERSION } from '@/lib/reporting';
import { formatPhone } from '@/lib/verify-code';
import { BUBBLE_ROW, bubbleSupported, setBubbleOn, useBubblePref } from '@/lib/room-bubble';
import { PasswordSheet } from '@/components/password-sheet';
import { VerifiedPill, VerifySheet } from '@/components/verify-sheet';

type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
type IconName = keyof typeof Ionicons.glyphMap;

/** A settings switch bound to one boolean in the store. */
function Toggle({ k, ...row }: { k: BoolKey; title: string; subtitle?: string; icon?: IconName; disabled?: boolean }) {
  const { settings, setSetting } = useApp();
  return <ListSwitch {...row} value={settings[k]} onChange={(v) => setSetting(k, v)} />;
}

/** A Gizlilik switch: in a live build kept on the server, which enforces it (lib/live/privacy). */
function PrivacyToggle({ k, invert, ...row }: { k: BoolKey & PrivacyKey; title: string; subtitle?: string; icon?: IconName; /** On means the setting is off ("… bırakılmasın"). */ invert?: boolean }) {
  const { settings } = useApp();
  const setPrivacy = usePrivacySetter();
  return <ListSwitch {...row} value={invert ? !settings[k] : settings[k]} onChange={(v) => setPrivacy(k, invert ? !v : v)} />;
}

/**
 * A VIP ayrıcalıklarım switch (owners, 16 Dec 2026): a right that works on its own, on at first; without the right it
 * shows locked with where it opens (the server's Seviye ayarları), never on.
 */
function PerkToggle({ k, title, subtitle, icon }: { k: OnChoice; title: string; subtitle: string; icon: IconName }) {
  const c = usePerkChoice(k);
  if (!c.shown) return null;
  return <ListSwitch icon={icon} title={title} subtitle={c.open ? subtitle : `${subtitle}\n🔒 ${c.lock}`} value={c.value} disabled={!c.open} onChange={c.set} />;
}

// Each switch is a push category on the server in a live build (server/api/notify-prefs.mjs PUSH_CATEGORY; lib/live/
// notify-prefs): live is a followed room opening, invite room, PK and family invites, agency the assistant notices.
// Hayran kulübü is gone: no notice of that kind exists. An older phone's saved choice for it is simply not shown.
const NOTIFY_ROWS: [NotifyType, string, IconName, string?][] = [
  ['live', 'Takip ettiğin odalar açılınca', 'radio-outline'],
  ['invite', 'Davetler', 'mail-outline', 'Oda, PK ve aile davetleri'],
  // Etkinlik Merkezi: 1 hour and 15 minutes before and at the start of events I have a place at (server-kept in a live build).
  ['event', 'Etkinlik hatırlatmaları', 'calendar-outline', 'Yer ayırttığın etkinlikler başlamadan ve başlarken'],
  ['agency', 'Ajans bildirimleri', 'business-outline', 'Ajans sohbetinde senden bahsedilmesi, asistanlık teklifleri ve pay değişiklikleri'],
  ['payment', 'Ödeme ve hak ediş', 'card-outline'],
  ['system', 'Hesap, güvenlik ve aramalar', 'settings-outline'],
];
const LOCKED_NOTIFY: NotifyType[] = ['payment', 'system'];
/** The server's switch of each row that has one (lib/notify-prefs). */
const SWITCH_OF: Partial<Record<NotifyType, Exclude<NotifySwitch, 'social'>>> = { live: 'live', invite: 'invites', agency: 'agency' };

// The privacy setting a live build does not offer, with the store's default: no live room has invisible entry, so the
// switch would do nothing there. One changed on this phone before still acts on this phone, so a live build offers to
// put it back. The other
// privacy and contact choices are kept and enforced on the server (lib/live/privacy).
const PRIVACY_DEFAULTS: Pick<Settings, 'invisibleEntry'> = {
  invisibleEntry: false,
};
const PRIVACY_KEYS = Object.keys(PRIVACY_DEFAULTS) as (keyof typeof PRIVACY_DEFAULTS)[];
const nowMs = () => Date.now();


const APPEARANCE: [Appearance, string, IconName][] = [
  ['system', 'Sistem', 'phone-portrait-outline'],
  ['light', 'Açık', 'sunny-outline'],
  ['dark', 'Koyu', 'moon-outline'],
];

/** Each language by its own name, whatever the app's language is; the first is the country's (lib/i18n-core langOf). */
const LANGUAGES: [LangChoice, string][] = [['phone', 'Otomatik'], ...LANGS.map((l): [LangChoice, string] => [l.code, l.name])];

/** Dil: the choice is kept on the phone and the app starts again in it (lib/language). */
function LanguagePicker() {
  const [choice, setChoice] = useState(langChoice);
  return (
    <ListBlock title="Dil">
      <ChoiceChips value={choice} options={LANGUAGES} onChange={(v) => v !== choice && chooseLang(v, () => setChoice(v))} />
    </ListBlock>
  );
}

/** Sistem / Açık / Koyu: the app's color scheme. */
function AppearancePicker() {
  const { settings, setSetting } = useApp();
  const t = useTheme();
  return (
    <ListBlock title="Tema">
      <ChoiceChips
        value={settings.appearance}
        options={APPEARANCE.map(([v, label, icon]) => [v, label, <Ionicons key={v} name={icon} size={14} color={settings.appearance === v ? t.colors.text : t.colors.textDim} />])}
        onChange={(v) => setSetting('appearance', v)}
      />
    </ListBlock>
  );
}

function CallQualityPicker() {
  const note = useQualityNote();
  const styles = useStyles();
  return (
    <ListBlock title="Görüntülü aramada kameran">
      <CallQualityChips />
      <Text style={styles.blockHint}>{note ?? '1080p daha net görünür; daha çok internet harcar, telefonu daha çok ısıtır.'}</Text>
    </ListBlock>
  );
}

export default function SettingsScreen() {
  const { nobleTier, me, phone, deletionRequested, requestDeletion, logout, resetAll, blocked, toggleBlock, safetyLog, settings, setSetting } = useApp();
  const [licenses, setLicenses] = useState(false);
  const beautyOffered = useBeautyOffered();
  const [beautyOpen, setBeautyOpen] = useState(false);
  // Gizlilik is a VIP / Rütbe right: each choice shows only with its right (lib/privacy-perks).
  const privacyPerks = usePrivacyPerks();
  // VIP ayrıcalıklarım: once my rights are read, from a server that keeps these choices.
  const vipRows = usePerkChoice('silentVisit').shown;
  const may = (k: Parameters<typeof privacyShown>[1]) => privacyShown(privacyPerks, k);
  const anyPrivacy = (['profilePublic', 'showOnline', 'showLastSeen', 'showCurrentRoom', 'profileMarks', 'globalHideName'] as const).some(may);

  // Live mode: the account's e-mail and checked number (the ways the server has on, lib/remote-config).
  const { email, phoneVerified, hasPassword } = useApp();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const signOut = () => {
    logout();
    // Live mode: a Google account's session ends too, so the next sign-in picks an account again.
    if (liveMode()) void liveSignOut().catch(() => {});
  };
  const { signIn, verify } = useRemoteConfig();
  const update = useAppUpdate();
  const install = useInstallState();
  const [verifyKind, setVerifyKind] = useState<CodeKind | null>(null);
  const canAddEmail = liveMode() && !!signIn?.email;
  const canCheckPhone = liveMode() && (verify.sms || verify.whatsapp);
  const { colors, semantic } = useTheme();
  const styles = useStyles();
  const snoozed = settings.snoozeUntil > nowMs();
  // Bildirimler: live, kept on the account and applied to pushes by the server (lib/live/notify-prefs); the demo, here.
  const notifySetter = useNotifySetter();
  const snooze = (h: number) => {
    notifySetter.snooze(h);
    if (h) showAlert('Bildirimler ertelendi', `${h} saat boyunca bildirim gelmez. Ödeme, güvenlik, hesap ve arama bildirimleri ertelenmez.`);
  };
  const snoozedUntil = new Date(settings.snoozeUntil).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  // A live build shows only what the server really does: its sessions, the privacy and contact choices it keeps
  // and enforces, and no spending switches. The demo keeps every prototype setting.
  const live = liveMode();
  // Yakındakiler by the phone's approximate place, unless staff switched it off (then by the profile city).
  const byPhone = !isOff(useRemoteConfig(), 'nearby');
  const [hiddenDistance, hideDistance] = useHiddenDistance();
  const stalePrivacy = live && PRIVACY_KEYS.some((k) => settings[k] !== PRIVACY_DEFAULTS[k]);
  const resetPrivacy = () => {
    for (const k of PRIVACY_KEYS) setSetting(k, PRIVACY_DEFAULTS[k]);
    showAlert('Eski ayarlar sıfırlandı', 'Bu telefonda kalan gizli giriş ve kazanç duyurusu ayarları varsayılana döndü.');
  };
  // Live: Gizlilik and "Kimler ulaşabilir" come from the server and are saved there (lib/live/privacy).
  useLivePrivacy();
  const setPrivacy = usePrivacySetter();
  // Live: Etkinlik hatırlatmaları is the server's (it sends them; lib/live/event-reminders).
  const setEventReminders = useEventReminderSetting();
  // The room outside the app: the Android bubble, the iPhone Live Activity (lib/room-bubble).
  const bubble = useBubblePref();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Ayarlar" />
      <ScrollView contentContainerStyle={styles.page}>
        <ListGroup label="Hesap">
          <ListRow
            leading={<Avatar uri={me.avatar} size={40} />}
            title={me.name}
            subtitle={liveMode() ? 'Profilini gör' : phone ? `Telefon · ${phone}` : 'Telefon bağlı değil'}
            onPress={() => router.push('/kullanici/me')}
          />
          {liveMode() && (!!email || canAddEmail) && (
            <ListRow
              icon="mail-outline"
              title={email ? 'E-posta' : 'E-posta ekle'}
              subtitle={email ?? 'Bu adresle de giriş yapabilirsin'}
              subtitleOneLine={!!email}
              right={email ? <VerifiedPill /> : undefined}
              onPress={canAddEmail ? () => setVerifyKind('email') : undefined}
            />
          )}
          {liveMode() && (phoneVerified || canCheckPhone) && (
            <ListRow
              icon="call-outline"
              tone="success"
              title={phoneVerified ? 'Telefon' : 'Telefonunu doğrula'}
              subtitle={phoneVerified && phone ? formatPhone(phone) : 'Numaran profilinde görünmez'}
              right={phoneVerified ? <VerifiedPill /> : undefined}
              onPress={canCheckPhone ? () => setVerifyKind('phone') : undefined}
            />
          )}
          {/* The account's password (docs/SIFRE.md); an older server has none. */}
          {liveMode() && !!signIn?.password && (
            <ListRow
              icon="lock-closed-outline"
              title={hasPassword ? 'Şifre' : 'Şifre belirle'}
              subtitle={hasPassword ? 'Değiştirmek için dokun' : 'SMS beklemeden, şifrenle gir'}
              onPress={() => setPasswordOpen(true)}
            />
          )}
        </ListGroup>

        {live && (
          <>
            {/* Yakındakiler and how far people are (docs/YAKINDAKILER.md). Off: my phone's place is deleted from the
                server too (components/nearby-keeper). Uzaklığımı gizle is kept on the server and free for everyone. */}
            <ListGroup label="Keşfet">
              <Toggle k="cityDiscovery" icon="location-outline" title="Yakındakileri göster" subtitle={byPhone ? 'Telefonunun yaklaşık konumuna göre; tam yerin alınmaz.' : 'Profilindeki şehre göre; kesin konum kullanılmaz.'} />
              {byPhone && hiddenDistance !== null && (
                <ListSwitch
                  icon="eye-off-outline"
                  title="Uzaklığımı gizle"
                  subtitle="Açıkken konumun kimse için kullanılmaz; herkes yalnız profilindeki şehre göre görür."
                  value={hiddenDistance}
                  onChange={hideDistance}
                />
              )}
            </ListGroup>
          </>
        )}

        {/* Live: kept and enforced on the server, so the words say where each one acts there. Invisible entry and
            stays demo only (PRIVACY_DEFAULTS). Each choice is a VIP / Rütbe right (owners,
            26 Nov 2026): one without it doesn't show, and with none the section doesn't either. */}
        {anyPrivacy && (
        <ListGroup label="Gizlilik" footer={live ? 'Bu ayarlar VIP ve Rütbe ayrıcalığıdır; hesabında saklanır, başka bir telefondan girişte de geçerlidir.' : undefined}>
          {may('profilePublic') && <PrivacyToggle
            k="profilePublic"
            icon="globe-outline"
            title="Profilim herkese açık"
            subtitle={live ? 'Kapalıyken profil bilgilerini yalnız takip ettiklerin görür.' : undefined}
          />}
          {may('showOnline') && <PrivacyToggle k="showOnline" icon="radio-button-on-outline" title="Çevrimiçi durumumu göster" subtitle={live ? 'Kapalıyken çevrimiçi ve son görülme bilgin kimseye gösterilmez.' : undefined} />}
          {may('showLastSeen') && <PrivacyToggle k="showLastSeen" icon="time-outline" title="Son görülme bilgimi göster" subtitle="Kapatırsan başkalarının son görülmesini de göremezsin." />}
          {may('showCurrentRoom') && <PrivacyToggle
            k="showCurrentRoom"
            icon="mic-outline"
            title="Bulunduğum odayı profilimde göster"
            subtitle={live ? 'Kapalıyken bulunduğun oda kimseye gösterilmez.' : "Kapalıyken profilinden odana 'Git' ile gelinemez."}
          />}
          {/* Profil izleri (server/api/profile-marks.mjs): the same setting as "Kimler profilime iz bırakabilir" below
              (on = Kimse). It blocks new marks only: the owners' decision (20 Nov 2026), the one showing stays. */}
          {may('profileMarks') && <ListSwitch
            icon="sparkles-outline"
            title="Profilime iz bırakılmasın"
            subtitle="Açıkken kimse sana 💩 ya da kırık cam gibi iz bırakan hediye gönderemez. Profilindeki iz kalır: süresi dolunca ya da biri temizleyince gider."
            value={settings.marksFrom === 'nobody'}
            onChange={(v) => setPrivacy('marksFrom', v ? 'nobody' : 'following')}
          />}
          {/* Global hediye (server/api/global-gifts.mjs): a gift I send or get is announced in every room. */}
          {may('globalHideName') && <PrivacyToggle k="globalHideName" icon="earth-outline" title="Adım genel duyurularda görünmesin" subtitle="Global hediyelerde adın ve fotoğrafın yerine “Bir kullanıcı” yazar, odanın adı da yazmaz." />}
          {!live && (
            <>
              <Toggle k="cityDiscovery" icon="location-outline" title="Aynı şehirde keşfedilebilir ol" subtitle="Yalnız şehir kullanılır." />
              <Toggle
                k="invisibleEntry"
                icon="eye-off-outline"
                title="Odalara gizli giriş"
                subtitle="Rütbe: Albay ve üstü (Gizli oda girişi) · Moderasyon kayıtlarından gizlenmez."
                disabled={!GATES.invisibleEntry(nobleTier)}
              />
            </>
          )}
          {stalePrivacy && (
            <ListRow
              icon="refresh-outline"
              tone="neutral"
              title="Eski ayarları sıfırla"
              subtitle="Gizli giriş ve kazanç duyurusu ayarları varsayılana döner."
              onPress={resetPrivacy}
              chevron={false}
            />
          )}
        </ListGroup>
        )}

        {/* VIP ayrıcalıklarım (owners, 16 Dec 2026): VIP rights that worked on their own, each now a switch, on at first
            (server/api/privacy.mjs ON_PERKS). Locked rows say where they open. Rütbe's own switches stay in Rütbe
            Ayrıcalıklarım; Sessiz ziyaret shows there too (one setting). Each row hides itself until it is known. */}
        {vipRows && (
        <ListGroup label="VIP ayrıcalıklarım" footer={live ? 'Hepsi açık başlar. Hesabında saklanır, başka telefonda da geçerlidir.' : undefined}>
          <PerkToggle k="silentVisit" icon="footsteps-outline" title="Sessiz ziyaret" subtitle="Açıkken profillere girdiğinde ziyaretçilerde görünmezsin, bildirim gitmez." />
          <PerkToggle k="vipIcon" icon="diamond-outline" title="VIP ikonumu göster" subtitle="Profil fotoğrafının köşesindeki VIP ikonu. Kapatınca başkaları görmez; VIP seviyen yine görünür." />
          <PerkToggle k="vipFrame" icon="ellipse-outline" title="VIP çerçevemi göster" subtitle="Fotoğrafının çevresindeki renkli VIP halkası. Çantam'dan taktığın çerçeve bundan etkilenmez." />
          <PerkToggle k="discoverBoost" icon="trending-up-outline" title="Ana Sayfa'da öne çıkmak" subtitle="Açıkken Yankı seviyen seni Ana Sayfa'da çevrim içi kişiler arasında üste taşır. Kapatınca sıranı Yankı belirlemez." />
        </ListGroup>
        )}

        <ListGroup
          label="Kimler ulaşabilir"
          footer={live ? 'Engellediklerin sana hiç ulaşamaz.' : undefined}
        >
          {/* Koruma off and the threshold are kept on the server; they are set on Benim Koruma (app/koruma). */}
          {/* Hemen Tanış's card when a streamer waits: the same switch as the smiley's (components/message-prefs). */}
          {live && me.gender === 'Erkek' && <PrivacyToggle k="matchCards" icon="heart-outline" title="Tanışma isteği al" subtitle="Kapalıyken “Biri seninle tanışmak istiyor” kartı çıkmaz." />}
          {live && <ListRow icon="shield-half-outline" title="Koruma" subtitle="Korumayı kapat ya da koruma alanı eşiğini ayarla." onPress={() => router.push({ pathname: '/koruma', params: { ayar: '1' } })} />}
          {/* Profil izleri (server/api/privacy.mjs marksFrom): from anyone else a mark shows a few seconds (an older
              app's gift is refused before any coin moves). "Yalnız takip ettiklerim" is the default, also for whoever never chose. */}
          <ListBlock title="Kimler profilime iz bırakabilir?">
            <Text style={styles.blockHint}>Muzip hediyelerden iz bırakanlar (💩, kırık cam). Yeni izler için geçerli; olan iz kalır.</Text>
            {briefSeconds() > 0 && settings.marksFrom === 'following' && <Text style={styles.blockHint}>Takip etmediğin birinin izi {briefSeconds()} saniye kalır, sonra kendiliğinden gider.</Text>}
            <ChoiceChips
              value={settings.marksFrom}
              options={[
                ['everyone', 'Herkes'],
                ['following', 'Yalnız takip ettiklerim'],
                // "Kimse" is the Gizlilik right "Profilime iz bırakılmasın".
                ...(may('marksFrom') ? [['nobody', 'Kimse'] as ['nobody', string]] : []),
              ]}
              onChange={(v) => setPrivacy('marksFrom', v)}
            />
          </ListBlock>
          <ListBlock title="Beni odalara kimler davet edebilir?">
            <ChoiceChips
              value={settings.invitesFrom}
              options={[
                ['everyone', 'Herkes'],
                ['following', 'Takip ettiklerim'],
                ['nobody', 'Kimse'],
              ]}
              onChange={(v) => setPrivacy('invitesFrom', v)}
            />
          </ListBlock>
        </ListGroup>

        <ListGroup label={`Engellenenler · ${blocked.size}`} footer="Engellediğin kişiler sana mesaj atamaz, seni arayamaz, hediye veya oda daveti gönderemez.">
          {blocked.size === 0 ? (
            <ListRow icon="shield-checkmark-outline" tone="neutral" title="Kimseyi engellemedin" />
          ) : (
            [...blocked].map((id) => {
              const u = userById(id);
              return (
                <SwipeRow key={id} trailing={[{ label: 'Engeli kaldır', tone: 'grey', onPress: () => toggleBlock(id) }]}>
                <ListRow
                  leading={<Avatar uri={u.avatar} size={36} />}
                  title={u.name}
                  subtitle={u.username ? `@${u.username}` : undefined}
                  onPress={() => router.push(`/kullanici/${id}`)}
                  chevron={false}
                  right={
                    <Pressable style={styles.chip} onPress={() => toggleBlock(id)} accessibilityLabel={`${u.name} engelini kaldır`}>
                      <Text style={styles.chipText}>Engeli kaldır</Text>
                    </Pressable>
                  }
                />
                </SwipeRow>
              );
            })
          )}
        </ListGroup>

        <ListGroup label="Güvenlik kayıtları">
          {safetyLog.length === 0 ? (
            <ListRow icon="document-text-outline" tone="neutral" title="Kayıt yok" subtitle="Engelleme, şikâyet ve veri talepleri burada tarihleriyle listelenir." />
          ) : (
            safetyLog.slice(0, 12).map((l) => (
              <ListRow
                key={l.id}
                icon="document-text-outline"
                tone="neutral"
                title={l.action + (l.targetId ? ` · ${userById(l.targetId).name}` : '')}
                subtitle={l.time + (l.detail ? ` · ${l.detail}` : '')}
              />
            ))
          )}
        </ListGroup>

        <ListGroup label="Görünüm ve erişilebilirlik" footer="Odalar ve aramalar her temada koyu kalır.">
          <LanguagePicker />
          <AppearancePicker />
          {beautyOffered && <ListRow icon="sparkles-outline" title="Güzellik ve filtre" subtitle="Görüntülü aramada ve odada kameran. Önce burada dene." onPress={() => setBeautyOpen(true)} />}
          <CallQualityPicker />
          <Toggle k="haptics" icon="pulse-outline" title="Dokunuş titreşimi" />
          <Toggle k="reduceMotion" icon="contrast-outline" title="Hareketi azalt" subtitle="Geçişler ve titreşimli efektler sadeleştirilir." />
          <Toggle k="lowData" icon="cellular-outline" title="Düşük veri modu" subtitle="Düşük çözünürlük, otomatik oynatma kapalı." />
          {bubbleSupported && (
            <ListSwitch
              icon="radio-outline"
              title={BUBBLE_ROW.title}
              subtitle={BUBBLE_ROW.subtitle}
              value={bubble.on}
              onChange={setBubbleOn}
            />
          )}
        </ListGroup>

        <ListGroup label="Bildirimler" footer="Ödeme, güvenlik, hesap ve arama bildirimleri ile ekibin zorunlu duyuruları kapatılamaz ve ertelenmez.">
          {/* The notices themselves: moved here from Ben (owners, 25 Nov 2026). */}
          <ListRow icon="notifications-outline" title="Bildirimlerim" subtitle="Gelen tüm bildirimler" onPress={() => router.push('/bildirimler')} />
          <ListSwitch
            icon="chatbubbles-outline"
            title="Sosyal"
            subtitle="Mesajlar, takipçiler, hediyeler, ziyaretler ve aile sohbeti"
            value={settings.notifySocial}
            onChange={(v) => notifySetter.setSwitch('social', v)}
          />
          {NOTIFY_ROWS.map(([k, title, icon, subtitle]) => {
            const sw = SWITCH_OF[k];
            return (
              <ListSwitch
                key={k}
                icon={icon}
                title={title}
                subtitle={LOCKED_NOTIFY.includes(k) ? 'Her zaman açık' : subtitle}
                value={LOCKED_NOTIFY.includes(k) || settings.notifyTypes[k]}
                disabled={LOCKED_NOTIFY.includes(k)}
                onChange={(v) => (k === 'event' ? setEventReminders(v) : sw ? notifySetter.setSwitch(sw, v) : undefined)}
              />
            );
          })}
          <ListBlock title={snoozed ? `Ertelendi · ${snoozedUntil} saatine kadar` : 'Bildirimleri ertele'}>
            <View style={styles.snoozeRow}>
              {SNOOZE_HOURS.map((h) => (
                <Pressable key={h} onPress={() => snooze(h)} style={styles.chip}>
                  <Text style={styles.chipText}>{h} saat</Text>
                </Pressable>
              ))}
              {snoozed && (
                <Pressable onPress={() => snooze(0)} style={[styles.chip, styles.chipOn]}>
                  <Text style={[styles.chipText, styles.chipTextOn]}>Ertelemeyi kaldır</Text>
                </Pressable>
              )}
            </View>
          </ListBlock>
        </ListGroup>

        <ListGroup label="Destek">
          <ListRow icon="help-buoy-outline" title="Destek merkezi" subtitle="Taleplerin ve yanıtlar" onPress={() => router.push('/destek')} />
          <ListRow
            icon="scale-outline"
            title="Bir karara itiraz et"
            subtitle="Moderasyon, kısıtlama veya transfer kararı"
            onPress={() => router.push({ pathname: '/destek', params: { kategori: raw('Moderasyon kararı') } })}
          />
        </ListGroup>

        {/* The legal texts on the website (lib/legal, docs/yasal) and the app's version with its open-source notices. */}
        <ListGroup label="Yasal bilgiler">
          <ListRow icon="document-text-outline" title="Kullanım Koşulları" onPress={() => openLegal('terms')} />
          <ListRow icon="shield-checkmark-outline" title="Gizlilik Politikası" onPress={() => openLegal('privacy')} />
          {/* Every other text (KVKK, deletion, coins and gifts, refunds, VIP, copyright, cookies), quietly under the two above. */}
          <ListRow icon="library-outline" title="Diğer yasal metinler" onPress={() => openLegal('center')} />
          <AdConsentSwitch />
          <GoogleConsentSwitch />
          {/* The version, and a newer build when one is out (lib/app-update): a tap downloads and installs it in the app. */}
          {update ? (
            <ListRow
              icon="cloud-download-outline"
              tone="success"
              title="Güncelleme mevcut"
              subtitle={
                install.phase === 'downloading'
                  ? `İndiriliyor · %${Math.round(install.progress * 100)}`
                  : install.phase === 'installing'
                    ? 'Kurulum ekranı açılıyor…'
                    : `Yeni sürüm hazır (yapı ${update.build}) · güncellemek için dokun · Bu cihazda ${versionLabel(APP_VERSION)}`
              }
              onPress={install.phase === 'downloading' || install.phase === 'installing' ? undefined : () => void installUpdate(update)}
            />
          ) : (
            // A tap shows the open-source notices (the libraries' and the font's licences ask for them to ship with the app).
            <ListRow icon="information-circle-outline" tone="neutral" title="Uygulama sürümü" value={versionLabel(APP_VERSION)} onPress={() => setLicenses(true)} chevron={false} />
          )}
        </ListGroup>

        <ListGroup
          footer={
            deletionRequested ? (
              <Text style={[styles.footnote, { color: semantic.moneyText }]}>
                Hesap silme talebin alındı. 30 gün içinde tamamlanacak; bu sürede giriş yaparak iptal edebilirsin. Yasal olarak saklanması gereken kayıtlar saklama süresi kadar tutulur.
              </Text>
            ) : undefined
          }
        >
          {/* No system rows here (owners, 25 Nov 2026): no connection test, no data copy (asked through Destek, KVKK). */}
          <ListRow
            icon="log-out-outline"
            tone="neutral"
            title="Çıkış yap"
            chevron={false}
            onPress={() =>
              confirmLogout(signOut)
            }
          />
          {IS_DEMO && !live && (
            <ListRow
              icon="refresh-outline"
              tone="neutral"
              title="Demo verilerini sıfırla"
              chevron={false}
              onPress={() =>
                showAlert('Demo verilerini sıfırla', 'Bakiye, satın alımlar, ayarlar ve sohbetler bu cihazda ilk günkü haline döner. Test için kullanılır.', [
                  { text: 'Vazgeç', style: 'cancel' },
                  { text: 'Sıfırla', style: 'destructive', onPress: resetAll },
                ])
              }
            />
          )}
          {!deletionRequested && (
            <ListRow
              icon="trash-outline"
              destructive
              title="Hesabı sil"
              chevron={false}
              onPress={() =>
                // Live mode: sent to the server (asked twice), where it waits 7 days; this phone starts over.
                liveMode()
                  ? confirmDeleteLiveAccount(resetAll)
                  : showAlert('Hesabı sil', 'Hesabın ve kişisel verilerin silinecek. Aktif abonelikleri mağazadan ayrıca iptal etmen gerekir. Devam edilsin mi?', [
                      { text: 'Vazgeç', style: 'cancel' },
                      { text: 'Silme talebi oluştur', style: 'destructive', onPress: requestDeletion },
                    ])
              }
            />
          )}
        </ListGroup>
      </ScrollView>
      {beautyOffered && <BeautyStudio visible={beautyOpen} onClose={() => setBeautyOpen(false)} />}
      <LicensesSheet visible={licenses} onClose={() => setLicenses(false)} />
      {liveMode() && <VerifySheet kind={verifyKind} onClose={() => setVerifyKind(null)} />}
      {liveMode() && (
        <PasswordSheet
          open={passwordOpen}
          onClose={() => setPasswordOpen(false)}
          onSignOut={() => {
            setPasswordOpen(false);
            signOut();
          }}
        />
      )}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors, semantic, dark }) => ({
  page: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 48, gap: 22 },
  blockHint: { color: colors.textDim, fontSize: 12, marginTop: -6 },
  footnote: { fontSize: 12, lineHeight: 17, paddingHorizontal: 4 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: semantic.success, marginRight: 4 },
  // Tinted with semantic.danger of each scheme.
  endBtn: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: dark ? 'rgba(255,122,130,0.5)' : 'rgba(196,43,55,0.4)',
    backgroundColor: dark ? 'rgba(255,122,130,0.1)' : 'rgba(196,43,55,0.07)',
  },
  endText: { color: semantic.danger, fontWeight: '700', fontSize: 12 },
  snoozeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { backgroundColor: colors.cardAlt, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  chipOn: { backgroundColor: colors.primary },
  chipText: { color: colors.text, fontWeight: '700', fontSize: 12 },
  // White on the turquoise fill in both schemes.
  chipTextOn: { color: '#fff' },
}));

