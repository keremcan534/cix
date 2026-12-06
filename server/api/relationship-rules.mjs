// İlişki (the owners' "SimilarClub — Master Relationship System v1.0", 29 Nov 2026; docs/ILISKI_SISTEMI_PLAN.md): the
// rules, pure. A relationship is an active Çift bond (bonds.mjs, kind 'cift') that has its two relationship_members rows
// (151): one per person, so nobody has two. Every number is Canlı ayarlar's (live-registry.mjs, group "İlişki"); the
// defaults are the owners' decisions of 29 Nov 2026.

const GROUP = 'İlişki';
const n = (field, label, def, min, max, unit, help) => ({ group: GROUP, field, label, default: def, bounds: { min, max, step: 1 }, unit, help, text: (a, b) => `${label}: ${a} → ${b}${unit}.` });
const onOff = (field, label, help) => ({ group: GROUP, field, label, default: 1, bounds: { min: 0, max: 1, step: 1 }, unit: '', help: `${help} 1: açık, 0: kapalı.`, text: (a, b) => `${label}: ${a === '1' ? 'açık' : 'kapalı'} → ${b === '1' ? 'açık' : 'kapalı'}.` });

/** Canlı ayarlar entries (live-registry.mjs roomEntries): key → { field, label, default, bounds, unit, help, text }. */
export const REL_AMOUNTS = {
  rel_answer_hours: n('relAnswerHours', 'Teklif geçerlilik süresi', 24, 1, 168, ' sa', 'İlişki teklifi bu kadar saat içinde kabul edilmezse düşer; ücretli teklif hediyesinin jetonu gönderene döner.'),
  rel_refuse_cooldown_days: n('relRefuseCooldownDays', 'Ret sonrası aynı kişiye bekleme', 3, 0, 60, ' gün', 'Reddedilen teklif bu kadar gün aynı kişiye yeniden gönderilemez (0: hemen gönderilebilir).'),
  rel_min_age: n('relMinAge', 'En küçük yaş', 18, 18, 99, ' yaş', 'İki tarafın da profilinde doğum tarihi olmalı ve bu yaşı geçmiş olmalı.'),
  rel_min_account_days: n('relMinAccountDays', 'Hesabın en az yaşı', 3, 0, 365, ' gün', 'İki hesap da en az bu kadar gün önce açılmış olmalı (sahte partner hesaplarına karşı).'),
  rel_note_max: n('relNoteMax', 'Teklif mesajı: en uzun', 120, 0, 300, ' karakter', 'Teklifle gönderilebilecek isteğe bağlı mesajın en çok uzunluğu (0: mesaj yok).'),
  rel_free_proposal: onOff('relFreeProposal', 'Ücretsiz teklif (İlk Bağ)', 'Teklif hediye seçmeden, jetonsuz gönderilebilir.'),
  // İlişki Deneyim Puanı (İDP, spec §6, Faz 2; relationship-xp.mjs): each activity's points and the couple's cap a day.
  rel_xp_visit: n('relXpVisit', 'İDP: karşılıklı günlük ziyaret', 5, 0, 1000, ' İDP', "İki partner de aynı gün İlişki Merkezi'ni açınca."),
  rel_cap_visit: n('relCapVisit', 'İDP: ziyaret günlük sınırı', 5, 0, 10000, ' İDP', 'Çift başına günde en çok.'),
  rel_xp_chat: n('relXpChat', 'İDP: karşılıklı mesaj (her mesaj)', 1, 0, 1000, ' İDP', 'Partnerler arasındaki her yazılı mesaj, iki taraf da o gün en az "sohbet için mesaj" kadar yazdıysa.'),
  rel_cap_chat: n('relCapChat', 'İDP: sohbet günlük sınırı', 10, 0, 10000, ' İDP', 'Çift başına günde en çok.'),
  rel_chat_min: n('relChatMin', 'Sohbet için mesaj (her biri)', 1, 1, 100, ' mesaj', 'Mesajlar puan getirmeye iki partner de aynı gün en az bu kadar mesaj gönderince başlar; karşılıklı olmayan mesaj sayılmaz (otomatik ve hazır cevaplar hiç sayılmaz).'),
  rel_xp_room: n('relXpRoom', 'İDP: aynı sesli odada', 1, 0, 1000, ' İDP', 'İki partner aynı sesli odada "ortak oda süresi" kadar birlikte kalınca (mikrofonda olmak gerekmez).'),
  rel_cap_room: n('relCapRoom', 'İDP: ortak oda günlük sınırı', 10, 0, 10000, ' İDP', 'Çift başına günde en çok.'),
  rel_room_unit_min: n('relRoomUnitMin', 'Ortak oda süresi', 1, 1, 120, ' dk', 'Bu kadar dakika birlikte kalmak bir kez oda puanı getirir.'),
  rel_xp_voice: n('relXpVoice', 'İDP: aktif sesli sohbet', 20, 0, 1000, ' İDP', 'İkisi aynı odada, mikrofonda ve mikrofonları açıkken ikisi de konuşursa (telefonların bildirdiği konuşma süresi), her "ortak oda süresi" için.'),
  rel_cap_voice: n('relCapVoice', 'İDP: sesli sohbet günlük sınırı', 0, 0, 10000, ' İDP', 'Çift başına günde en çok. 0: sesli sohbet puan getirmez.'),
  rel_voice_min_sec: n('relVoiceMinSec', 'Sesli sohbet için konuşma (her biri)', 60, 5, 3600, ' sn', 'Bir partnerin son "ortak oda süresi" içinde en az bu kadar saniye konuşması gerekir.'),
  rel_xp_task: n('relXpTask', 'İDP: ortak ilişki görevi', 20, 0, 1000, ' İDP', 'İki partnerin birlikte tamamladığı her ortak görev.'),
  rel_cap_task: n('relCapTask', 'İDP: görev günlük sınırı', 20, 0, 10000, ' İDP', 'Çift başına günde en çok.'),
  rel_xp_game: n('relXpGame', 'İDP: ortak ücretsiz oyun', 20, 0, 1000, ' İDP', 'Doğrulanabilir ücretsiz oyun kaynağı bağlanınca açılır; bugün kaynak yok.'),
  rel_cap_game: n('relCapGame', 'İDP: oyun günlük sınırı', 0, 0, 10000, ' İDP', 'Çift başına günde en çok.'),
  rel_xp_memory: n('relXpMemory', 'İDP: an paylaşımı (ortak anı)', 15, 0, 1000, ' İDP', 'Bir partnerin yazdığı anıyı diğeri onaylayınca (tek taraflı paylaşım sayılmaz).'),
  rel_cap_memory: n('relCapMemory', 'İDP: anı günlük sınırı', 15, 0, 10000, ' İDP', 'Çift başına günde en çok.'),
  rel_xp_event: n('relXpEvent', 'İDP: karşılıklı ilişki etkinliği', 50, 0, 1000, ' İDP', 'İlişki etkinlikleri sonraki fazlarda gelir.'),
  rel_cap_event: n('relCapEvent', 'İDP: etkinlik günlük sınırı', 0, 0, 10000, ' İDP', 'Çift başına günde en çok.'),
  rel_gift_coins: n('relGiftCoins', 'Hediye: 1 İDP için jeton', 250, 1, 1_000_000, ' jeton', 'Partnerler arasında doğrudan gönderilen her bu kadar jetonluk hediye 1 İDP (günün toplamından; kombo çarpan yok).'),
  rel_cap_gift: n('relCapGift', 'İDP: hediye günlük sınırı', 375, 0, 10000, ' İDP', 'Çift başına günde en çok; üstündeki hediyeler puan getirmez.'),
  rel_xp_call: n('relXpCall', 'İDP: birebir sesli/görüntülü görüşme', 2, 0, 1000, ' İDP', 'Partnerlerin birbiriyle birebir sesli ya da görüntülü görüşmesinin her tam dakikası (görüşme bitince yazılır).'),
  rel_cap_call: n('relCapCall', 'İDP: görüşme günlük sınırı', 60, 0, 10000, ' İDP', 'Çift başına günde en çok (2 İDP/dk ile 30 dakika).'),
  rel_xp_day: n('relXpDay', 'İDP: geçerli ilişki günü', 5, 0, 1000, ' İDP', 'İki partner de o gün en az bir uygun etkinlik yaparsa (ziyaret, mesaj, ortak oda, hediye).'),
  rel_cap_day: n('relCapDay', 'İDP: geçerli gün günlük sınırı', 5, 0, 10000, ' İDP', 'Çift başına günde en çok.'),
  rel_xp_daily_max: n('relXpDailyMax', 'İDP: günlük toplam sınır', 500, 0, 100000, ' İDP', 'Bir çiftin bir günde kazanabileceği en çok İDP (bütün etkinlikler birlikte).'),
  // Puan kaybı (owners' table of 6 Dec 2026; relationship-decay.mjs): each Türkiye midnight, for each of yesterday's
  // goals not reached (a source's goal: its daily cap), the relationship loses this much; the level follows, 0 ends it.
  rel_decay_on: onOff('relDecayOn', 'Puan kaybı', 'Her gece, önceki günün tamamlanmayan hedefleri için ilişki puanı düşer; seviye de düşebilir, puan 0 olunca ilişki biter.'),
  rel_loss_day: n('relLossDay', 'Kayıp: gün içi aktiflik', 10, 0, 100000, ' İDP', 'İki partner de o gün bir şey yapmadıysa (geçerli gün puanı alınmadıysa).'),
  rel_loss_visit: n('relLossVisit', 'Kayıp: İlişki Merkezi açılmadı', 10, 0, 100000, ' İDP', "İki partner de o gün İlişki Merkezi'ni açmadıysa."),
  rel_loss_chat: n('relLossChat', 'Kayıp: mesajlaşma', 40, 0, 100000, ' İDP', 'Mesaj puanı günlük sınırına ulaşmadıysa (10 karşılıklı mesaj).'),
  rel_loss_call: n('relLossCall', 'Kayıp: sesli/görüntülü görüşme', 120, 0, 100000, ' İDP', 'Görüşme puanı günlük sınırına ulaşmadıysa (30 dakika).'),
  rel_loss_room: n('relLossRoom', 'Kayıp: aynı odada zaman', 20, 0, 100000, ' İDP', 'Ortak oda puanı günlük sınırına ulaşmadıysa (10 dakika).'),
  rel_loss_task: n('relLossTask', 'Kayıp: ortak görevler', 40, 0, 100000, ' İDP', 'Görev puanı günlük sınırına ulaşmadıysa.'),
  rel_loss_memory: n('relLossMemory', 'Kayıp: an paylaşımı', 30, 0, 100000, ' İDP', 'Anı puanı günlük sınırına ulaşmadıysa.'),
  rel_loss_gift: n('relLossGift', 'Kayıp: hediye', 80, 0, 100000, ' İDP', 'O gün hediyeden "hediye koruması" kadar İDP gelmediyse.'),
  rel_gift_guard: n('relGiftGuard', 'Hediye koruması', 40, 0, 10000, ' İDP', 'Günde hediyeden en az bu kadar İDP gelirse (250 jetonla 1 İDP: 10.000 jeton) hediye kaybı olmaz.'),
  rel_idle_end_days: n('relIdleEndDays', 'Hareketsiz ilişkinin bitmesi', 3, 0, 365, ' gün', 'Bu kadar gün üst üste iki partner de hiçbir şey yapmazsa ilişki biter (0: bitmez). Bir gün önce ikisine de uyarı gider.'),
  // Çift Sıralaması (spec §12–§15, Faz 3; relationship-ranks.mjs): the weekly score's weights (100 in all) and targets;
  // the month scales the targets by its days / 7. Awards are looks only (badge, frame, heart), for these many days.
  rel_rank_w_days: n('relRankWDays', 'Sıralama: aktif gün ağırlığı', 20, 0, 100, ' puan', 'İki partnerin de aktif olduğu günler; haftada 7 günün hepsi bu kadar puan.'),
  rel_rank_w_room: n('relRankWRoom', 'Sıralama: ortak oda ağırlığı', 20, 0, 100, ' puan', 'Aynı sesli odada birlikte geçen süre; hedefe ulaşınca bu kadar puan.'),
  rel_rank_w_chat: n('relRankWChat', 'Sıralama: sohbet günü ağırlığı', 15, 0, 100, ' puan', 'İkisinin de "sohbet için mesaj" kadar yazdığı günler; haftada 7 gün bu kadar puan.'),
  rel_rank_w_task: n('relRankWTask', 'Sıralama: ortak görev ağırlığı', 20, 0, 100, ' puan', 'Tamamlanan ortak görevler; hedefe ulaşınca bu kadar puan.'),
  rel_rank_w_event: n('relRankWEvent', 'Sıralama: etkinlik ağırlığı', 10, 0, 100, ' puan', 'Katılınan ilişki etkinlikleri; hedefe ulaşınca bu kadar puan.'),
  rel_rank_w_gift: n('relRankWGift', 'Sıralama: hediye ağırlığı', 15, 0, 100, ' puan', 'Partnerler arası hediyeler, azalan getiriyle (log); hedefte bu kadar puan, fazlası puan getirmez.'),
  rel_rank_room_min: n('relRankRoomMin', 'Sıralama: haftalık ortak oda hedefi', 420, 1, 10080, ' dk', 'Haftada bu kadar dakika birlikte sesli odada kalmak oda puanının tamamı.'),
  rel_rank_tasks: n('relRankTasks', 'Sıralama: haftalık görev hedefi', 14, 1, 1000, ' görev', 'Haftada bu kadar ortak görev, görev puanının tamamı.'),
  rel_rank_events: n('relRankEvents', 'Sıralama: haftalık etkinlik hedefi', 5, 1, 1000, ' etkinlik', 'Haftada bu kadar ilişki etkinliği, etkinlik puanının tamamı.'),
  rel_rank_gift_coins: n('relRankGiftCoins', 'Sıralama: haftalık hediye tavanı', 30000, 1000, 100_000_000, ' jeton', 'Haftada bu kadar jetonluk hediye, hediye puanının tamamı; fazlası puan getirmez.'),
  rel_rank_rewards: onOff('relRankRewards', 'Sıralama ödülleri', 'Haftalık ilk 10 ve aylık ilk 3 çift rozet, çerçeve ya da özel kalp kazanır (yalnız görünüş).'),
  rel_rank_award_days_week: n('relRankAwardDaysWeek', 'Haftalık ödülün süresi', 7, 0, 60, ' gün', 'Haftanın ödülü profilde bu kadar gün görünür (0: ödül verilmez).'),
  rel_rank_award_days_month: n('relRankAwardDaysMonth', 'Aylık ödülün süresi', 30, 0, 120, ' gün', 'Ayın ödülü profilde bu kadar gün görünür (0: ödül verilmez).'),
  // İlişki Merkezi's contents (spec §17–§25, Faz 4; relationship-life.mjs): shared tasks, memories, the motto.
  rel_tasks_on: onOff('relTasksOn', 'Ortak görevler', 'Günlük ve haftalık ortak görevler tamamlanır, İDP verir ve sıralamada sayılır.'),
  rel_task_room_min: n('relTaskRoomMin', 'Görev: günlük ortak oda', 20, 1, 600, ' dk', '"Birlikte Vakit Geçir" görevi için aynı sesli odada birlikte geçen süre.'),
  rel_task_week_room_min: n('relTaskWeekRoomMin', 'Görev: haftalık ortak oda', 120, 1, 10080, ' dk', '"Sohbet Yolculuğu" görevi için haftada birlikte sesli odada geçen süre.'),
  rel_task_week_memories: n('relTaskWeekMemories', 'Görev: haftalık ortak anı', 3, 1, 50, ' anı', '"Bizim Hikâyemiz" görevi için haftada onaylanan ortak anı.'),
  rel_task_week_xp: n('relTaskWeekXp', 'Görev: haftalık İDP', 1000, 1, 100000, ' İDP', '"Kalbimizi Büyütelim" görevi için haftada kazanılan İDP.'),
  rel_memory_max: n('relMemoryMax', 'Anı: en uzun', 280, 0, 1000, ' karakter', 'Yazılı bir anının en çok uzunluğu (0: anı yazılamaz).'),
  rel_memory_day_max: n('relMemoryDayMax', 'Anı: kişi başına günde', 5, 1, 100, ' anı', 'Bir partnerin bir günde yazabileceği en çok anı.'),
  rel_motto_max: n('relMottoMax', 'Ortak söz: en uzun', 60, 1, 200, ' karakter', 'Çiftin Merkez ve profil kartındaki ortak sözünün en çok uzunluğu.'),
  // In the voice rooms (spec §21, §22, Faz 5; relationship-room.mjs).
  rel_mic_link_on: onOff('relMicLinkOn', 'Çift mikrofon bağlantısı', 'İki partner aynı odada mikrofondayken koltukları arasında seviyelerine göre bağlantı çizilir (Lv4+, ikisinin tercihi açıksa).'),
  rel_entry_on: onOff('relEntryOn', 'Çift giriş animasyonu', 'İkinci partner odaya süre içinde girerse odadaki herkese bir kez "Birlikte gelen iki kalp" oynar (Lv5+, ikisinin tercihi açıksa).'),
  rel_entry_window_sec: n('relEntryWindowSec', 'Çift girişi: birlikte sayılma süresi', 30, 5, 600, ' sn', 'İkinci partner ilkinden en çok bu kadar sonra girerse birlikte gelmiş sayılır.'),
  rel_entry_cooldown_min: n('relEntryCooldownMin', 'Çift girişi: bekleme', 5, 0, 1440, ' dk', 'Aynı çift aynı odada bu kadar dakika içinde yeniden girerse animasyon tekrar oynamaz.'),
  // Şüpheli hareketler (spec §28, §33, Faz 6; relationship-guard.mjs): when a couple is listed for staff to look at.
  rel_guard_churn: n('relGuardChurn', 'Şüpheli: 30 günde ilişki sayısı', 3, 2, 50, ' ilişki', 'Bir kişi 30 günde bu kadar ya da daha çok ilişki başlattıysa çifti listelenir (ilişki değiştirerek ödül toplama).'),
  rel_guard_gift_share: n('relGuardGiftShare', 'Şüpheli: hediyeden gelen İDP payı', 80, 50, 100, ' %', 'Son 7 günün İDP\'sinin bu kadarı ya da fazlası hediyeden geldiyse (en az "hediye İDP alt sınırı" kadar İDP ile) çift listelenir.'),
  rel_guard_gift_min_xp: n('relGuardGiftMinXp', 'Şüpheli: hediye İDP alt sınırı', 300, 1, 100000, ' İDP', 'Hediye payı kontrolü son 7 günde en az bu kadar İDP kazanmış çiftlere bakar.'),
  rel_guard_capped_days: n('relGuardCappedDays', 'Şüpheli: günlük tavan günü', 5, 1, 7, ' gün', 'Son 7 günün bu kadarında günlük toplam İDP sınırına ulaşan çift listelenir.'),
};

/** The shared tasks (spec §18; relationship-life.mjs). `ready` false: listed as coming, never done (no source yet). */
export const REL_TASKS = [
  { key: 'visit', period: 'day', title: 'Birlikte Güne Başla' },
  { key: 'chat', period: 'day', title: 'Güzel Bir Sohbet' },
  { key: 'room', period: 'day', title: 'Birlikte Vakit Geçir' },
  { key: 'memory', period: 'day', title: 'Ortak Bir Anı' },
  { key: 'week_days', period: 'week', title: 'Yedi Gün Birlikte' },
  { key: 'week_room', period: 'week', title: 'Sohbet Yolculuğu' },
  { key: 'week_fun', period: 'week', title: 'Birlikte Eğlen', ready: false },
  { key: 'week_story', period: 'week', title: 'Bizim Hikâyemiz' },
  { key: 'week_xp', period: 'week', title: 'Kalbimizi Büyütelim' },
];
/** Bizim Hikâyemiz (spec §19): five chapters a couple opens with shared tasks (the tasks done to open each). */
export const REL_STORY = ['İlk Karşılaşma', 'Birlikte İlk Adımlar', 'Güzel Anılar', 'Kalpten Kalbe', 'Sonsuz Hikâye'];
export const REL_STORY_STEPS = [1, 7, 20, 50, 100];
/** "1, 7, 20, 50, 100": five whole numbers, each higher. Null otherwise (the default stands). */
export function relStoryStepsOf(v) {
  const parts = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',').map((x) => x.trim().replaceAll('.', '')).filter(Boolean).map(Number) : null;
  if (!parts || parts.length !== REL_STORY.length) return null;
  return parts.every((x, i) => Number.isSafeInteger(x) && x >= 1 && x <= 100000 && (i === 0 || x > parts[i - 1])) ? parts : null;
}
/** The covers a couple can pick for their Merkez and card (the app draws each). */
export const REL_COVERS = ['gul', 'gece', 'deniz', 'gunbatimi', 'altin', 'kar'];

/** Anniversaries (spec §25): the days a relationship is celebrated, once each (Canlı ayarlar rel_anniversaries). */
export const REL_ANNIVERSARIES = [7, 30, 100, 180, 365, 500, 1000];
/** "7, 30, 100": 1–20 whole days, each higher. Null when not that (the default stands). */
export function relAnniversaryListOf(v) {
  const parts = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',').map((x) => x.trim().replaceAll('.', '')).filter(Boolean).map(Number) : null;
  if (!parts || parts.length < 1 || parts.length > 20) return null;
  if (!parts.every((x, i) => Number.isSafeInteger(x) && x >= 1 && x <= 100000 && (i === 0 || x > parts[i - 1]))) return null;
  return parts;
}
export const relAnniversariesOf = (v) => relAnniversaryListOf(v) ?? REL_ANNIVERSARIES;

/** Kalp Seviyeleri (spec §7): the İDP each level needs, and its title (Canlı ayarlar rel_levels, rel_level_titles). */
export const REL_LEVELS = [0, 500, 1500, 5000, 15000, 45000, 60000, 90000, 135000, 200000];
export const REL_TITLES = ['İlk Kıvılcım', 'Yakınlaşma', 'Gönül Bağı', 'Uyum', 'Derin Bağ', 'Kristal Kalp', 'Altın Kalp', 'Elmas Kalp', 'Sonsuz Bağ', 'Efsanevi Aşk'];
/** A level list setting ("0, 500, …"): 2–20 whole numbers from 0, each higher. Null otherwise. */
export function relLevelsOf(v) {
  const parts = Array.isArray(v)
    ? v
    : typeof v === 'string'
      ? v
          .split(',')
          .map((x) => x.trim().replaceAll('.', ''))
          .filter(Boolean)
          .map((x) => (/^\d{1,10}$/.test(x) ? Number(x) : NaN))
      : null;
  if (!parts || parts.length < 2 || parts.length > 20 || parts[0] !== 0) return null;
  for (let i = 0; i < parts.length; i++) if (!Number.isSafeInteger(parts[i]) || parts[i] > 1_000_000_000 || (i > 0 && parts[i] <= parts[i - 1])) return null;
  return parts;
}
/** A title list setting ("İlk Kıvılcım, …"): 2–20 names of 2–30 characters. Null otherwise. */
export function relTitlesOf(v) {
  const parts = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',').map((x) => x.trim()) : null;
  if (!parts || parts.length < 2 || parts.length > 20 || parts.some((x) => typeof x !== 'string' || x.length < 2 || x.length > 30)) return null;
  return parts;
}
/** The levels now: [{ level, title, xp }], a step without a title is called "Lv.N". */
export function relLevelTable(s) {
  const steps = relLevelsOf(s?.relLevels) ?? REL_LEVELS;
  const titles = relTitlesOf(s?.relLevelTitles) ?? REL_TITLES;
  return steps.map((xp, i) => ({ level: i + 1, title: titles[i] ?? `Lv.${i + 1}`, xp }));
}
/** The level of `xp` İDP (Lv1 at 0) with `steps`. */
export const heartLevelOf = (xp, steps = REL_LEVELS) => steps.reduce((lv, need, i) => (xp >= need ? i + 1 : lv), 1);
/**
 * The heart as the app draws it: level, title, xp, this level's floor and the next one (null at the top), and the
 * progress in percent (spec §7: (İDP − floor) / (next − floor) × 100; 100 at the top).
 */
export function heartView(xp, table) {
  const x = Math.max(0, Math.floor(Number(xp) || 0));
  const level = heartLevelOf(x, table.map((t) => t.xp));
  const cur = table[level - 1];
  const next = table[level] ?? null;
  const progress = next ? Math.max(0, Math.min(100, Math.floor(((x - cur.xp) * 100) / (next.xp - cur.xp)))) : 100;
  return { level, title: cur.title, xp: x, floor: cur.xp, next: next ? { level: next.level, title: next.title, xp: next.xp } : null, progress, max: !next };
}

/** İDP sources (relationship-xp.mjs) with the fields of their amount and daily cap. */
export const XP_SOURCES = {
  visit: { label: 'İlişki Merkezi açıldı', amount: 'relXpVisit', cap: 'relCapVisit' },
  chat: { label: 'Mesajlaşma', amount: 'relXpChat', cap: 'relCapChat' },
  room: { label: 'Aynı odada zaman', amount: 'relXpRoom', cap: 'relCapRoom' },
  voice: { label: 'Aktif sesli sohbet', amount: 'relXpVoice', cap: 'relCapVoice' },
  task: { label: 'Ortak görev', amount: 'relXpTask', cap: 'relCapTask' },
  game: { label: 'Ortak oyun', amount: 'relXpGame', cap: 'relCapGame' },
  memory: { label: 'An paylaşımı', amount: 'relXpMemory', cap: 'relCapMemory' },
  event: { label: 'İlişki etkinliği', amount: 'relXpEvent', cap: 'relCapEvent' },
  call: { label: 'Birebir görüşme', amount: 'relXpCall', cap: 'relCapCall' },
  gift: { label: 'Partnere hediye', amount: null, cap: 'relCapGift' },
  day: { label: 'Gün içi aktiflik', amount: 'relXpDay', cap: 'relCapDay' },
};

/**
 * The nightly losses (relationship-decay.mjs): each goal of a day, what it loses when not reached. A source's goal is
 * its daily cap (gift: rel_gift_guard); a source that gives nothing (its points or goal 0) or a loss of 0 loses nothing.
 */
export const REL_LOSSES = [
  { key: 'day', src: 'day', loss: 'relLossDay', label: 'Gün içi aktiflik yapılmadı' },
  { key: 'visit', src: 'visit', loss: 'relLossVisit', label: 'İlişki Merkezi birlikte açılmadı' },
  { key: 'chat', src: 'chat', loss: 'relLossChat', label: 'Mesajlaşma hedefi tamamlanmadı' },
  { key: 'call', src: 'call', loss: 'relLossCall', label: 'Sesli/görüntülü görüşme hedefi tamamlanmadı' },
  { key: 'room', src: 'room', loss: 'relLossRoom', label: 'Aynı odada zaman hedefi tamamlanmadı' },
  { key: 'task', src: 'task', loss: 'relLossTask', label: 'Ortak görev hedefi tamamlanmadı' },
  { key: 'memory', src: 'memory', loss: 'relLossMemory', label: 'An paylaşılmadı' },
  { key: 'gift', src: 'gift', loss: 'relLossGift', goal: 'relGiftGuard', label: 'Hediye koruması tamamlanmadı' },
];
/** A day's losses: `d` its relationship_days row (null: nothing done). → [{ key, label, amount, got, goal }]. */
export function lossesOf(d, rules) {
  if (!rules.relDecayOn) return [];
  const out = [];
  for (const l of REL_LOSSES) {
    const s = XP_SOURCES[l.src];
    const goal = rules[l.goal ?? s.cap];
    const amount = rules[l.loss];
    if (!(amount > 0) || !(goal > 0) || (s.amount && !(rules[s.amount] > 0))) continue;
    const got = Number(d?.[`xp_${l.src}`] ?? 0);
    if (got < goal) out.push({ key: l.key, label: l.label, amount, got, goal });
  }
  return out;
}

/**
 * Ayrıcalıklar by Kalp Seviyesi (spec §16): a higher level has every right of the lower ones. `ready`: built and
 * working now; the others are listed as coming ("yakında") and never shown as done (spec §36). Their keys are REL_*,
 * apart from the Rütbe (RANK_*) and VIP rights: none replaces or cancels another, nor a bought item.
 */
export const REL_PRIVILEGES = [
  { level: 1, key: 'REL_CENTER', label: 'İlişki Merkezi', ready: true },
  { level: 1, key: 'REL_PROFILE_LINK', label: 'Profilde partner bağlantısı', ready: true },
  { level: 1, key: 'REL_HEART', label: 'Temel kalp', ready: true },
  { level: 1, key: 'REL_DAYS', label: 'Gün sayacı', ready: true },
  { level: 1, key: 'REL_TASKS', label: 'İlişki görevleri', ready: true },
  { level: 1, key: 'REL_RANKING', label: 'Sıralamaya katılım', ready: true },
  { level: 2, key: 'REL_BUBBLE', label: 'Özel partner mesaj balonu', ready: true },
  { level: 2, key: 'REL_EMOJI', label: 'İlk çift emojileri', ready: false },
  { level: 3, key: 'REL_CARD', label: 'Özel ilişki kartı', ready: true },
  { level: 3, key: 'REL_LINK_MOTION', label: 'Animasyonlu profil bağlantısı', ready: true },
  { level: 3, key: 'REL_MEMORIES', label: 'Anı defteri', ready: true },
  { level: 4, key: 'REL_MIC_LINK', label: 'Çift mikrofon bağlantı efekti', ready: true },
  { level: 4, key: 'REL_CHAT_THEME', label: 'İlişkiye özel sohbet temaları', ready: true },
  { level: 5, key: 'REL_ENTRY', label: 'Çift giriş animasyonu', ready: true },
  { level: 5, key: 'REL_GIFTS', label: 'Özel ilişki hediye kategorisi', ready: true },
  { level: 6, key: 'REL_CRYSTAL_FRAME', label: 'Kristal çift çerçevesi', ready: true },
  { level: 6, key: 'REL_EMOJI_PLUS', label: 'Gelişmiş çift emojileri', ready: false },
  { level: 7, key: 'REL_GOLD_COLLECTION', label: 'Altın çift koleksiyonu', ready: false },
  { level: 7, key: 'REL_MIC_LINK_PLUS', label: 'Gelişmiş mikrofon bağlantısı', ready: true },
  { level: 8, key: 'REL_DIAMOND_PROFILE', label: 'Elmas çift profili', ready: true },
  { level: 8, key: 'REL_CENTER_THEME', label: 'Özel İlişki Merkezi teması', ready: false },
  { level: 9, key: 'REL_INFINITY_LINK', label: 'Sonsuzluk bağlantı animasyonu', ready: true },
  { level: 9, key: 'REL_PROFILE_PLUS', label: 'Gelişmiş ortak profil özelleştirme', ready: false },
  { level: 10, key: 'REL_LEGEND_ENTRY', label: 'Efsanevi çift giriş animasyonu', ready: false },
  { level: 10, key: 'REL_LEGEND_COLLECTION', label: 'Efsanevi koleksiyon', ready: false },
  { level: 10, key: 'REL_LEGEND_PROFILE', label: 'Özel üst seviye çift profili', ready: true },
];
/** The rights a relationship at `level` has (every lower level's too). */
export const relPrivilegesOf = (level) => REL_PRIVILEGES.filter((p) => p.level <= level);
/** The rights a level opens on its own (the level-up shows them). */
export const relPrivilegesAt = (level) => REL_PRIVILEGES.filter((p) => p.level === level);
/** Whether a relationship at `level` has right `key` and it works now. */
export const relHasPrivilege = (level, key) => REL_PRIVILEGES.some((p) => p.key === key && p.level <= level && p.ready);


/** The rules from a Canlı ayarlar snapshot (its fields), the defaults where one is missing. */
export function relRulesOf(s) {
  return Object.fromEntries(Object.values(REL_AMOUNTS).map((x) => [x.field, Number.isSafeInteger(s?.[x.field]) ? s[x.field] : x.default]));
}
export const REL_DEFAULTS = relRulesOf(null);

/** A proposal sent without a gift (İlk Bağ): no coins, no diamonds. Kept in bonds.proposal_gift. */
export const FREE_PROPOSAL = 'free';
/** The name the free proposal goes by. */
export const FREE_PROPOSAL_NAME = 'İlk Bağ';
/** The app's own proposal gift (Kalbim Seninle in the panel today): a proposal from an app that sends no gift uses it. */
export const DEFAULT_PROPOSAL_GIFT = 'bag-cift';

/**
 * Why `who` may not take part in a relationship now, or null: a missing or too young birth date, an account younger
 * than the rule. `who`: { birth_date, created_at }; `ageOf` is core.mjs's. The codes go to the app.
 */
export function eligibility(who, rules, ageOf, now = new Date()) {
  if (!who?.birth_date) return { code: 'age_needed' };
  if (ageOf(who.birth_date, now) < rules.relMinAge) return { code: 'too_young' };
  const days = (now.getTime() - new Date(who.created_at).getTime()) / 86_400_000;
  if (days < rules.relMinAccountDays) return { code: 'account_new', days: Math.max(1, Math.ceil(rules.relMinAccountDays - days)) };
  return null;
}

/** Whole Türkiye days from `since` to `now`, the first day counted as day 1 (the relationship's day counter). */
export function relationshipDays(since, now = new Date()) {
  if (!since) return 0;
  const day = (d) => {
    const t = new Date(new Date(d).getTime() + 3 * 3_600_000);
    return Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
  };
  return Math.max(1, Math.round((day(now) - day(since)) / 86_400_000) + 1);
}

/**
 * The relationship as other people may see it: the stricter of the two partners' choices wins (spec §27). `a`, `b`:
 * each partner's preferences row (null: the defaults, everything on but shared memories).
 */
export const PREF_KEYS = ['show_profile', 'show_ranking', 'show_level', 'show_days', 'share_memories', 'mic_effect', 'entry_effect', 'notify'];
export const PREF_FIELDS = { show_profile: 'showProfile', show_ranking: 'showRanking', show_level: 'showLevel', show_days: 'showDays', share_memories: 'shareMemories', mic_effect: 'micEffect', entry_effect: 'entryEffect', notify: 'notify' };
export const PREF_DEFAULTS = { show_profile: true, show_ranking: true, show_level: true, show_days: true, share_memories: false, mic_effect: true, entry_effect: true, notify: true };
export const prefsOf = (row) => Object.fromEntries(PREF_KEYS.map((k) => [PREF_FIELDS[k], typeof row?.[k] === 'boolean' ? row[k] : PREF_DEFAULTS[k]]));
/** Both partners' choices together: a public showing needs both (notify is each person's own and stays theirs). */
export function sharedPrefs(a, b) {
  const pa = prefsOf(a);
  const pb = prefsOf(b);
  return Object.fromEntries(Object.keys(pa).map((k) => [k, pa[k] && pb[k]]));
}
