// Live settings' registry (live-registry.mjs), no database: today's defaults, every key's bounds, the money rules
// (rate ±10 % per save, withdrawal limits only down), the "emin misin?" rules, the campaign sums and the snapshot.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { EXCHANGE, GIFTS, PACKS, SHOP, WITHDRAW, exchangeCoins } from '../catalog.mjs';
import { DEFAULT_OPENERS, DEFAULT_QUICK, DEFAULT_TEMPLATES, NOTICE_CATEGORIES, NOTICE_LABEL } from '../auto-chat-rules.mjs';
import { HOST_BONUS_TIERS } from '../host-bonus-rules.mjs';
import { DEFAULT_BODY as BIRTHDAY_BODY, DEFAULT_TITLE as BIRTHDAY_TITLE } from '../birthday-rules.mjs';
import {
  DEFAULTS,
  FEATURES,
  LiveError,
  MONEY_STOP,
  REGISTRY,
  campaignBonus,
  campaignRef,
  checkChange,
  checkCombination,
  compareVersion,
  configOf,
  dayOf,
  defaultsOf,
  effectiveOf,
  exchangeOk,
  firstEndDay,
  impactOf,
  isBig,
  isCritical,
  snapshotOf,
  validate,
  AD_TERMS,
} from '../live-registry.mjs';
import { RIVAL_APPS } from '../rival-apps.mjs';

const refused = (fn, re) => assert.throws(fn, (e) => e instanceof LiveError && (!re || re.test(e.message)), String(re ?? ''));
const NOW = Date.parse('2026-11-05T12:00:00Z');
const H = 3_600_000;
const iso = (t) => new Date(t).toISOString();
const camp = (o = {}) => ({ percent: 20, startsAt: iso(NOW + H), endsAt: iso(NOW + 49 * H), label: 'Bayram', ...o });

describe('defaults are today', () => {
  test('an empty table changes nothing', () => {
    assert.deepEqual(defaultsOf({}), {
      features_off: [],
      test_ids: '',
      emulator_allow_ids: '',
      emulator_block_on: 1,
      integrity_on: 0,
      ios_mark_on: 1,
      android_mark_on: 0,
      drm_alert_on: 1,
      drm_block_on: 0,
      kasa_bank_ids: '10100002',
      room_rules_notice: 'Müstehcen, şiddet içeren ve yasa dışı içerik yasak. Görürsen kişinin kartından şikâyet et.',
      ad_terms: AD_TERMS,
      rival_apps: RIVAL_APPS,
      notice: null,
      min_version: null,
      admin_site: '',
      campaign: null,
      gifts_hidden: [],
      shop_hidden: [],
      packs_hidden: [],
      pack_setup: null,
      exchange_usd_try: EXCHANGE.usdTry,
      coin_value_tl: 220,
      jeton_wholesale_tl: 220,
      host_weekly_bonus: { on: true, tiers: HOST_BONUS_TIERS },
      diamonds_per_usd: 1000,
      payout_usd_try: 49,
      withdraw_max_diamonds: WITHDRAW.maxDiamonds,
      withdraw_weekly_diamonds: WITHDRAW.weeklyDiamonds,
      // Ödeme güvenliği (finance-guard.mjs): generous enough that nothing that passes today is refused.
      withdraw_daily_diamonds: 5_000_000,
      sell_min_usd: 10,
      payout_daily_usd: 25_000,
      payout_review_usd: 300,
      payout_review_spike_x: 5,
      payout_review_new_days: 7,
      payout_review_ring_pct: 95,
      diamond_spike_hour: 5_000_000,
      jeton_fire_pct: 5,
      finance_two_person: 0,
      otp_global_per_hour: 300,
      dm_price: 12,
      dm_photo_price: 120,
      dm_voice_on: 1,
      dm_voice_scan_on: 1,
      dm_voice_seconds: 60,
      call_voice_price: 100,
      call_video_price: 190,
      call_free: 3,
      call_free_seconds: 58,
      call_plain_voice_price: 600,
      call_plain_video_price: 750,
      match_voice_price: 60,
      match_video_price: 100,
      call_charge_after_seconds: 10,
      call_earn_after_seconds: 30,
      match_free: 3,
      match_free_seconds: 58,
      greet_daily_women: 40,
      featured_msg_points: 1,
      featured_voice_points: 5,
      featured_video_points: 10,
      featured_gift_coins: 100,
      heart_voice_level: 2,
      heart_video_level: 3,
      heart_msg_points: 2,
      heart_msg_daily: 0,
      heart_grace_days: 7,
      heart_half_days: 14,
      backpack_call_task: 1,
      rewards_off: [],
      welcome_coins: 100,
      invite_coins: 200,
      invite_daily_cap: 10,
      games_on: 0,
      games_min_wealth: 10,
      games_min_charm: 6,
      provider_min_bet: 10,
      provider_max_bet: 5_000,
      provider_max_win_x: 500,
      games_provider_fee_pct: 12,
      orbit_house_pct: 20,
      orbit_max_win: 250_000,
      wind_house_pct: 20,
      wind_min_wealth: 6,
      wind_min_charm: 6,
      wind_free_on: 1,
      room_decor_off: [],
      room_bg_custom_price: 5_000,
      room_bg_custom_days: 30,
      room_open_min_wealth: 10,
      room_staff_away_minutes: 5,
      room_empty_close_on: 0,
      room_empty_minutes: 5,
      room_admin_open: 1,
      room_video_on: 0,
      boss_seat_coins: 25_000,
      room_owner_bonus_pct: 0,
      boss_seat_minutes: 10,
      dj_live_kbps: 96,
      dj_live_per_room: 1,
      phone_sound_on: 1,
      family_found_price: 5000,
      family_cashout_members: 10,
      family_rejoin_days: 90,
      // Aile Faz 1 (docs/AILE_SISTEMI_PLAN.md): the spec's numbers.
      family_found_min_level: 10,
      family_found_min_days: 7,
      family_rejoin_hours: 24,
      family_requests_max: 5,
      family_quota_deputy: 2,
      family_quota_manager: 5,
      family_quota_senior: 0,
      family_transfer_hours: 48,
      family_disband_hours: 72,
      family_pins_max: 3,
      family_voice_seconds: 60,
      family_mute_max_hours: 168,
      family_link_days: 7,
      family_perm_profile: 2,
      family_perm_announce: 3,
      family_perm_members: 3,
      family_perm_link: 4,
      family_perm_ranks: 2,
      family_perm_kick: 3,
      family_perm_log: 3,
      family_perm_chat: 3,
      family_perm_rooms: 3,
      family_perm_challenge: 2,
      family_perm_treasury: 2,
      private_album_price: 1_000,
      verify_payout_required: 0,
      withdraw_two_person: 0,
      payoneer_on: 0,
      verify_monthly_usd: 100,
      vip_extend_price: 0,
      vip_extend_days: 7,
      vip_extend_offer_days: 3,
      bond_max_cift: 1,
      bond_max_kin: 1000,
      bond_max_kanka: 1000,
      bond_pending_max: 1000,
      bond_answer_days: 3,
      bond_cooldown_days: 7,
      bond_talk_daily: 10,
      bond_drop_pct: 10,
      bond_drop_flat: 10,
      bond_idle_end_days: 30,
      bond_idle_warn_days: 3,
      guard_coins_per_point: 250,
      guard_day_min_points: 6,
      guard_drop_points: 8,
      guard_list_max: 50,
      guard_threshold_max: 200,
      guard_threshold_days: 7,
      mark_hours: 24,
      family_owner_streamer_ends: null,
      woman_verify_from: null,
      woman_earn_from: null,
      room_video_from: null,
      bond_levels: '0, 10, 30, 60, 100, 200, 400, 700, 1200, 2000, 3000, 4500, 6500, 9000, 12000, 16000, 21000, 27000, 35000, 45000',
      family_rank_names: 'Aile Reisi, Reis Yardımcısı, Aile Yöneticisi, Kıdemli Üye, Aile Üyesi',
      family_categories: 'Sohbet ve arkadaşlık, Eğlence, Oyun, Müzik, Kültür ve sanat, Rekabet, Sosyal dayanışma, Karma',
      family_task_chat_power: 1,
      family_task_room_power: 1,
      family_task_room_goal: 15,
      family_task_newbie_power: 3,
      family_task_checkin_power: 1,
      family_task_roomgift_power: 2,
      family_task_roomgift_per: 500,
      family_task_cp_power: 2,
      family_task_cp_per: 350,
      family_task_chatgift_power: 2,
      family_task_chatgift_per: 400,
      family_chest_c1_need: 10000,
      family_chest_c1_coins: 20,
      family_chest_c2_need: 25000,
      family_chest_c2_coins: 50,
      family_chest_c3_need: 50000,
      family_chest_c3_coins: 50,
      family_chest_c4_need: 80000,
      family_chest_c4_coins: 100,
      family_chest_min_contribution: 1,
      family_theme_gece_level: 1,
      family_theme_ates_level: 1,
      family_theme_orman_level: 4,
      family_theme_okyanus_level: 7,
      family_theme_altin_level: 10,
      family_theme_galaksi_level: 13,
      room_mic_min_level: 4,
      room_boss_min_level: 3,
      room_words_max: 30,
      room_cap_lv1: 50,
      room_cap_lv2: 100,
      room_cap_lv3: 200,
      room_cap_lv4: 300,
      room_cap_lv5: 500,
      room_cap_lv6: 600,
      room_cap_lv7: 800,
      room_cap_lv8: 1200,
      room_cap_lv9: 1350,
      room_cap_lv10: 1500,
      room_cap_lv11: 1750,
      room_cap_lv12: 2000,
      room_cap_lv13: 2500,
      room_cap_lv14: 3000,
      room_cap_lv15: 5000,
      rank_every_sec: 60,
      rank_afk_seat_min: 60,
      rank_afk_seat_hold_min: 15,
      rank_afk_min: 10,
      rank_min_stay_sec: 60,
      rank_users_on: 1,
      rank_users_per: 1,
      rank_users_max: 25,
      rank_voice_on: 1,
      rank_voice_per: 2,
      rank_voice_max: 20,
      rank_voice_min_sec: 30,
      rank_voice_window_min: 10,
      rank_stay_on: 1,
      rank_stay_per_min: 1,
      rank_stay_max: 20,
      rank_gift_on: 1,
      rank_gift_coins: 1000,
      rank_gift_max: 15,
      rank_gift_window_min: 30,
      rank_chat_on: 1,
      rank_chat_per: 1,
      rank_chat_max: 10,
      rank_chat_window_min: 10,
      rank_return_on: 1,
      rank_return_per: 1,
      rank_return_max: 10,
      rank_return_window_h: 24,
      rank_return_gap_min: 30,
      rel_answer_hours: 24,
      rel_refuse_cooldown_days: 3,
      rel_min_age: 18,
      rel_min_account_days: 3,
      rel_note_max: 120,
      rel_free_proposal: 1,
      rel_xp_visit: 5,
      rel_cap_visit: 5,
      rel_xp_chat: 1,
      rel_cap_chat: 10,
      rel_chat_min: 1,
      rel_xp_room: 1,
      rel_cap_room: 10,
      rel_room_unit_min: 1,
      rel_xp_voice: 20,
      rel_cap_voice: 0,
      rel_voice_min_sec: 60,
      rel_xp_task: 20,
      rel_cap_task: 20,
      rel_xp_game: 20,
      rel_cap_game: 0,
      rel_xp_memory: 15,
      rel_cap_memory: 15,
      rel_xp_event: 50,
      rel_cap_event: 0,
      rel_gift_coins: 250,
      rel_cap_gift: 375,
      rel_xp_call: 2,
      rel_cap_call: 60,
      rel_xp_day: 5,
      rel_cap_day: 5,
      rel_xp_daily_max: 500,
      rel_decay_on: 1,
      rel_loss_day: 10,
      rel_loss_visit: 10,
      rel_loss_chat: 40,
      rel_loss_call: 120,
      rel_loss_room: 20,
      rel_loss_task: 40,
      rel_loss_memory: 30,
      rel_loss_gift: 80,
      rel_gift_guard: 40,
      rel_idle_end_days: 3,
      rel_rank_w_days: 20,
      rel_rank_w_room: 20,
      rel_rank_w_chat: 15,
      rel_rank_w_task: 20,
      rel_rank_w_event: 10,
      rel_rank_w_gift: 15,
      rel_rank_room_min: 420,
      rel_rank_tasks: 14,
      rel_rank_events: 5,
      rel_rank_gift_coins: 30000,
      rel_rank_rewards: 1,
      rel_rank_award_days_week: 7,
      rel_rank_award_days_month: 30,
      rel_tasks_on: 1,
      rel_task_room_min: 20,
      rel_task_week_room_min: 120,
      rel_task_week_memories: 3,
      rel_task_week_xp: 1000,
      rel_memory_max: 280,
      rel_memory_day_max: 5,
      rel_motto_max: 60,
      rel_mic_link_on: 1,
      rel_entry_on: 1,
      rel_entry_window_sec: 30,
      rel_entry_cooldown_min: 5,
      rel_guard_churn: 3,
      rel_guard_gift_share: 80,
      rel_guard_gift_min_xp: 300,
      rel_guard_capped_days: 5,
      rel_levels: '0, 500, 1500, 5000, 15000, 45000, 60000, 90000, 135000, 200000',
      rel_level_titles: 'İlk Kıvılcım, Yakınlaşma, Gönül Bağı, Uyum, Derin Bağ, Kristal Kalp, Altın Kalp, Elmas Kalp, Sonsuz Bağ, Efsanevi Aşk',
      rel_anniversaries: '7, 30, 100, 180, 365, 500, 1000',
      rel_story_steps: '1, 7, 20, 50, 100',
      shop_auto_plans_on: 1,
      shop_plan7_pct: 35,
      shop_plan15_pct: 60,
      birthday_on: 0,
      birthday_title: BIRTHDAY_TITLE,
      birthday_body: BIRTHDAY_BODY,
      calendar_on: 0,
      medal_week_top: 3,
      medal_generous_people: 10,
      medal_friends: 20,
      title_room_level: 10,
      title_rising_charm: 5,
      title_rising_days: 30,
      event_min_room_level: 1,
      event_min_lead_minutes: 30,
      event_max_minutes: 180,
      event_max_capacity: 500,
      event_grace_minutes: 15,
      event_strike_limit: 3,
      event_block_days: 14,
      event_reminders_off: [],
      global_gift_min_price: 300_000,
      global_gift_gap_seconds: 10,
      global_gift_fx_on: 1,
      // Ücretsiz hediye (since 4 Dec 2026): a person's daily free gifts.
      free_gift_daily: 20,
      // Şanslı hediye (lucky-live-rules.mjs, since 11 Dec 2026): off until the owners switch it on.
      lucky_gifts_on: 0,
      lucky_min_wealth: 2,
      lucky_min_charm: 2,
      win_news_on: 1,
      win_news_lucky_min_x: 50,
      win_news_lucky_min_coins: 10_000,
      win_news_games_on: 1,
      win_news_games_min_coins: 10_000,
      win_news_lucky_see_wealth: 2,
      win_news_lucky_see_charm: 2,
      win_news_games_see_wealth: 6,
      win_news_games_see_charm: 6,
      win_news_rocket_on: 1,
      win_news_rocket_min_level: 1,
      dance_on: 0,
      dance_level_2: 2_000,
      dance_level_3: 10_000,
      dance_level_4: 40_000,
      dance_level_5: 100_000,
      dance_drop_minutes: 10,
      nearby_max_km: 0,
      // Destek'te yapay zekâ (support-ai-rules.mjs): off, 190 dollars in total at most.
      support_ai_on: 0,
      support_ai_total_usd: 190,
      support_ai_daily_usd: 5,
      // Otomatik mesaj and SimilarClub Sistem (auto-chat-rules.mjs): the spec's numbers (V2.0, 18 Nov 2026).
      auto_chat_off: [],
      auto_daily: 10,
      quick_daily: 10,
      opener_daily: 2,
      auto_gap_minutes: 20,
      auto_man_daily: 3,
      auto_man_gap_minutes: 120,
      auto_quiet_cut: 50,
      auto_new_days: 7,
      auto_new_weight: 40,
      auto_reply_weight: 30,
      auto_online_weight: 20,
      auto_streamer_coef: 50,
      auto_busy_pending: 3,
      auto_active_minutes: 10,
      auto_again_days: 3,
      auto_online_minutes: 15,
      template_max_chars: 200,
      template_min_chars: 5,
      reply_minutes: 5,
      reply_grace_seconds: 10,
      message_notice_min: 0,
      reply_min_chars: 4,
      perf_warn_rate: 50,
      perf_warn_min: 10,
      perf_warn_days: 3,
      perf_warn_gap_days: 3,
      auto_templates_default: DEFAULT_TEMPLATES.join('\n'),
      auto_opener_pool: DEFAULT_OPENERS.join('\n'),
      auto_quick_pool: DEFAULT_QUICK.join('\n'),
      system_notices_off: [],
      family_assistant_off: [],
      family_assistant_welcome: '👋 {ad} aileye katıldı. Hoş geldin!',
      family_assistant_rank: '🎖️ {ad} artık {rütbe}.',
      family_assistant_leader: '👑 {ad} ailenin yeni reisi. Hayırlı olsun!',
      family_assistant_level: '🎉 Ailemiz Lv.{seviye} oldu! Artık {kapasite} kişiye kadar büyüyebiliriz.',
      family_assistant_weekly: '📊 Geçen hafta {aktif} üyemiz aktifti, sıramız #{sıra} oldu. Bu hafta daha iyisi için!',
      family_assistant_anniversary: '🎂 Ailemiz bugün {yıl} yaşında! Birlikte nice yıllara.',
      family_assistant_decay_warn: '⏳ Ailemiz {gün} gündür puan kazanmadı. {kalan} gün içinde kimse katkı yapmazsa seviyemiz Lv.{seviye} olacak. Bir mesaj, bir oda ziyareti yeter!',
      family_assistant_decay: '📉 Ailemiz {gün} gün puan kazanmadığı için Lv.{seviye} oldu. Birlikte yeniden yükselelim!',
      family_growth_on: 0,
      family_axp_pct: 100,
      family_akp_visit: 10,
      family_akp_visit_cap: 10,
      family_akp_chat: 5,
      family_akp_chat_cap: 25,
      family_akp_room: 10,
      family_akp_room_cap: 60,
      family_akp_voice: 10,
      family_akp_voice_cap: 30,
      family_akp_event: 30,
      family_akp_event_cap: 60,
      family_akp_task: 20,
      family_akp_task_cap: 100,
      family_akp_newbie: 50,
      family_akp_newbie_cap: 100,
      family_akp_peers: 5,
      family_akp_peers_cap: 25,
      family_akp_gift: 5,
      family_akp_gift_cap: 50,
      family_chat_min_chars: 3,
      family_newbie_akp: 50,
      family_active_high_pct: 60,
      family_active_low_pct: 30,
      family_decay_on: 1,
      family_decay_days: 7,
      family_decay_levels: 1,
      family_decay_warn_days: 2,
      family_level_xp: '0, 5000, 15000, 35000, 75000, 150000, 300000, 600000, 1200000, 2500000',
      family_level_capacity: '30, 40, 50, 65, 80, 100, 125, 150, 200, 250',
      family_level_names: 'Yeni Yuva, Birlik, Güçlenen Aile, Köklü Aile, Büyük Aile, Saygın Aile, Seçkin Aile, Asil Aile, Efsanevi Aile, Similar Hanedanı',
      family_member_level_akp: '0, 250, 750, 1500, 3000, 6000, 12000, 25000, 50000, 100000',
      family_member_level_names: 'Yeni Üye, Yol Arkadaşı, Sadık Üye, Aile Dostu, Güvenilir Üye, Ailenin Gücü, Aile Muhafızı, Aile Onuru, Aile Yıldızı, Aile Efsanesi',
      family_compete_on: 0,
      family_app_active_target: 20,
      family_app_task_target: 5,
      family_app_social_target: 300,
      family_app_room_target: 3000,
      family_app_gift_target: 500000,
      family_app_min_members: 5,
      family_week_axp_1: 3000,
      family_week_prestige_1: 300,
      family_week_axp_2: 2000,
      family_week_prestige_2: 200,
      family_week_axp_3: 1000,
      family_week_prestige_3: 100,
      family_challenge_win_axp: 2000,
      family_challenge_play_axp: 300,
      family_challenge_win_prestige: 100,
      family_challenge_gift_pct: 10,
      family_challenge_dispute_hours: 24,
      family_rank_active_pts: 10,
      family_rank_gift_coins: 250,
      family_rank_gift_cap: 20,
      family_rank_chat_per: 5,
      family_rank_chat_cap: 10,
      family_eco_on: 0,
      family_chest_abp_1: 100,
      family_chest_abp_2: 300,
      family_chest_abp_3: 700,
      family_chest_abp_4: 1500,
      family_monument_goals: '500, 1500, 3500, 7000, 12000',
      family_monument_axp: '300, 600, 1000, 1500, 3000',
      family_monument_abp: '20, 40, 80, 120, 250',
      family_guard_on: 1,
      family_guard_every_min: 60,
      family_guard_device_accounts: 2,
      family_guard_hops: 3,
      family_guard_ring_coins: 20000,
      family_guard_reward_families: 2,
      family_guard_alert: 20,
    });
    assert.equal(EXCHANGE.usdTry, 50.62);
    assert.equal(WITHDRAW.maxDiamonds, 1_000_000);
    assert.equal(WITHDRAW.weeklyDiamonds, 10_000_000);
    assert.equal(defaultsOf({ OTP_GLOBAL_PER_HOUR: '120' }).otp_global_per_hour, 120);
    assert.equal(defaultsOf({ OTP_GLOBAL_PER_HOUR: 'çok' }).otp_global_per_hour, 300);
    assert.equal(defaultsOf({ OTP_GLOBAL_PER_HOUR: '0' }).otp_global_per_hour, 0);
    assert.deepEqual(defaultsOf({ APP_NOTICE: ' Bakım ', APP_MIN_VERSION: '1.0.3' }).notice, 'Bakım');
    assert.deepEqual(defaultsOf({ APP_MIN_VERSION: '1.0.3' }).min_version, '1.0.3');
    assert.ok(Object.isFrozen(DEFAULTS) && Object.isFrozen(REGISTRY.features_off.bounds));
    for (const [k, r] of Object.entries(REGISTRY)) assert.deepEqual(r.default, DEFAULTS[k], k);
  });

  test('only the agreed keys; never the ones that need a deploy', () => {
    assert.deepEqual(Object.keys(REGISTRY), [
      'features_off',
      'test_ids',
      'kasa_bank_ids',
      'emulator_allow_ids',
      'room_rules_notice',
      'ad_terms',
      'rival_apps',
      'notice',
      'campaign',
      'gifts_hidden',
      'shop_hidden',
      'packs_hidden',
      'pack_setup',
      'exchange_usd_try',
      'coin_value_tl',
      'jeton_wholesale_tl',
      'host_weekly_bonus',
      'diamonds_per_usd',
      'payout_usd_try',
      'withdraw_max_diamonds',
      'withdraw_weekly_diamonds',
      'withdraw_daily_diamonds',
      'sell_min_usd',
      'payout_daily_usd',
      'payout_review_usd',
      'payout_review_spike_x',
      'payout_review_new_days',
      'payout_review_ring_pct',
      'diamond_spike_hour',
      'jeton_fire_pct',
      'finance_two_person',
      'otp_global_per_hour',
      'min_version',
      'dm_price',
      'dm_photo_price',
      'dm_voice_on',
      'dm_voice_scan_on',
      'dm_voice_seconds',
      'call_voice_price',
      'call_video_price',
      'call_free',
      'call_free_seconds',
      'call_plain_voice_price',
      'call_plain_video_price',
      'match_voice_price',
      'match_video_price',
      'call_charge_after_seconds',
      'call_earn_after_seconds',
      'match_free',
      'match_free_seconds',
      'greet_daily_women',
      'featured_msg_points',
      'featured_voice_points',
      'featured_video_points',
      'featured_gift_coins',
      'heart_voice_level',
      'heart_video_level',
      'heart_msg_points',
      'heart_msg_daily',
      'heart_grace_days',
      'heart_half_days',
      'backpack_call_task',
      'rewards_off',
      'welcome_coins',
      'invite_coins',
      'invite_daily_cap',
      'games_on',
      'games_min_wealth',
      'games_min_charm',
      'provider_min_bet',
      'provider_max_bet',
      'provider_max_win_x',
      'games_provider_fee_pct',
      'orbit_house_pct',
      'orbit_max_win',
      'wind_house_pct',
      'wind_min_wealth',
      'wind_min_charm',
      'wind_free_on',
      'room_decor_off',
      'room_bg_custom_price',
      'room_bg_custom_days',
      'room_open_min_wealth',
      'room_staff_away_minutes',
      'room_empty_close_on',
      'room_empty_minutes',
      'room_admin_open',
      'boss_seat_coins',
      'room_owner_bonus_pct',
      'boss_seat_minutes',
      'dj_live_kbps',
      'room_video_on',
      'dj_live_per_room',
      'phone_sound_on',
      'family_found_price',
      'family_cashout_members',
      'family_rejoin_days',
      'family_found_min_level',
      'family_found_min_days',
      'family_rejoin_hours',
      'family_requests_max',
      'family_quota_deputy',
      'family_quota_manager',
      'family_quota_senior',
      'family_transfer_hours',
      'family_disband_hours',
      'family_pins_max',
      'family_voice_seconds',
      'family_mute_max_hours',
      'family_link_days',
      'family_perm_profile',
      'family_perm_announce',
      'family_perm_members',
      'family_perm_link',
      'family_perm_ranks',
      'family_perm_kick',
      'family_perm_log',
      'family_perm_chat',
      'family_perm_rooms',
      'family_perm_challenge',
      'family_perm_treasury',
      'private_album_price',
      'verify_payout_required',
      'withdraw_two_person',
      'payoneer_on',
      'verify_monthly_usd',
      'vip_extend_price',
      'vip_extend_days',
      'vip_extend_offer_days',
      'bond_max_cift',
      'bond_max_kin',
      'bond_max_kanka',
      'bond_pending_max',
      'bond_answer_days',
      'bond_cooldown_days',
      'bond_talk_daily',
      'bond_drop_pct',
      'bond_drop_flat',
      'bond_idle_end_days',
      'bond_idle_warn_days',
      'guard_coins_per_point',
      'guard_day_min_points',
      'guard_drop_points',
      'guard_list_max',
      'guard_threshold_max',
      'guard_threshold_days',
      'mark_hours',
      'room_video_from',
      'family_owner_streamer_ends',
      'woman_verify_from',
      'woman_earn_from',
      'bond_levels',
      'family_rank_names',
      'family_categories',
      'family_task_chat_power',
      'family_task_room_power',
      'family_task_room_goal',
      'family_task_newbie_power',
      'family_task_checkin_power',
      'family_task_roomgift_power',
      'family_task_roomgift_per',
      'family_task_cp_power',
      'family_task_cp_per',
      'family_task_chatgift_power',
      'family_task_chatgift_per',
      'family_chest_c1_need',
      'family_chest_c1_coins',
      'family_chest_c2_need',
      'family_chest_c2_coins',
      'family_chest_c3_need',
      'family_chest_c3_coins',
      'family_chest_c4_need',
      'family_chest_c4_coins',
      'family_chest_min_contribution',
      'family_theme_gece_level',
      'family_theme_ates_level',
      'family_theme_orman_level',
      'family_theme_okyanus_level',
      'family_theme_altin_level',
      'family_theme_galaksi_level',
      'room_mic_min_level',
      'room_boss_min_level',
      'room_words_max',
      'room_cap_lv1',
      'room_cap_lv2',
      'room_cap_lv3',
      'room_cap_lv4',
      'room_cap_lv5',
      'room_cap_lv6',
      'room_cap_lv7',
      'room_cap_lv8',
      'room_cap_lv9',
      'room_cap_lv10',
      'room_cap_lv11',
      'room_cap_lv12',
      'room_cap_lv13',
      'room_cap_lv14',
      'room_cap_lv15',
      'rank_every_sec',
      'rank_min_stay_sec',
      'rank_afk_min',
      'rank_users_on',
      'rank_users_max',
      'rank_users_per',
      'rank_voice_on',
      'rank_voice_max',
      'rank_voice_per',
      'rank_voice_min_sec',
      'rank_voice_window_min',
      'rank_stay_on',
      'rank_stay_max',
      'rank_stay_per_min',
      'rank_gift_on',
      'rank_gift_max',
      'rank_gift_coins',
      'rank_gift_window_min',
      'rank_chat_on',
      'rank_chat_max',
      'rank_chat_per',
      'rank_chat_window_min',
      'rank_return_on',
      'rank_return_max',
      'rank_return_per',
      'rank_return_window_h',
      'rank_return_gap_min',
      'rank_afk_seat_min',
      'rank_afk_seat_hold_min',
      'rel_answer_hours',
      'rel_refuse_cooldown_days',
      'rel_min_age',
      'rel_min_account_days',
      'rel_note_max',
      'rel_free_proposal',
      'rel_xp_visit',
      'rel_cap_visit',
      'rel_xp_chat',
      'rel_cap_chat',
      'rel_chat_min',
      'rel_xp_room',
      'rel_cap_room',
      'rel_room_unit_min',
      'rel_xp_voice',
      'rel_cap_voice',
      'rel_voice_min_sec',
      'rel_xp_task',
      'rel_cap_task',
      'rel_xp_game',
      'rel_cap_game',
      'rel_xp_memory',
      'rel_cap_memory',
      'rel_xp_event',
      'rel_cap_event',
      'rel_gift_coins',
      'rel_cap_gift',
      'rel_xp_call',
      'rel_cap_call',
      'rel_xp_day',
      'rel_cap_day',
      'rel_xp_daily_max',
      'rel_decay_on',
      'rel_loss_day',
      'rel_loss_visit',
      'rel_loss_chat',
      'rel_loss_call',
      'rel_loss_room',
      'rel_loss_task',
      'rel_loss_memory',
      'rel_loss_gift',
      'rel_gift_guard',
      'rel_idle_end_days',
      'rel_rank_w_days',
      'rel_rank_w_room',
      'rel_rank_w_chat',
      'rel_rank_w_task',
      'rel_rank_w_event',
      'rel_rank_w_gift',
      'rel_rank_room_min',
      'rel_rank_tasks',
      'rel_rank_events',
      'rel_rank_gift_coins',
      'rel_rank_rewards',
      'rel_rank_award_days_week',
      'rel_rank_award_days_month',
      'rel_tasks_on',
      'rel_task_room_min',
      'rel_task_week_room_min',
      'rel_task_week_memories',
      'rel_task_week_xp',
      'rel_memory_max',
      'rel_memory_day_max',
      'rel_motto_max',
      'rel_mic_link_on',
      'rel_entry_on',
      'rel_entry_window_sec',
      'rel_entry_cooldown_min',
      'rel_guard_churn',
      'rel_guard_gift_share',
      'rel_guard_gift_min_xp',
      'rel_guard_capped_days',
      'rel_levels',
      'rel_level_titles',
      'rel_anniversaries',
      'rel_story_steps',
      'shop_auto_plans_on',
      'shop_plan7_pct',
      'shop_plan15_pct',
      'birthday_on',
      'birthday_title',
      'birthday_body',
      'calendar_on',
      'medal_week_top',
      'medal_generous_people',
      'medal_friends',
      'title_room_level',
      'title_rising_charm',
      'title_rising_days',
      'event_min_room_level',
      'event_min_lead_minutes',
      'event_max_minutes',
      'event_max_capacity',
      'event_grace_minutes',
      'event_strike_limit',
      'event_block_days',
      'event_reminders_off',
      'global_gift_min_price',
      'global_gift_gap_seconds',
      'global_gift_fx_on',
      'free_gift_daily',
      'lucky_gifts_on',
      'lucky_min_wealth',
      'lucky_min_charm',
      'win_news_on',
      'win_news_lucky_min_x',
      'win_news_lucky_min_coins',
      'win_news_games_on',
      'win_news_games_min_coins',
      'win_news_lucky_see_wealth',
      'win_news_lucky_see_charm',
      'win_news_games_see_wealth',
      'win_news_games_see_charm',
      'win_news_rocket_on',
      'win_news_rocket_min_level',
      'dance_on',
      'dance_level_2',
      'dance_level_3',
      'dance_level_4',
      'dance_level_5',
      'dance_drop_minutes',
      'nearby_max_km',
      'support_ai_on',
      'support_ai_total_usd',
      'support_ai_daily_usd',
      'auto_chat_off',
      'auto_daily',
      'quick_daily',
      'opener_daily',
      'auto_gap_minutes',
      'auto_man_daily',
      'auto_man_gap_minutes',
      'auto_quiet_cut',
      'auto_new_days',
      'auto_new_weight',
      'auto_reply_weight',
      'auto_online_weight',
      'auto_streamer_coef',
      'auto_busy_pending',
      'auto_active_minutes',
      'auto_again_days',
      'auto_online_minutes',
      'template_max_chars',
      'template_min_chars',
      'reply_minutes',
      'reply_grace_seconds',
      'message_notice_min',
      'reply_min_chars',
      'perf_warn_rate',
      'perf_warn_min',
      'perf_warn_days',
      'perf_warn_gap_days',
      'auto_templates_default',
      'auto_opener_pool',
      'auto_quick_pool',
      'system_notices_off',
      'family_assistant_off',
      'family_assistant_welcome',
      'family_assistant_rank',
      'family_assistant_leader',
      'family_assistant_level',
      'family_assistant_weekly',
      'family_assistant_anniversary',
      'family_assistant_decay_warn',
      'family_assistant_decay',
      'family_growth_on',
      'family_axp_pct',
      'family_akp_visit',
      'family_akp_visit_cap',
      'family_akp_chat',
      'family_akp_chat_cap',
      'family_akp_room',
      'family_akp_room_cap',
      'family_akp_voice',
      'family_akp_voice_cap',
      'family_akp_event',
      'family_akp_event_cap',
      'family_akp_task',
      'family_akp_task_cap',
      'family_akp_newbie',
      'family_akp_newbie_cap',
      'family_akp_peers',
      'family_akp_peers_cap',
      'family_akp_gift',
      'family_akp_gift_cap',
      'family_chat_min_chars',
      'family_newbie_akp',
      'family_active_high_pct',
      'family_active_low_pct',
      'family_decay_on',
      'family_decay_days',
      'family_decay_levels',
      'family_decay_warn_days',
      'family_level_xp',
      'family_level_capacity',
      'family_level_names',
      'family_member_level_akp',
      'family_member_level_names',
      'family_compete_on',
      'family_app_active_target',
      'family_app_task_target',
      'family_app_social_target',
      'family_app_room_target',
      'family_app_gift_target',
      'family_app_min_members',
      'family_week_axp_1',
      'family_week_prestige_1',
      'family_week_axp_2',
      'family_week_prestige_2',
      'family_week_axp_3',
      'family_week_prestige_3',
      'family_challenge_win_axp',
      'family_challenge_play_axp',
      'family_challenge_win_prestige',
      'family_challenge_gift_pct',
      'family_challenge_dispute_hours',
      'family_rank_active_pts',
      'family_rank_gift_coins',
      'family_rank_gift_cap',
      'family_rank_chat_per',
      'family_rank_chat_cap',
      'family_eco_on',
      'family_chest_abp_1',
      'family_chest_abp_2',
      'family_chest_abp_3',
      'family_chest_abp_4',
      'family_monument_goals',
      'family_monument_axp',
      'family_monument_abp',
      'family_guard_on',
      'family_guard_every_min',
      'family_guard_device_accounts',
      'family_guard_hops',
      'family_guard_ring_coins',
      'family_guard_reward_families',
      'family_guard_alert',
      'emulator_block_on',
      'integrity_on',
      'ios_mark_on',
      'android_mark_on',
      'drm_alert_on',
      'drm_block_on',
      'admin_site',
    ]);
    for (const k of ['need_level', 'need_points', 'min_age', 'lucky_min_age', 'coin_diamond_ratio', 'lock_hours', 'test_daily', 'allow_test_topup', 'gift_prices', 'pack_prices', 'pack_coins', 'product_ids', 'sms_provider', '__proto__', 'constructor', 'toString']) {
      assert.ok(!Object.hasOwn(REGISTRY, k), k);
      refused(() => validate(k, 1), /Bilinmeyen ayar/);
    }
    for (const r of Object.values(REGISTRY)) assert.ok(r.label && r.help && r.group && r.type && r.field, r.label);
  });
});

describe('validate', () => {
  test('null is the default; undefined and wrong types are refused', () => {
    for (const k of Object.keys(REGISTRY)) {
      assert.equal(validate(k, null), null, k);
      refused(() => validate(k, undefined), /değer gerekli/);
    }
    refused(() => validate('features_off', 'gifts'), /liste/);
    refused(() => validate('notice', 5), /metin/);
    refused(() => validate('exchange_usd_try', '50'), /sayı/);
    refused(() => validate('withdraw_max_diamonds', '100000'));
    refused(() => validate('campaign', []), /eksik/);
    refused(() => validate('min_version', 103), /1\.2\.3/);
  });

  test('sets: known ids, no doubles, kept in catalog order, empty = null', () => {
    assert.deepEqual(validate('features_off', ['dm', 'gifts']), ['gifts', 'dm']);
    assert.equal(validate('features_off', []), null);
    assert.deepEqual(validate('features_off', FEATURES), FEATURES);
    refused(() => validate('features_off', ['gifts', 'gifts']), /iki kez/);
    refused(() => validate('features_off', ['casino']), /bilinmeyen/);
    for (const k of ['casino_off', 'lucky_bags_open', 'rocket_house_pct']) assert.equal(k in REGISTRY, false, k);
    // A save names only today's features; a stored list may still name one dropped since (Oyunlar, 30 Nov 2026).
    refused(() => validate('features_off', ['games', 'dm']), /bilinmeyen/);
    assert.deepEqual(validate('features_off', ['games', 'dm'], { stored: true }), ['dm']);
    assert.equal(validate('features_off', ['games'], { stored: true }), null);
    assert.deepEqual([...snapshotOf([{ key: 'features_off', value: ['games', 'gifts'] }], {}).featuresOff], ['gifts']);
    assert.equal(FEATURES.includes('games'), false);
    assert.deepEqual(validate('gifts_hidden', ['g3', 'g1']), ['g1', 'g3']);
    refused(() => validate('gifts_hidden', ['g999']), /bilinmeyen/);
    refused(() => validate('gifts_hidden', [1]), /bilinmeyen/);
    assert.equal(validate('gifts_hidden', [...GIFTS.keys()]).length, 76);
    const eight = PACKS.slice(0, 8).map((p) => p.id);
    assert.deepEqual(validate('packs_hidden', eight), eight);
    refused(() => validate('packs_hidden', PACKS.map((p) => p.id)), /En az bir paket/);
    refused(() => validate('packs_hidden', ['coins_1000']), /bilinmeyen/);
    assert.deepEqual(validate('shop_hidden', ['noble-1', 'fr-neon']), ['fr-neon', 'noble-1']);
    refused(() => validate('shop_hidden', ['fr-yok']), /bilinmeyen/);
    assert.equal(validate('shop_hidden', [...SHOP.keys()]).length, SHOP.size);
  });

  test('the emergency stop of older admin apps (all five money features) switches Mağaza off too', () => {
    assert.deepEqual(validate('features_off', MONEY_STOP), ['gifts', 'topup', 'exchange', 'jeton', 'withdraw', 'shop']);
    assert.deepEqual(validate('features_off', [...MONEY_STOP, 'dm']), ['gifts', 'topup', 'exchange', 'jeton', 'dm', 'withdraw', 'shop']);
    // Four of five: no stop, so the shop stays as chosen.
    assert.deepEqual(validate('features_off', MONEY_STOP.slice(1)), ['topup', 'exchange', 'jeton', 'withdraw']);
    assert.deepEqual(validate('features_off', ['shop']), ['shop']);
    // Stored rows parse the same way, so an older stop already saved covers the shop as well.
    assert.ok(snapshotOf([{ key: 'features_off', value: MONEY_STOP, v: 1 }], {}).featuresOff.has('shop'));
    assert.match(impactOf('features_off', [], validate('features_off', MONEY_STOP), { raw: MONEY_STOP }), /Mağaza da kapalı kalır/);
    assert.match(impactOf('features_off', [], ['shop'], { raw: ['shop'] }), /Mağazadan alım durur/);
  });

  test('notice: trimmed, at most 300, line breaks only', () => {
    assert.equal(validate('notice', '  Bakım var\nyarın  '), 'Bakım var\nyarın');
    assert.equal(validate('notice', ''), '');
    assert.equal(validate('notice', 'ş'.repeat(300)).length, 300);
    refused(() => validate('notice', 'x'.repeat(301)), /300/);
    refused(() => validate('notice', 'a\u0007b'), /özel karakter/);
  });

  test('odaya giriş uyarısı: varsayılan kısa metin, boş olamaz, en çok 400, şans oyunu sözü yok', () => {
    assert.equal(validate('test_ids', ' 10100002,10100010  10100002 '), '10100002, 10100010');
    assert.equal(validate('test_ids', ''), '');
    assert.equal(snapshotOf([]).testIds, '');
    refused(() => validate('test_ids', '10100002, abc'), /6–12 rakam/);
    refused(() => validate('test_ids', '12345'), /6–12 rakam/);
    refused(() => validate('test_ids', Array.from({ length: 21 }, (_, i) => String(10100000 + i)).join(',')), /en çok 20/);
    assert.equal(DEFAULTS.room_rules_notice, 'Müstehcen, şiddet içeren ve yasa dışı içerik yasak. Görürsen kişinin kartından şikâyet et.');
    assert.equal(snapshotOf([]).roomRulesNotice, DEFAULTS.room_rules_notice);
    assert.equal(validate('room_rules_notice', '  Kurallara uy.  '), 'Kurallara uy.');
    assert.equal(validate('room_rules_notice', 'ş'.repeat(400)).length, 400);
    refused(() => validate('room_rules_notice', '   '), /boş/);
    refused(() => validate('room_rules_notice', 'x'.repeat(401)), /400/);
    refused(() => validate('room_rules_notice', 'Kumar yasak.'), /şans oyunu/);
    refused(() => validate('room_rules_notice', 'Şanslı ol'), /şans oyunu/);
  });

  test('campaign: 5–50 in steps of 5, starts within 30 days, lasts 1 h – 14 days', () => {
    assert.deepEqual(validate('campaign', camp({ label: '  Bayram ', startsAt: '2026-11-05T16:00:00+03:00' }), { now: NOW }), { percent: 20, startsAt: '2026-11-05T13:00:00.000Z', endsAt: iso(NOW + 49 * H), label: 'Bayram' });
    for (const p of [5, 25, 50]) assert.equal(validate('campaign', camp({ percent: p }), { now: NOW }).percent, p);
    for (const p of [0, 4, 7, 55, 20.5, '20']) refused(() => validate('campaign', camp({ percent: p }), { now: NOW }), /yüzdesi/);
    validate('campaign', camp({ startsAt: iso(NOW - 4 * 60_000) }), { now: NOW });
    refused(() => validate('campaign', camp({ startsAt: iso(NOW - 6 * 60_000) }), { now: NOW }), /30 gün/);
    refused(() => validate('campaign', camp({ startsAt: iso(NOW + 31 * 24 * H), endsAt: iso(NOW + 32 * 24 * H) }), { now: NOW }), /30 gün/);
    validate('campaign', camp({ endsAt: iso(NOW + 2 * H) }), { now: NOW });
    refused(() => validate('campaign', camp({ endsAt: iso(NOW + 2 * H - 1000) }), { now: NOW }), /1 saat/);
    validate('campaign', camp({ endsAt: iso(NOW + H + 14 * 24 * H) }), { now: NOW });
    refused(() => validate('campaign', camp({ endsAt: iso(NOW + H + 14 * 24 * H + 1000) }), { now: NOW }), /14 gün/);
    refused(() => validate('campaign', camp({ startsAt: 'yarın' }), { now: NOW }), /zaman/);
    refused(() => validate('campaign', camp({ startsAt: '2026-11-05' }), { now: NOW }), /zaman/);
    refused(() => validate('campaign', camp({ label: 'ab' }), { now: NOW }), /adı/);
    refused(() => validate('campaign', camp({ label: 'x'.repeat(41) }), { now: NOW }), /adı/);
    // A saved campaign (or a rollback to one) is not compared with now.
    assert.equal(validate('campaign', camp({ startsAt: iso(NOW - 90 * 24 * H), endsAt: iso(NOW - 89 * 24 * H) }), { now: NOW, stored: true }).percent, 20);
  });

  test('exchange rate: 40.00–75.00, two decimals', () => {
    assert.equal(validate('exchange_usd_try', 40), 40);
    assert.equal(validate('exchange_usd_try', 75), 75);
    assert.equal(validate('exchange_usd_try', 51.25), 51.25);
    for (const r of [39.99, 75.01, 498, 0, -50, NaN, Infinity]) refused(() => validate('exchange_usd_try', r));
    refused(() => validate('exchange_usd_try', 50.123), /ondalık/);
  });

  test('withdrawal limits: steps of 10,000, never above today', () => {
    assert.equal(validate('withdraw_max_diamonds', 1_000_000), 1_000_000);
    assert.equal(validate('withdraw_max_diamonds', 10_000), 10_000);
    refused(() => validate('withdraw_max_diamonds', 1_010_000), /1\.000\.000/);
    refused(() => validate('withdraw_max_diamonds', 5_000));
    refused(() => validate('withdraw_max_diamonds', 1_234_567), /katı/);
    assert.equal(validate('withdraw_weekly_diamonds', 10_000_000), 10_000_000);
    refused(() => validate('withdraw_weekly_diamonds', 10_010_000));
    refused(() => validate('withdraw_weekly_diamonds', 1e7 + 0.5));
  });

  test('SMS cap 0–2000 and the version pattern', () => {
    assert.equal(validate('otp_global_per_hour', 0), 0);
    assert.equal(validate('otp_global_per_hour', 2000), 2000);
    refused(() => validate('otp_global_per_hour', 2001));
    refused(() => validate('otp_global_per_hour', -1));
    refused(() => validate('otp_global_per_hour', 1.5));
    assert.equal(validate('min_version', ' 1.4.0 '), '1.4.0');
    assert.equal(validate('min_version', '2'), '2');
    for (const v of ['v1.4', '1.4.0-beta', '1.2.3.4', '', '1.'.repeat(11) + '1']) refused(() => validate('min_version', v), /1\.2\.3/);
  });
});

describe('save rules', () => {
  test('the rate moves at most ±10 % per save, also when going back to the default', () => {
    checkChange('exchange_usd_try', 49.8, 54.78);
    // Jeton değeri and the wholesale price (24 Nov 2026): TL per 1.000 coins, two decimals, at most 50 % per save.
    for (const key of ['coin_value_tl', 'jeton_wholesale_tl']) {
      assert.equal(validate(key, 220), 220);
      assert.equal(validate(key, 219.99), 219.99);
      refused(() => validate(key, 220.555), /2 ondalık/);
      refused(() => validate(key, 0.5), /1,00 ile 5\.000,00/);
      refused(() => validate(key, '220'), /sayı/);
      checkChange(key, 220, 330);
      checkChange(key, 220, 110);
      refused(() => checkChange(key, 220, 2200), /en çok %50.*110,00–330,00/);
      refused(() => checkChange(key, 220, 22), /en çok %50/);
      assert.equal(isBig(key, 220, 231), false);
      assert.equal(isBig(key, 220, 231.01), true);
    }
    // A retired pack is not a choice any more; a stored list or setup that names one still reads.
    refused(() => validate('packs_hidden', ['p9']), /bilinmeyen seçim/);
    assert.deepEqual(validate('packs_hidden', ['p9', 'p2'], { stored: true }), ['p2']);
    const kept = validate('pack_setup', { p2: { extra: 500, first: null, order: 1 }, p1: { extra: 0, first: 0, order: 2 }, p9: { extra: 9, first: null, order: 3 } }, { stored: true });
    assert.deepEqual(Object.keys(kept), ['p2', 'p1', 'p10', 'p11', 'p3', 'p12', 'p4', 'p13', 'p5']);
    assert.deepEqual([kept.p2, kept.p1, kept.p13], [{ extra: 500, first: null, order: 1 }, { extra: 0, first: 0, order: 2 }, { extra: 0, first: null, order: 8 }]);
    checkChange('exchange_usd_try', 49.8, 44.82);
    refused(() => checkChange('exchange_usd_try', 49.8, 54.79), /%10.*44,82–54,78/);
    refused(() => checkChange('exchange_usd_try', 49.8, 44.81), /%10/);
    refused(() => checkChange('exchange_usd_try', 60, 49.8, { raw: null }), /%10/);
    checkChange('exchange_usd_try', 54, 49.8, { raw: null });
  });

  test('a forced version must already be on enough phones: one that is not in the store locks everyone out', () => {
    const phones = [{ platform: 'android', version: '1.3.0', n: 180 }, { platform: 'android', version: '1.4.0', n: 19 }];
    refused(() => checkChange('min_version', null, '1.4.0', {}), /0 Android/);
    refused(() => checkChange('min_version', '1.3.0', '1.4.0', { phones }), /1\.4\.0.*19 Android.*en az 20.*Google Play/);
    // A slip of the finger is a version nobody has.
    refused(() => checkChange('min_version', '1.3.0', '14.0', { phones }), /0 Android/);
    checkChange('min_version', '1.3.0', '1.4.0', { phones: [...phones, { platform: 'android', version: '1.4.1', n: 1 }] });
    checkChange('min_version', null, '1.3', { phones });
    // Lowering or lifting it locks nobody, whatever the phones have.
    checkChange('min_version', '1.4.0', '1.0.0', { phones: [] });
    // Back to .env's version: not the admin's pick.
    checkChange('min_version', '1.3.0', '9.0.0', { raw: null });
    checkChange('min_version', '1.3.0', null, {});
    // With an App Store page iPhones are held too (features.mjs), so they need the version as well.
    const env = { updateUrlIos: 'https://apps.apple.com/app/id1' };
    const both = [{ platform: 'android', version: '1.4.0', n: 50 }, { platform: 'ios', version: '1.3.0', n: 30 }];
    checkChange('min_version', '1.3.0', '1.4.0', { phones: both });
    refused(() => checkChange('min_version', '1.3.0', '1.4.0', { phones: both, env }), /0 iPhone.*App Store/);
  });

  test('the preview says how many phones a forced version holds', () => {
    const phones = [{ platform: 'android', version: '1.3.0', n: 12 }, { platform: 'android', version: '1.4.0', n: 180 }, { platform: 'ios', version: '1.3.0', n: 19 }];
    const held = impactOf('min_version', null, '1.4.0', { raw: '1.4.0', phones });
    assert.match(held, /192 Android telefondan 12/);
    assert.match(held, /iPhone’lar etkilenmez/);
    const both = impactOf('min_version', null, '1.4.0', { raw: '1.4.0', phones, env: { updateUrlIos: 'https://apps.apple.com/app/id1' } });
    assert.match(both, /19 iPhone telefondan 19/);
    assert.doesNotMatch(both, /etkilenmez/);
  });

  test('which changes need "emin misin?"', () => {
    assert.equal(isBig('exchange_usd_try', 49.8, 51.29), false);
    assert.equal(isBig('exchange_usd_try', 49.8, 51.3), true);
    assert.equal(isBig('exchange_usd_try', 49.8, 48.31), false);
    assert.equal(isBig('exchange_usd_try', 49.8, 48.3), true);
    assert.equal(isBig('exchange_usd_try', 60, null), false);
    assert.equal(isBig('campaign', null, camp({ percent: 25 })), false);
    assert.equal(isBig('campaign', null, camp({ percent: 30 })), true);
    assert.equal(isBig('campaign', camp({ percent: 30 }), null), false);
    assert.equal(isBig('min_version', null, '1.0.0'), true);
    assert.equal(isBig('min_version', '1.0.0', null), false);
    assert.equal(isBig('gifts_hidden', [], ['g1', 'g2', 'g3', 'g4', 'g5']), false);
    assert.equal(isBig('gifts_hidden', [], ['g1', 'g2', 'g3', 'g4', 'g5', 'g6']), true);
    assert.equal(isBig('gifts_hidden', ['g1', 'g2'], ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7']), false);
    assert.equal(isBig('otp_global_per_hour', 300, 1000), false);
    assert.equal(isBig('otp_global_per_hour', 300, 1001), true);
    assert.equal(isBig('features_off', [], FEATURES), false);
    const six = [...SHOP.keys()].slice(0, 6);
    assert.equal(isBig('shop_hidden', [], six.slice(0, 5)), false);
    assert.equal(isBig('shop_hidden', [], six), true);
    assert.equal(isBig('shop_hidden', six.slice(0, 2), [...six, 'noble-1']), false);
    assert.equal(isBig('withdraw_max_diamonds', 5e6, 50_000), false);
  });

  test('preview text: numbers from the real exchange sum, the effect of a switch', () => {
    const t = impactOf('exchange_usd_try', 49.8, 54.78);
    assert.ok(t.startsWith(`10.000 💎 = ${exchangeCoins(10_000, 49.8).toLocaleString('tr-TR')} → `), t);
    assert.match(t, /\+%10,0/);
    assert.match(impactOf('exchange_usd_try', 49.8, 45), /eski uygulamalar/);
    const off = impactOf('features_off', ['dm'], ['gifts', 'dm'], { env: { featuresOff: ['dm'] }, raw: ['gifts'] });
    assert.match(off, /Yeni hediye gönderimi durur\. Eski uygulamalar "Bu özellik geçici olarak kapalı" mesajı görür\./);
    assert.match(off, /Sunucu ayarında kapalı kalır: Mesajlar/);
    assert.match(impactOf('campaign', null, validate('campaign', camp(), { now: NOW }), { now: NOW }), /^%20 kampanya "Bayram": 50\.000 jetonluk paket alan \+10\.000 kampanya jetonu alır\./);
    assert.match(impactOf('gifts_hidden', [], ['g1']), /Gizlenir: Gül/);
    assert.match(impactOf('packs_hidden', [], ['p1']), /1\.000 jeton/);
    assert.match(impactOf('shop_hidden', [], ['fr-neon']), /Mağazada gizlenir: Ses Halkası/);
    assert.match(impactOf('shop_hidden', ['fr-neon'], []), /yeniden satılır: Ses Halkası/);
    assert.match(impactOf('otp_global_per_hour', 300, 0), /SMS ile giriş kodu gönderimi durur/);
    assert.match(impactOf('withdraw_weekly_diamonds', 1e7, 1e6, { next: { withdraw_max_diamonds: 5e6 } }), /tek talepte de en çok bu kadar istenebilir/);
    assert.match(impactOf('withdraw_max_diamonds', 5e6, 1e6, { next: { withdraw_weekly_diamonds: 6e5 } }), /tek talepte en çok 600\.000 💎 istenebilir/);
    assert.match(impactOf('min_version', null, '1.4.0', { raw: '1.4.0' }), /1\.4\.0 sürümünden eski/);
  });
});

describe('Oda süslemesi', () => {
  test('a switch for each paid part, the price in hundreds, 1–90 days', () => {
    assert.deepEqual(REGISTRY.room_decor_off.bounds.options, ['custom', 'paid']);
    assert.deepEqual(validate('room_decor_off', ['paid', 'custom']), ['custom', 'paid']);
    assert.equal(validate('room_decor_off', []), null);
    refused(() => validate('room_decor_off', ['free']), /bilinmeyen/);
    assert.equal(validate('room_bg_custom_price', 7_500), 7_500);
    for (const v of [0, 50, 5_050, 100_100, '5000', 5_000.5]) refused(() => validate('room_bg_custom_price', v), /Özel süsleme ücreti/);
    assert.equal(validate('room_bg_custom_days', 7), 7);
    for (const v of [0, 91, 1.5]) refused(() => validate('room_bg_custom_days', v), /Özel süsleme süresi/);
    // A price that more than doubles or halves asks again; the days never do.
    assert.deepEqual([isBig('room_bg_custom_price', 5_000, 10_000), isBig('room_bg_custom_price', 5_000, 10_100), isBig('room_bg_custom_price', 5_000, 2_400), isBig('room_bg_custom_price', 5_000, null)], [false, true, true, false]);
    assert.equal(isBig('room_bg_custom_days', 30, 90), false);
    assert.equal(impactOf('room_bg_custom_price', 5_000, 7_000), 'Özel süsleme 5.000 → 7.000 jeton.');
    assert.match(impactOf('room_decor_off', [], ['custom']), /Yeni özel süsleme satın alınamaz/);
    assert.match(impactOf('room_decor_off', ['custom'], []), /Yeniden açılır: Özel süsleme/);
    const s = snapshotOf([{ key: 'room_decor_off', value: ['paid'] }, { key: 'room_bg_custom_price', value: 6_000 }, { key: 'room_bg_custom_days', value: 500 }]);
    assert.deepEqual([[...s.roomDecorOff], s.roomBgCustomPrice, s.roomBgCustomDays, s.invalid], [['paid'], 6_000, 30, ['room_bg_custom_days']]);
    assert.deepEqual([[...snapshotOf().roomDecorOff], snapshotOf().roomBgCustomPrice, snapshotOf().roomBgCustomDays], [[], 5_000, 30]);
  });
});

describe('Odalar', () => {
  test('yetkilisiz oda 1–60 dakika; patron koltuğu binlik jeton ve 1–60 dakika', () => {
    // Oda sahibi bonusu: 0 now, nothing higher until the server pays one.
    assert.equal(validate('room_owner_bonus_pct', 0), 0);
    refused(() => validate('room_owner_bonus_pct', 10), /Oda sahibi bonusu/);
    for (const k of ['room_open_min_wealth', 'room_staff_away_minutes', 'room_empty_close_on', 'room_empty_minutes', 'room_admin_open', 'boss_seat_coins', 'room_owner_bonus_pct', 'boss_seat_minutes', 'dj_live_kbps', 'room_video_on', 'dj_live_per_room', 'phone_sound_on']) assert.equal(REGISTRY[k].group, 'Odalar', k);
    assert.equal(validate('phone_sound_on', 0), 0);
    refused(() => validate('phone_sound_on', 2), /Telefon sesini odaya verme/);
    assert.equal(impactOf('phone_sound_on', 1, 0), 'Telefon sesini odaya verme: açık → kapalı.');
    // DJ modu: 0 turns it off; at most 192 kbps, at most 4 at once in a room.
    assert.equal(validate('dj_live_kbps', 0), 0);
    refused(() => validate('dj_live_kbps', 256), /DJ modu/);
    refused(() => validate('dj_live_per_room', 0), /DJ modu/);
    assert.equal(impactOf('dj_live_kbps', 96, 0), 'DJ modu kapatıldı (96 kbps idi).');
    assert.equal(impactOf('dj_live_kbps', 0, 128), 'DJ modu 128 kbps ile açıldı.');
    // The same 0 for the other prices that close something.
    assert.equal(impactOf('private_album_price', 500, 0), 'Özel albüm kapatıldı (500 jetondu).');
    assert.equal(impactOf('vip_extend_price', 0, 5000), 'VIP koruma dönemi fiyatı 0 → 5.000 jeton.');
    assert.equal(impactOf('vip_extend_price', 5000, 0), 'VIP koruma dönemi kapatıldı (5.000 jetondu).');
    // 0: an unattended room never closes (owners, 24 Dec 2026).
    for (const v of [0, 1, 60]) assert.equal(validate('room_staff_away_minutes', v), v);
    for (const v of [-1, 61, 2.5, '5']) refused(() => validate('room_staff_away_minutes', v), /Yetkilisiz oda/);
    assert.equal(validate('boss_seat_coins', 50_000), 50_000);
    for (const v of [999, 25_500, 1_001_000]) refused(() => validate('boss_seat_coins', v), /Patron koltuğu: tek seferde en az 1\.000–1\.000\.000 jeton arasında, 1\.000'in katı/);
    assert.equal(validate('boss_seat_minutes', 60), 60);
    refused(() => validate('boss_seat_minutes', 0), /Patron koltuğu süresi/);
    // Closing sooner than 3 minutes, or a seat price that more than doubles or halves, asks again.
    assert.deepEqual([isBig('room_staff_away_minutes', 5, 3), isBig('room_staff_away_minutes', 5, 2), isBig('room_staff_away_minutes', 5, null), isBig('room_staff_away_minutes', 5, 0)], [false, true, false, true]);
    assert.deepEqual([isBig('boss_seat_coins', 25_000, 50_000), isBig('boss_seat_coins', 25_000, 51_000), isBig('boss_seat_coins', 25_000, 12_000)], [false, true, true]);
    assert.equal(isBig('boss_seat_minutes', 10, 1), false);
    assert.equal(impactOf('room_staff_away_minutes', 5, 10), 'Yetkilisiz kalan oda 5 → 10 dakika sonra kapanır.');
    assert.equal(impactOf('room_staff_away_minutes', 5, 0), 'Yetkilisiz kalan oda artık kendiliğinden kapanmaz (önce 5 dakika sonra kapanıyordu).');
    assert.equal(impactOf('room_staff_away_minutes', 0, 5), 'Yetkilisiz kalan oda 5 dakika sonra kapanır (önce hiç kapanmıyordu).');
    // Boş oda (owners, 26 Dec 2026): a switch and its own minutes, up to a day.
    for (const v of [1, 60, 1440]) assert.equal(validate('room_empty_minutes', v), v);
    for (const v of [0, 1441, 2.5]) refused(() => validate('room_empty_minutes', v), /Boş oda/);
    refused(() => validate('room_empty_close_on', 2), /Boş oda/);
    assert.equal(impactOf('room_empty_close_on', 0, 1), 'Boş oda kendiliğinden kapanır: kapalı → açık.');
    assert.equal(impactOf('room_empty_minutes', 5, 30), 'İçinde kimse kalmayan oda 5 → 30 dakika sonra kapanır.');
    assert.equal(impactOf('boss_seat_coins', 25_000, 30_000), 'Boş koltuğa oturmak için tek seferde 25.000 → 30.000 jeton.');
    assert.equal(impactOf('boss_seat_minutes', 10, 15), 'Patron koltuğunda oturma ve uzatma 10 → 15 dakika.');
    const s = snapshotOf([{ key: 'boss_seat_coins', value: 40_000 }, { key: 'room_staff_away_minutes', value: 90 }]);
    assert.deepEqual([s.bossSeatCoins, s.bossSeatMinutes, s.roomStaffAwayMinutes, s.invalid], [40_000, 10, 5, ['room_staff_away_minutes']]);
  });
});

describe('Görüntülü mikrofonlar: kendiliğinden açılma günü', () => {
  const KEY = 'room_video_from';
  test('gün, boş ya da varsayılan; en erken yarın; kaldırmak her zaman olur', () => {
    assert.equal(REGISTRY[KEY].group, 'Görüntülü mikrofonlar');
    assert.equal(validate(KEY, '18.01.2027'), '2027-01-18');
    assert.equal(validate(KEY, ''), '');
    assert.equal(validate(KEY, null), null);
    refused(() => validate(KEY, '31.02.2027'), /geçerli bir tarih/);
    refused(() => validate(KEY, 20270118), /tarih olmalı/);
    assert.deepEqual([snapshotOf([]).roomVideoFrom, snapshotOf([{ key: KEY, value: '' }]).roomVideoFrom, snapshotOf([{ key: KEY, value: '2027-01-18' }]).roomVideoFrom], [null, null, '2027-01-18']);
    // NOW is 5 Nov 2026, 15:00 in Istanbul.
    refused(() => checkChange(KEY, null, '2026-11-05', { now: NOW }), /en erken 6 Kasım 2026 olabilir.*hemen açmak için/);
    checkChange(KEY, null, '2026-11-06', { now: NOW });
    checkChange(KEY, '2026-11-20', null, { now: NOW });
    checkChange(KEY, '2026-11-01', '', { now: NOW });
  });

  test('önizleme ne zaman ne olacağını söyler', () => {
    const next = { room_video_on: 0 };
    assert.match(impactOf(KEY, null, '2027-01-18', { now: NOW, next }), /^18 Ocak 2027 günü saat 00\.00’da \(İstanbul\) görüntülü mikrofonlar kendiliğinden açılır; o güne kadar “Yakında” yazar\.$/);
    assert.match(impactOf(KEY, null, '2027-01-18', { now: NOW, next: { room_video_on: 1 } }), /şu an zaten açık/);
    assert.match(impactOf(KEY, '2027-01-18', null, { now: NOW, next }), /^Kendiliğinden açılma iptal olur/);
    assert.equal(impactOf(KEY, null, null, { now: NOW, next }), 'Görünür bir etkisi yok.');
  });
});

describe('Kadın doğrulaması: başlangıç günü', () => {
  const KEY = 'woman_verify_from';
  test('gün, boş ya da varsayılan; en erken 30 tam gün sonrası; kaldırmak her zaman olur; her değişiklik iki kez sorulur', () => {
    assert.equal(validate(KEY, '15.01.2027'), '2027-01-15');
    assert.equal(validate(KEY, ''), '');
    assert.equal(validate(KEY, null), null);
    refused(() => validate(KEY, 'yarın'), /geçerli bir tarih/);
    assert.equal(snapshotOf([{ key: KEY, value: '2027-01-15' }]).womanVerifyFrom, '2027-01-15');
    assert.equal(snapshotOf([{ key: KEY, value: '' }]).womanVerifyFrom, null);
    assert.equal(snapshotOf([]).womanVerifyFrom, null);
    refused(() => checkChange(KEY, null, '2026-12-05', { now: NOW }), /en erken 6 Aralık 2026/);
    checkChange(KEY, null, '2026-12-06', { now: NOW });
    checkChange(KEY, '2026-11-01', null, { now: NOW });
    for (const [a, b] of [[null, '2026-12-20'], ['2026-12-20', null]]) assert.equal(isBig(KEY, a, b), true);
    assert.match(impactOf(KEY, null, '2026-12-20', { now: NOW }), /^20 Aralık 2026 \(İstanbul saatiyle 00\.00\) itibaren profilde kadın yalnız yüzünü doğrulamış hesaplarda görünür/);
    assert.match(impactOf(KEY, '2026-12-20', null, { now: NOW }), /Kadın doğrulaması zorunluluğu kalkar/);
  });

  test('duyurulmuş gün, gelmeden ileri alınabilir (30 gün yeniden sayılmaz); öne alınamaz, geldikten sonra ertelenemez', () => {
    const now = Date.parse('2026-12-24T10:00:00+03:00');
    checkChange(KEY, '2027-01-11', '2027-01-18', { now });
    checkChange(KEY, '2027-01-11', '2027-01-12', { now });
    refused(() => checkChange(KEY, '2027-01-11', '2027-01-10', { now }), /en erken 24 Ocak 2027/);
    refused(() => checkChange(KEY, null, '2027-01-18', { now }), /en erken 24 Ocak 2027/);
    refused(() => checkChange(KEY, '', '2027-01-18', { now }), /en erken 24 Ocak 2027/);
    checkChange(KEY, '2027-01-11', '2027-01-18', { now: Date.parse('2027-01-10T23:59:59+03:00') });
    refused(() => checkChange(KEY, '2027-01-11', '2027-01-18', { now: Date.parse('2027-01-11T00:00:00+03:00') }), /en erken 10 Şubat 2027/);
    assert.match(impactOf(KEY, '2027-01-11', '2027-01-18', { now }), /^18 Ocak 2027 .* Önceki gün \(11 Ocak 2027\) geçersiz olur/);
    assert.doesNotMatch(impactOf(KEY, null, '2027-02-01', { now }), /Önceki gün/);
  });
});

describe('Doğrulamasız yayıncının kazancı: başlangıç günü', () => {
  const KEY = 'woman_earn_from';
  // NOW is 5 Nov 2026, 15:00 in Istanbul.
  test('gün, boş ya da varsayılan; bugün ve geçmiş olmaz (yazılan geri alınmaz); kaldırmak her zaman olur; iki kişi ve iki kez onay', () => {
    assert.equal(validate(KEY, '18.01.2027'), '2027-01-18');
    assert.equal(validate(KEY, ''), '');
    assert.equal(validate(KEY, null), null);
    refused(() => validate(KEY, 'yarın'), /geçerli bir tarih/);
    assert.equal(snapshotOf([{ key: KEY, value: '2027-01-18' }]).womanEarnFrom, '2027-01-18');
    assert.equal(snapshotOf([{ key: KEY, value: '' }]).womanEarnFrom, null);
    assert.equal(snapshotOf([]).womanEarnFrom, null, 'varsayılan: kapalı');
    for (const d of ['2026-11-04', '2026-11-05']) refused(() => checkChange(KEY, null, d, { now: NOW }), /en erken 6 Kasım 2026 olabilir: yazılmış kazanç geri alınmaz/);
    checkChange(KEY, null, '2026-11-06', { now: NOW });
    checkChange(KEY, null, '2027-01-18', { now: NOW });
    checkChange(KEY, '2026-11-01', null, { now: NOW });
    for (const [a, b] of [[null, '2027-01-18'], ['2027-01-18', null], ['2027-01-18', '2027-02-01']]) {
      assert.equal(isBig(KEY, a, b), true);
      assert.equal(isCritical(KEY, a, b), true);
    }
    assert.match(impactOf(KEY, null, '2027-01-18', { now: NOW }), /^18 Ocak 2027 \(İstanbul saatiyle 00\.00\) itibaren .* yazılmaz, sonradan da verilmez\. O güne kadar kazanılanlar olduğu gibi kalır/);
    assert.match(impactOf(KEY, '2027-01-18', null, { now: NOW }), /iptal olur/);
    assert.match(impactOf(KEY, '2026-11-01', null, { now: NOW }), /yazılmayanlar geri verilmez/);
  });
});

describe('Aile liderliğinin yayıncılık hakkı: bitiş günü', () => {
  const KEY = 'family_owner_streamer_ends';
  // 5 Nov 2026, 15:00 in Istanbul.
  test('gün iki yazılışla, takvimde olan bir gün; boş: bitiş yok', () => {
    assert.equal(validate(KEY, '2027-01-15'), '2027-01-15');
    assert.equal(validate(KEY, ' 15.01.2027 '), '2027-01-15');
    assert.equal(validate(KEY, '5/1/2027'), '2027-01-05');
    assert.equal(validate(KEY, '15,01,2027'), '2027-01-15');
    assert.equal(validate(KEY, '15-01-2027'), '2027-01-15');
    assert.equal(validate(KEY, ''), '');
    assert.equal(validate(KEY, null), null);
    for (const v of ['2027-02-29', '31.04.2027', '15 Ocak 2027', '2027-1-15T00:00', 'yarın']) refused(() => validate(KEY, v), /geçerli bir tarih/);
    for (const v of [20270115, true, ['2027-01-15']]) refused(() => validate(KEY, v), /tarih olmalı/);
    refused(() => validate(KEY, '2101-01-01'), /2026 ile 2100/);
    assert.equal(dayOf('2028-02-29'), '2028-02-29');
    assert.equal(snapshotOf([{ key: KEY, value: '2027-01-15' }]).familyOwnerStreamerEnds, '2027-01-15');
    assert.equal(snapshotOf([{ key: KEY, value: '' }]).familyOwnerStreamerEnds, null);
    assert.equal(snapshotOf([]).familyOwnerStreamerEnds, null);
  });

  test('en erken 30 tam gün sonrası (İstanbul günü); kaldırmak her zaman olur; her değişiklik iki kez sorulur', () => {
    // NOW + 30 days is 5 Dec 2026, 15:00 in Istanbul: that day has begun, so the first day is 6 Dec.
    assert.equal(firstEndDay(NOW), '2026-12-06');
    assert.equal(firstEndDay(Date.parse('2026-11-05T00:00:00+03:00')), '2026-12-05');
    refused(() => checkChange(KEY, null, '2026-12-05', { now: NOW }), /en erken 6 Aralık 2026 olabilir: etkilenen kişilere en az 30 gün önceden haber verilir/);
    checkChange(KEY, null, '2026-12-06', { now: NOW });
    // Moving a day later or earlier keeps the 30 days; a day that came already can't be brought back (also by a rollback).
    checkChange(KEY, '2026-12-20', '2026-12-10', { now: NOW });
    refused(() => checkChange(KEY, '2026-12-20', '2026-11-20', { now: NOW }), /en erken/);
    checkChange(KEY, '2026-11-01', null, { now: NOW });
    checkChange(KEY, '2026-12-20', null, { now: NOW });
    for (const [a, b] of [[null, '2026-12-20'], ['2026-12-20', null], ['2026-12-20', '2026-12-21']]) assert.equal(isBig(KEY, a, b), true);
  });

  test('önizleme kime ne olduğunu söyler', () => {
    const set = impactOf(KEY, null, '2026-12-20', { now: NOW });
    assert.match(set, /^20 Aralık 2026 \(İstanbul saatiyle 00\.00\) itibaren aile liderliği kimseyi yayıncı yapmaz/);
    assert.match(set, /erkek liderler ayrıca Para Çek ve Jeton Noktası’na elmas bozdurma hakkını kaybeder/);
    assert.match(set, /Kazanılmış elmaslar ve o güne kadar açılmış çekim talepleri olduğu gibi kalır/);
    assert.match(set, /Ajans sahipleri, ajanstaki ve yönetimdeki kadın yayıncılar etkilenmez/);
    assert.match(set, /SimilarClub Sistem’den bildirim gider/);
    assert.match(impactOf(KEY, '2026-12-20', '2026-12-27', { now: NOW }), /Önceki gün \(20 Aralık 2026\) geçersiz olur/);
    assert.match(impactOf(KEY, '2026-12-20', null, { now: NOW }), /20 Aralık 2026 için duyurulan değişiklik iptal olur/);
    assert.match(impactOf(KEY, '2026-11-01', null, { now: NOW, next: { family_cashout_members: 25 } }), /yeniden yayıncı sayılır: en az 25 üyeli/);
    assert.equal(impactOf(KEY, null, null, { now: NOW }), 'Görünür bir etkisi yok.');
  });
});

describe('Bağlar, Koruma', () => {
  test('sınırlar tam sayı ve aralıkta', () => {
    assert.equal(validate('bond_max_kin', 5), 5);
    assert.equal(validate('bond_max_kanka', 1000), 1000, 'pratikte sınırsız');
    refused(() => validate('bond_max_kin', 1001), /Aile bağları/);
    refused(() => validate('bond_max_cift', 0), /Çift bağı/);
    assert.equal(validate('bond_idle_end_days', 0), 0, '0: hiç bitmez');
    refused(() => validate('bond_drop_pct', 51), /Hediyesiz gece düşen puan/);
    // Lv1 … Lv20: 20 rising numbers from 0, as the panel writes them.
    const steps = '0, 10, 30, 60, 100, 200, 400, 700, 1.200, 2000, 3000, 4500, 6500, 9000, 12000, 16000, 21000, 27000, 35000, 50000';
    assert.equal(validate('bond_levels', steps), steps.replace('1.200', '1200'));
    for (const v of ['0, 10', '5, 10, 30, 60, 100, 200, 400, 700, 1200, 2000, 3000, 4500, 6500, 9000, 12000, 16000, 21000, 27000, 35000, 45000', '0, 10, 10, 60, 100, 200, 400, 700, 1200, 2000, 3000, 4500, 6500, 9000, 12000, 16000, 21000, 27000, 35000, 45000', 12, 'bin']) refused(() => validate('bond_levels', v), /Seviye basamakları/);
    assert.equal(snapshotOf([]).bondLevels, '0, 10, 30, 60, 100, 200, 400, 700, 1200, 2000, 3000, 4500, 6500, 9000, 12000, 16000, 21000, 27000, 35000, 45000');
    assert.equal(isBig('bond_levels', snapshotOf([]).bondLevels, steps), true, 'herkesin seviyesi değişir: iki kez sorulur');
    assert.match(impactOf('bond_levels', snapshotOf([]).bondLevels, steps.replace('1.200', '1200')), /Lv20 45\.000 → 50\.000 puan/);
    refused(() => validate('guard_coins_per_point', 0), /1 koruma puanı için jeton/);
    assert.equal(snapshotOf([{ key: 'guard_drop_points', value: 20 }]).guardDropPoints, 20);
    // A value saved under a key that's gone (Koruma's old drop, 8 Dec 2026) is passed over.
    assert.equal(snapshotOf([{ key: 'guard_drop_pct', value: 20 }]).guardDropPct, undefined);
  });
});

describe('Otomatik mesaj', () => {
  test('cevap süresi para kuralı: 0 ya da iki katı iki kez sorar; metinler satır satır', () => {
    assert.equal(REGISTRY.reply_minutes.group, 'Otomatik mesaj');
    assert.equal(isBig('reply_minutes', 5, 0), true, 'kuralı kapatmak');
    assert.equal(isBig('reply_minutes', 0, 5), true, 'kuralı açmak');
    assert.equal(isBig('reply_minutes', 5, 15), true);
    assert.equal(isBig('reply_minutes', 5, 7), false);
    assert.equal(isBig('auto_daily', 10, 50), false, 'sayılar para değil');
    assert.match(impactOf('reply_minutes', 5, 0), /hemen alır, iade olmaz/);
    assert.equal(validate('auto_quick_pool', ' Merhaba \n\n Selam '), 'Merhaba\nSelam');
    refused(() => validate('auto_quick_pool', '\n \n'), /en az bir satır/);
    refused(() => validate('auto_templates_default', Array.from({ length: 11 }, (_, i) => `Şablon ${i}`).join('\n')), /en çok 10 satır/);
    refused(() => validate('auto_opener_pool', 'x'.repeat(301)), /300 karakter/);
    assert.deepEqual(validate('system_notices_off', ['bonus', 'rocket']), ['rocket', 'bonus']);
    // PK sonucu was retired (17 Dec 2026): it can't be picked any more, and a list saved with it still reads.
    refused(() => validate('system_notices_off', ['bonus', 'pk']), /bilinmeyen/);
    assert.deepEqual(validate('system_notices_off', ['pk', 'bonus'], { stored: true }), ['bonus']);
    assert.equal(validate('system_notices_off', ['pk'], { stored: true }), null);
    assert.deepEqual([...snapshotOf([{ key: 'system_notices_off', value: ['pk', 'bonus'] }]).systemNoticesOff], ['bonus']);
    // …and nothing sends one: the PK's result is shown only in its room (owner, 17 Dec 2026).
    assert.equal(NOTICE_CATEGORIES.includes('pk'), false);
    assert.equal(NOTICE_LABEL.pk, undefined);
    const notices = readFileSync(path.join(import.meta.dirname, '..', 'system-notices.mjs'), 'utf8');
    assert.doesNotMatch(notices, /category: 'pk'|sweepPkNotices|'pk'/);
    // The old ones are hidden from SimilarClub Sistem too (list and unread count).
    assert.match(readFileSync(path.join(import.meta.dirname, '..', 'team.mjs'), 'utf8'), /const MINE = "[^"]*n\.category IS DISTINCT FROM 'pk'";/);
    refused(() => validate('system_notices_off', ['nope']), /bilinmeyen/);
    const s = snapshotOf([{ key: 'auto_chat_off', value: ['quick'] }, { key: 'reply_minutes', value: 0 }]);
    assert.deepEqual([s.autoChatOff.has('quick'), s.replyMinutes, s.autoDaily, s.systemNoticesOff.size], [true, 0, 10, 0]);
  });
});

describe('sums the money handlers and the app share', () => {
  test('campaignBonus: inside [startsAt, endsAt), rounded down', () => {
    const c = validate('campaign', camp({ percent: 15 }), { now: NOW });
    const s = Date.parse(c.startsAt);
    const e = Date.parse(c.endsAt);
    assert.equal(campaignBonus(1000, c, s - 1), 0);
    assert.equal(campaignBonus(1000, c, s), 150);
    assert.equal(campaignBonus(1000, c, new Date(e - 1)), 150);
    assert.equal(campaignBonus(1000, c, iso(e)), 0);
    assert.equal(campaignBonus(1001, c, s), 150);
    assert.equal(campaignBonus(1013, c, s), 151);
    assert.equal(campaignBonus(1000, null, s), 0);
    assert.equal(campaignBonus(0, c, s), 0);
  });

  test('campaignRef: the Istanbul date of the start, as the database allows', () => {
    // 22:30 UTC is already the next day in Istanbul (UTC+3).
    assert.equal(campaignRef({ percent: 20, startsAt: '2026-11-05T22:30:00.000Z' }), 'kampanya_20261106_20');
    assert.equal(campaignRef({ percent: 5, startsAt: '2026-11-05T20:59:00.000Z' }), 'kampanya_20261105_5');
    assert.match(campaignRef({ percent: 50, startsAt: '2027-01-01T00:00:00Z' }), /^kampanya_[0-9]{8}_[0-9]{1,2}$/);
  });

  test('compareVersion and exchangeOk', () => {
    assert.equal(compareVersion('1.4.0', '1.4'), 0);
    assert.equal(compareVersion('1.10.0', '1.9.9'), 1);
    assert.equal(compareVersion('1.0.3', 'v1.0.4-beta'), -1);
    assert.equal(compareVersion('yok', '0.0.0'), 0);
    assert.equal(exchangeOk(49.8, 49.8), true);
    assert.equal(exchangeOk(49.8, 49.81), false);
    assert.equal(exchangeOk(50, 49.8), true);
    assert.equal(exchangeOk(49.8, undefined), false);
  });
});

describe('snapshot', () => {
  test('nothing saved: today; .env switches stay off', () => {
    const s = snapshotOf([], { FEATURES_OFF: 'dm', APP_NOTICE: 'Bakım', APP_MIN_VERSION: '1.0.1' });
    assert.equal(s.v, 0);
    assert.deepEqual([...s.featuresOff], ['dm']);
    assert.equal(s.notice, 'Bakım');
    assert.equal(s.minVersion, '1.0.1');
    assert.equal(s.giftsHidden.size, 0);
    assert.equal(s.campaign, null);
    assert.equal(s.usdTry, 50.62);
    assert.equal(s.withdrawMax, 1e6);
    assert.equal(s.withdrawWeekly, 1e7);
    assert.equal(s.otpPerHour, 300);
    assert.deepEqual(s.invalid, []);
  });

  test('Yönetim sitesi: the deploy writes the default (ADMIN_SITE); empty saved = the app, null = the default', () => {
    const e = { ADMIN_SITE: '  https://panel.ornek.com  ' };
    assert.equal(defaultsOf(e).admin_site, 'https://panel.ornek.com');
    assert.equal(snapshotOf([], e).adminSite, 'https://panel.ornek.com');
    assert.equal(snapshotOf([{ key: 'admin_site', value: '' }], e).adminSite, null, 'saved empty: Yönetim back in the app');
    assert.equal(snapshotOf([{ key: 'admin_site', value: null }], e).adminSite, 'https://panel.ornek.com', 'Varsayılana dön');
    assert.equal(snapshotOf([{ key: 'admin_site', value: 'https://yonetim.ornek.com' }], e).adminSite, 'https://yonetim.ornek.com');
    for (const bad of ['', ' ', 'http://panel.ornek.com', 'panel.ornek.com', 'https://panel', `https://panel.ornek.com/${'x'.repeat(200)}`])
      assert.equal(snapshotOf([], { ADMIN_SITE: bad }).adminSite, null, bad);
    assert.equal(snapshotOf([], {}).adminSite, null);
  });

  test('saved values win, a later row wins, junk falls back to the default', () => {
    const rows = [
      { key: 'features_off', value: ['gifts', 'dm'] },
      { key: 'notice', value: '' },
      { key: 'exchange_usd_try', value: 52 },
      { key: 'exchange_usd_try', value: 53.5 },
      { key: 'withdraw_max_diamonds', value: 9e9 },
      { key: 'gifts_hidden', value: 'g1' },
      { key: 'packs_hidden', value: ['p2'] },
      { key: 'otp_global_per_hour', value: null },
      { key: 'campaign', value: { label: 'Kış', endsAt: '2020-01-02T00:00:00Z', percent: 10, startsAt: '2020-01-01T00:00:00Z' } },
      { key: 'need_level', value: 1 },
      null,
    ];
    const s = snapshotOf(rows, { FEATURES_OFF: 'dm', APP_NOTICE: 'Bakım' }, { v: 7 });
    assert.equal(s.v, 7);
    assert.deepEqual([...s.featuresOff], ['dm', 'gifts']);
    assert.equal(s.notice, null);
    assert.equal(s.usdTry, 53.5);
    assert.equal(s.withdrawMax, 1e6);
    assert.equal(s.giftsHidden.size, 0);
    assert.deepEqual([...s.packsHidden], ['p2']);
    assert.equal(s.otpPerHour, 300);
    assert.deepEqual(s.campaign, { percent: 10, startsAt: '2020-01-01T00:00:00.000Z', endsAt: '2020-01-02T00:00:00.000Z', label: 'Kış' });
    assert.deepEqual([...s.invalid].sort(), ['gifts_hidden', 'withdraw_max_diamonds']);
    assert.ok(Object.isFrozen(s) && Object.isFrozen(s.campaign));
    assert.throws(() => s.featuresOff.add('rooms'), TypeError);
    assert.throws(() => s.giftsHidden.clear(), TypeError);
    // A valid row after a bad one for the same key clears it.
    assert.deepEqual(snapshotOf([{ key: 'otp_global_per_hour', value: -1 }, { key: 'otp_global_per_hour', value: 50 }], {}).invalid, []);
    const eff = effectiveOf(s);
    assert.deepEqual(eff.features_off, ['dm', 'gifts']);
    assert.equal(eff.exchange_usd_try, 53.5);
    assert.deepEqual(Object.keys(eff), Object.keys(REGISTRY));
  });

  test('Yayıncı haftalık bonusu saved before the weekly minimum (3 Dec 2026) keeps its switch and table', () => {
    // A save today is refused below the minimum; a value saved before still holds (its low tier pays nothing,
    // payingTiers), so a switched-off bonus doesn't come back on with the owners' table.
    const old = { on: false, tiers: [{ from: 5_000, bonus: 2_000 }, { from: 50_000, bonus: 30_000 }] };
    refused(() => validate('host_weekly_bonus', old), /alt sınır/);
    assert.deepEqual(validate('host_weekly_bonus', old, { stored: true }), old);
    const s = snapshotOf([{ key: 'host_weekly_bonus', value: old }], {});
    assert.deepEqual(s.invalid, []);
    assert.deepEqual(s.hostBonus, old);
    // Its other rules still hold for a stored value.
    const unordered = { on: true, tiers: [{ from: 50_000, bonus: 2_000 }, { from: 5_000, bonus: 30_000 }] };
    assert.deepEqual(snapshotOf([{ key: 'host_weekly_bonus', value: unordered }], {}).invalid, ['host_weekly_bonus']);
  });

  test('configOf moved here unchanged', () => {
    assert.deepEqual(configOf({ FEATURES_OFF: 'gifts, Topup,unknown' }).featuresOff, ['gifts', 'topup']);
  });

  test('features.mjs loads on its own and re-exports the same lists', () => {
    const out = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "const f = await import('./features.mjs'); const r = await import('./live-registry.mjs'); console.log(JSON.stringify([f.FEATURES === r.FEATURES, f.OFF_MESSAGE === r.OFF_MESSAGE, f.configOf === r.configOf, f.isOn('gifts')])); process.exit(0);",
      ],
      { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, FEATURES_OFF: '', PGHOST: '127.0.0.1' }, encoding: 'utf8' },
    );
    assert.deepEqual(JSON.parse(out.trim().split('\n').at(-1)), [true, true, true, true]);
  });
});

describe('Çevir settings together', () => {
  const eff = (rows) => effectiveOf(snapshotOf(rows, {}));
  test('Çevir must pay under 0,9 coin per diamond, whichever of its three settings moves', () => {
    const today = eff([]);
    assert.equal(exchangeCoins(1000, today.exchange_usd_try, today.coin_value_tl, today.diamonds_per_usd), 230);
    checkCombination(today, new Set(['coin_value_tl']));
    // 1.000 jeton = 110 TL: 1.000 💎 = 460 jeton. 55 TL: 920, a loop that makes coins from nothing.
    checkCombination(eff([{ key: 'coin_value_tl', value: 110 }]), new Set(['coin_value_tl']));
    refused(() => checkCombination(eff([{ key: 'coin_value_tl', value: 55 }]), new Set(['coin_value_tl'])), /1\.000 elmasa 920 jeton verir; en çok 899/);
    // The diamond's value raised (fewer diamonds per USD) or the rate up count the same.
    refused(() => checkCombination(eff([{ key: 'diamonds_per_usd', value: 180 }]), new Set(['diamonds_per_usd'])), /Elmas değeri/);
    refused(() => checkCombination(eff([{ key: 'coin_value_tl', value: 60 }, { key: 'exchange_usd_try', value: 55 }]), new Set(['exchange_usd_try'])), /Çevirme kuru/);
    // Exactly at the line (900 coins) is refused, just under it is not.
    refused(() => checkCombination(eff([{ key: 'coin_value_tl', value: 56.24 }]), new Set(['coin_value_tl'])));
    checkCombination(eff([{ key: 'coin_value_tl', value: 56.25 }]), new Set(['coin_value_tl']));
    // A save of another setting is not held up by them.
    checkCombination(eff([{ key: 'coin_value_tl', value: 55 }]), new Set(['notice']));
  });
});
