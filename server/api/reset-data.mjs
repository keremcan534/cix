// Starting the live server over for launch (docs/YAYIN_HAZIRLIGI.md › Açılış, the owners' decision of 4 Dec 2026): every
// account, room, family, agency, message and every coin, diamond and ledger row of the test period goes; what staff
// set up (gifts, shop, emoji, banners, prices and rates in Canlı ayarlar, levels, roles, rules) stays. A one-off tool,
// run by hand on the server with the API stopped (.github/workflows/reset.yml takes a backup first):
//
//   node reset-data.mjs --confirm SIFIRLA      → prints what was emptied
//
// Why not a fresh database: the staff's settings would go with it, and the finance panel has already seen the ledger,
// purchase and withdrawal ids of the test period (its idempotency keys `ledger-<id>`, `purchase-<id>`,
// `withdrawal-<id>`): TRUNCATE keeps every id sequence going (CONTINUE IDENTITY), so no new row reuses a key the panel
// holds with other content.
//
// Every table is named here, in KEEP (with why it stays) or WIPE: test/reset-data.test.mjs fails on a table in neither,
// so a new table is decided on, never emptied or kept by default. A kept table's columns that name an account (who
// on the staff made or changed it) are pointed at the finance panel's own account (panel.mjs PANEL_ACTOR), the one
// account that stays; who did what in the test period is in the backup. One transaction: it all happens or nothing.
import { EXPORTED } from './my-data-tables.mjs';

/** panel.mjs PANEL_ACTOR (migration 067): the one account kept. Not imported, so this tool loads nothing else. */
export const KEPT_ACCOUNT = 'fc000000-0000-4000-8000-000000000001';

/** Tables that stay as they are (only their staff columns are pointed at KEPT_ACCOUNT), with the reason. */
export const KEEP = {
  schema_migrations: 'which migrations ran',
  live_settings: 'Canlı ayarlar: prices, rates, limits, switches (history kept)',
  level_settings: 'Seviye ayarları',
  room_level_changes: 'Oda seviyeleri: who changed what each room level gives (history kept)',
  agency_settings: 'agency rules set by staff',
  guard_rate: 'Koruma: jeton başına puan (Canlı ayarlar › Koruma)',
  calendar_events: 'Takvim ve Özel Günler: burçlar ve özel günler (panelde hazırlanan)',
  calendar_dates: 'Takvim: yıllık tarihler (Diyanet tablosu)',
  calendar_items: 'Takvim: etkinliklere bağlı hediye ve ürünler',
  calendar_state: 'Takvim: açık satışların tek satırlık durumu',
  agency_penalty_types: 'Ajans ceza türleri set by staff',
  streamer_penalty_types: 'Yayıncı ceza türleri set by staff',
  auto_words: 'the translations of what staff wrote in the panel',
  custom_gifts: 'the gift catalog',
  gift_openings: 'the gifts\' opening videos',
  gift_categories: 'the gift sheet’s categories (Hediyeler › Kategoriler)',
  emoji_packs: 'the emoji panel',
  emoji_stickers: 'the emoji panel',
  shop_items: 'the shop catalog',
  shop_moves: 'the shop catalog (frames moved to voice waves)',
  shop_seeds: 'which built-in shop items were added once (else added again)',
  vip_set: 'the VIP set added to the shop',
  banners: 'banners',
  intro_screens: 'start posters',
  bond_looks: 'bond mark designs',
  mark_kinds: 'profile mark kinds',
  family_items: 'Aile koleksiyonu pieces',
  room_bgs: 'Oda arka planı catalog (Mağaza › Oda arka planı)',
  lucky_config: 'Şanslı hediye: packages and odds set in the panel (Canlı ayarlar › Şanslı hediye)',
  lucky_art: 'Şanslı hediye: package icons and videos',
  family_task_defs: 'Aile görevleri',
  event_categories: 'event categories',
  level_rewards: 'level rewards',
  task_rewards: 'task rewards',
  role_gifts: 'Ajans rol hediyeleri: which items each agency role gets (panel)',
  rank_items: 'Rütbe tier items',
  rank_privilege_versions: 'Rütbe privilege matrix (history kept)',
  room_rocket_config: 'Oda roketi settings',
  room_rocket_videos: 'Oda roketi videos',
  game_providers: 'API oyunları providers',
  provider_games: 'API oyunları games',
  sanction_policies: 'sanction rules',
  sanction_reasons: 'sanction reasons',
  staff_roles: 'staff role definitions',
  support_ai_budget: 'the support AI’s spending counter (real money spent)',
  mail_quota: 'e-mail provider day counts (real quota used)',
  backup_state: 'the nightly backup’s last outcome (the server’s, not the users’)',
  store_refund_sync: 'where reading the store’s refunds is (the store’s own cursor)',
  finance_sync: 'the finance panel feed’s cursor; ids go on from it',
  money_check_from: 'where the hourly money check starts (set to 0 below: everything is checked)',
  finance_guard_state: 'where the stricter money checks start (set to 0 below: everything is checked)',
  store_packages: 'Web mağazası packages and prices set by staff',
  store_settings: 'Web mağazası settings (limits, texts, switches)',
  store_settings_log: 'Web mağazası settings history',
};

/** Tables emptied besides the data copy's (my-data-tables.mjs EXPORTED): records of the test period, no settings. */
export const WIPE_EXTRA = [
  'account_bans', 'admin_permissions', 'agency_appeals', 'agency_assistant_shares', 'agency_audit', 'agency_commissions',
  'agency_ledger', 'agency_level_runs', 'agency_level_weeks', 'agency_month_rules', 'agency_notices', 'agency_parents',
  'agency_payout_history', 'agency_payouts', 'agency_perf_runs', 'agency_perf_scores', 'agency_periods', 'agency_rates', 'agency_reclaims', 'agency_penalties',
  'agency_status_history', 'agency_tier_history', 'agency_transitions', 'agency_violations', 'audit_events',
  'auto_chat_jobs', 'banner_stats', 'bd_assignments', 'bd_ledger', 'birthday_gifts', 'chat_days', 'device_bans', 'device_env_refusals', 'device_mark_tokens', 'device_registry', 'device_signup_refusals', 'evasion_alerts',
  'event_log', 'family_badges', 'family_cooldowns', 'family_monuments', 'family_owned', 'family_stats', 'family_weeks',
  'finance_outbox', 'finance_sync_failed', 'finance_sync_gaps', 'game_tables', 'host_bonus_runs', 'intro_stats',
  'level_reward_claims', 'match_queue', 'match_ring_cards', 'match_rings', 'media_minutes', 'moderation_evidence', 'otp_codes', 'otp_failures',
  'otp_review_lock', 'otp_sends', 'user_passwords', 'phone_claims', 'phone_logins', 'points_tally', 'relationship_anniversaries', 'relationship_awards',
  'relationship_days', 'relationship_memories', 'relationship_rank_closings', 'relationship_rank_marks',
  'relationship_rank_results', 'relationship_task_done', 'relationship_xp_events', 'report_lines', 'report_room_lines', 'report_photos', 'report_chats', 'ad_alerts', 'report_messages', 'room_cilve',
  'room_cilve_resets', 'room_cross_pk_gifts', 'room_cross_pks', 'room_dance', 'room_mic_guests', 'room_mic_queue', 'room_music_queue', 'room_open_grants',
  'room_pk_gifts', 'room_pks', 'room_presence', 'room_rank', 'room_rank_pins', 'room_returns', 'room_rocket_fuel',
  'room_rocket_launches', 'room_rocket_wins', 'room_rockets', 'room_seat_colors', 'room_xp_pending',
  'rank_room_welcome_seen', 'sanction_audit_logs', 'server_load', 'staff_assignments', 'support_ai_calls',
  'system_notice_failures', 'translation_cache', 'translation_daily', 'user_mute_records', 'voice_tracks',
  'store_order_events', 'store_webhook_events', 'store_login_codes', 'store_app_links', 'store_reviews', 'store_actions', 'store_mock_payments',
  // Ödeme güvenliği (247): the test period's finance log (a new chain starts), breaker, account limits, proposals, audits.
  'finance_log', 'payout_breaker', 'payout_limits', 'live_settings_proposals', 'finance_audits',
  // Ajans rol hediyeleri (253): whose bag is waiting to be squared with their roles.
  'role_gift_queue',
  // Elmas bozdurması ödendi (297): which diamond sales the banks marked paid.
  'diamond_sale_paid',
  // Yörünge (313): the rounds and the fuel taken in them.
  'orbit_rounds', 'orbit_fuel',
  // Rüzgâr (324): the turns, the items still to give and the JACKPOT funds, which start again from their seed.
  'wind_funds', 'wind_spins', 'wind_prizes',
  // Ekip cihazı ve Ekip test hesabı (315): the phones and accounts they name are emptied too.
  'crew_devices', 'crew_accounts',
];

/** Every table emptied: the data copy's (users last, by DELETE) and the extra ones. */
export const WIPE = [...new Set([...EXPORTED, ...WIPE_EXTRA])];

const q = (name) => `"${name.replaceAll('"', '""')}"`;

/** The public tables, and every column of a kept table that points at users. */
async function shape(c) {
  const tables = (await c.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`)).rows.map((r) => r.tablename);
  const refs = (
    await c.query(
      `SELECT c.conrelid::regclass::text AS t, a.attname AS col
         FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
        WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass`,
    )
  ).rows;
  return { tables, refs };
}

/** Tables in neither list, and listed ones the database doesn't have (a typo, or a table since dropped). */
export function unclassified(tables) {
  const known = new Set([...Object.keys(KEEP), ...WIPE]);
  const have = new Set(tables);
  return { missing: tables.filter((t) => !known.has(t)), unknown: [...known].filter((t) => !have.has(t)) };
}

/**
 * Empties the test period in one transaction (c: a pg client, not a pool). Refuses a table in neither list. Returns
 * { emptied: { table: rows }, kept: { table: rows }, repointed: rows }.
 */
export async function resetData(c) {
  const { tables, refs } = await shape(c);
  const { missing } = unclassified(tables);
  if (missing.length) throw new Error(`not in KEEP or WIPE (reset-data.mjs): ${missing.join(', ')}`);
  const have = new Set(tables);
  const wipe = WIPE.filter((t) => have.has(t) && t !== 'users');
  const keep = Object.keys(KEEP).filter((t) => have.has(t));
  const count = async (t) => Number((await c.query(`SELECT count(*)::bigint AS n FROM ${q(t)}`)).rows[0].n);
  await c.query('BEGIN');
  try {
    // Append-only and no-delete guards (ledger, agency books, audit, live_settings…) stand down for this transaction
    // only: ALTER TABLE is transactional, so they are back on at COMMIT, or untouched after a ROLLBACK.
    const guarded = (await c.query(`SELECT DISTINCT tgrelid::regclass::text AS t FROM pg_trigger WHERE NOT tgisinternal`)).rows.map((r) => r.t);
    for (const t of guarded) await c.query(`ALTER TABLE ${q(t)} DISABLE TRIGGER USER`);
    const emptied = {};
    for (const t of [...wipe, 'users']) emptied[t] = await count(t);
    emptied.users -= 1;
    let repointed = 0;
    for (const { t, col } of refs.filter((r) => keep.includes(r.t)))
      repointed += (await c.query(`UPDATE ${q(t)} SET ${q(col)} = $1 WHERE ${q(col)} IS NOT NULL AND ${q(col)} <> $1`, [KEPT_ACCOUNT])).rowCount;
    // One TRUNCATE for all of them (they point at each other), keeping the id sequences; no CASCADE: a kept table that
    // still pointed at one of these would stop it here rather than be emptied with it.
    if (wipe.length) await c.query(`TRUNCATE ${wipe.map(q).join(', ')} CONTINUE IDENTITY`);
    await c.query(`DELETE FROM users WHERE id <> $1`, [KEPT_ACCOUNT]);
    await c.query(`UPDATE users SET coins = 0, diamonds = 0, fine_debt = 0, game_coins = 0, game_cents = 0, game_cents_base = 0, svip_xp = 0, room_xp = 0 WHERE id = $1`, [KEPT_ACCOUNT]);
    // The hourly money check watches every row again (the test server's past, which it skipped, is gone).
    if (have.has('money_check_from')) await c.query(`UPDATE money_check_from SET ledger_id = 0, window_from = NULL, full_at = NULL`);
    if (have.has('finance_guard_state')) await c.query('UPDATE finance_guard_state SET math_withdrawal_id = 0, math_payout_id = 0, math_commission_id = 0');
    if (have.has('finance_sync')) await c.query(`UPDATE finance_sync SET last_error = NULL, usage_error = NULL`);
    for (const t of guarded) await c.query(`ALTER TABLE ${q(t)} ENABLE TRIGGER USER`);
    await c.query('COMMIT');
    const kept = {};
    for (const t of keep) kept[t] = await count(t);
    return { emptied, kept, repointed };
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  }
}

// Run by hand: node reset-data.mjs --confirm SIFIRLA
if (process.argv[1] && import.meta.filename === (await import('node:fs')).realpathSync(process.argv[1])) {
  const at = process.argv.indexOf('--confirm');
  if (process.argv[at + 1] !== 'SIFIRLA') {
    console.error('Bütün kullanıcılar ve para kayıtları silinir. Çalıştırmak için: node reset-data.mjs --confirm SIFIRLA');
    process.exit(2);
  }
  const pg = (await import('pg')).default;
  const e = process.env;
  const c = new pg.Client({ host: e.PGHOST ?? '127.0.0.1', port: Number(e.PGPORT ?? 5432), user: e.POSTGRES_USER, password: e.POSTGRES_PASSWORD, database: e.POSTGRES_DB });
  await c.connect();
  try {
    const r = await resetData(c);
    const sum = Object.values(r.emptied).reduce((a, b) => a + b, 0);
    console.log(`Silinen: ${r.emptied.users} hesap, ${r.emptied.ledger ?? 0} para kaydı, toplam ${sum} satır.`);
    console.log(`Kalan ayarlar: ${Object.entries(r.kept).map(([t, n]) => `${t} ${n}`).join(', ')}`);
  } finally {
    await c.end();
  }
}
