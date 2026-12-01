-- Oyun temizliği (owners, 30 Nov 2026): the app's own demo games and the room hand-outs are gone from the server, and
-- with this migration from the database too. Only the API games' structure stays (migration 140, users.game_coins, the
-- ledger's 'game' currency); Oda roketi, PK and gifts are untouched.
--
-- Money first, so the money checks (money-check.mjs) hold after it: every balance = its ledger chain = its coin lots.
--   1. Coins still held aside are given back to whoever put them in, as new coin lots that come from the lots they
--      left (source_lot: a later store refund still follows them), each with one ledger row 'Eski işlem: iade'
--      written as core.mjs move writes one (the balance after it, detail.lots adding up to its amount).
--   2. Game coins: every account to 0 and every 'game' ledger row deleted (a chain with no rows is 0); an API game's
--      wallet rows keep only their coin part, so they still match the ledger.
--   3. Coin and diamond rows that named a retired game get a neutral reason; amounts, balances and refs stay. A spend
--      that did not count for Cömertlik before keeps not counting (detail.uncounted, wealth-points.mjs).
-- Then the tables go, and the stored settings that named them.

-- 1a. Open room hand-outs (lucky_bags, status 'open'): their coins back to the one who dropped them.
DO $$
DECLARE
  b record;
  p jsonb;
  lots jsonb;
  total bigint;
  lot_id bigint;
  bal bigint;
  chans text[];
BEGIN
  FOR b IN SELECT id, sender, parts FROM lucky_bags WHERE status = 'open' ORDER BY id LOOP
    lots := '[]'::jsonb;
    total := 0;
    chans := '{}';
    FOR p IN SELECT * FROM jsonb_array_elements(coalesce(b.parts, '[]'::jsonb)) LOOP
      CONTINUE WHEN coalesce((p->>'amount')::bigint, 0) <= 0;
      INSERT INTO coin_lots (user_id, channel, amount, remaining, lock_hours, source_lot, ref)
      VALUES (b.sender, p->>'channel', (p->>'amount')::bigint, (p->>'amount')::bigint, greatest(coalesce((p->>'lockHours')::int, 0), 0), (p->>'lot')::bigint, 'eski:1:' || b.id)
      RETURNING id INTO lot_id;
      lots := lots || jsonb_build_object('lot', lot_id, 'channel', p->>'channel', 'amount', (p->>'amount')::bigint, 'lockHours', greatest(coalesce((p->>'lockHours')::int, 0), 0));
      total := total + (p->>'amount')::bigint;
      chans := array_append(chans, p->>'channel');
    END LOOP;
    IF total > 0 THEN
      UPDATE users SET coins = coins + total WHERE id = b.sender RETURNING coins INTO bal;
      INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, channel, detail)
      VALUES (b.sender, 'coin', total, bal, 'Eski işlem: iade', 'eski:1:' || b.id,
              CASE WHEN (SELECT count(DISTINCT x) FROM unnest(chans) x) = 1 THEN chans[1] ELSE 'mixed' END,
              jsonb_build_object('lots', lots));
    END IF;
    UPDATE lucky_bags SET status = 'returned', shares = '{}', parts = '[]', returned = total WHERE id = b.id;
  END LOOP;
END $$;

-- 1b. Live rounds a restart or this deploy cut off (rocket_rounds in bet, fly or settling): each stake still on board
-- (casino_rounds.cashed IS NULL) gives its coin part back. Its game-coin part goes with step 2.
DO $$
DECLARE
  f record;
  p jsonb;
  spent jsonb;
  lots jsonb;
  back bigint;
  got bigint;
  lot_id bigint;
  bal bigint;
  chans text[];
BEGIN
  FOR f IN SELECT r.id, r.user_id, r.ref, r.bet - r.from_game AS coins
             FROM casino_rounds r JOIN rocket_rounds o ON o.id = r.live_round
            WHERE o.state IN ('bet', 'fly', 'settling') AND r.cashed IS NULL AND r.bet > r.from_game
            ORDER BY r.user_id, r.id LOOP
    back := f.coins;
    spent := (SELECT detail->'lots' FROM ledger WHERE user_id = f.user_id AND currency = 'coin' AND ref = 'casino:' || f.ref);
    IF jsonb_typeof(spent) <> 'array' OR (SELECT coalesce(sum((x->>'amount')::bigint), 0) FROM jsonb_array_elements(spent) x) <> back THEN
      -- Not as the stake wrote it: one lot of earlier coins for the whole of it.
      spent := jsonb_build_array(jsonb_build_object('lot', NULL, 'channel', 'legacy', 'amount', back, 'lockHours', 0));
    END IF;
    lots := '[]'::jsonb;
    got := 0;
    chans := '{}';
    FOR p IN SELECT * FROM jsonb_array_elements(spent) LOOP
      CONTINUE WHEN coalesce((p->>'amount')::bigint, 0) <= 0;
      INSERT INTO coin_lots (user_id, channel, amount, remaining, lock_hours, source_lot, ref)
      VALUES (f.user_id, p->>'channel', (p->>'amount')::bigint, (p->>'amount')::bigint, greatest(coalesce((p->>'lockHours')::int, 0), 0), (p->>'lot')::bigint, 'eski:2:' || f.id)
      RETURNING id INTO lot_id;
      lots := lots || jsonb_build_object('lot', lot_id, 'channel', p->>'channel', 'amount', (p->>'amount')::bigint, 'lockHours', greatest(coalesce((p->>'lockHours')::int, 0), 0));
      got := got + (p->>'amount')::bigint;
      chans := array_append(chans, p->>'channel');
    END LOOP;
    IF got > 0 THEN
      UPDATE users SET coins = coins + got WHERE id = f.user_id RETURNING coins INTO bal;
      INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, channel, detail)
      VALUES (f.user_id, 'coin', got, bal, 'Eski işlem: iade', 'eski:2:' || f.id,
              CASE WHEN (SELECT count(DISTINCT x) FROM unnest(chans) x) = 1 THEN chans[1] ELSE 'mixed' END,
              jsonb_build_object('lots', lots));
    END IF;
  END LOOP;
END $$;

-- The ledger and the live settings are append-only (006 append_only(), 015): the owners' clean-up is the one change
-- made to their past rows. Their guard is off only inside this migration's transaction and back on before it commits
-- (a failure rolls everything back, the guard included).
ALTER TABLE ledger DISABLE TRIGGER ledger_append_only;
ALTER TABLE live_settings DISABLE TRIGGER live_settings_append_only;

-- 2. Game coins: nobody holds any, and no 'game' row is left. An API game's wallet row keeps its coin part only.
DELETE FROM ledger WHERE currency = 'game';
UPDATE users SET game_coins = 0 WHERE game_coins <> 0;
UPDATE game_wallet_tx SET amount = amount - game_leg, game_leg = 0 WHERE game_leg <> 0;

-- 3. Cömertlik: a coin spend the old rules left out (a game's stake, a hand-out, older games' rows) stays left out once
-- its reason no longer says so. Same tests as the rule had (wealth-points.mjs COUNTED_SPEND before 183).
UPDATE ledger SET detail = detail || '{"uncounted": true}'
 WHERE currency = 'coin' AND amount < 0 AND ref NOT LIKE 'gp:%'
   AND (reason ~ '· tur' OR reason ~* '(zar düellosu|zarf|çantası)');
-- Neutral reasons: a gift's leg keeps its gift, without the retired package's mark; every other retired row says
-- 'Eski işlem'. The retired games' ids leave the rows' details.
UPDATE ledger SET reason = regexp_replace(reason, ' \((Ş|ş)anslı\)', '', 'g') WHERE reason ~ ' \((Ş|ş)anslı\)';
UPDATE ledger SET reason = 'Eski işlem'
 WHERE ref NOT LIKE 'gp:%' AND reason <> 'Eski işlem: iade'
   AND reason ~ '((Ş|ş)anslı|(U|u)ğurlu|(R|r)üzgâr (G|g)ülü|(O|o)yun (S|s)alonu|JACKPOT|[Jj]ackpot|[Pp]achinko|[Bb]ilye|[Jj]eton çantası|[Hh]ediye çantası|[Zz]ar düellosu|[Zz]arf|· tur|^Yörünge|^Uygulama içi: Yörünge)';
UPDATE ledger SET detail = detail - 'game' WHERE detail ? 'game' AND NOT (detail->>'game' LIKE 'api:%');
UPDATE ledger SET detail = detail - 'luckyBag' - 'bag' WHERE detail ? 'luckyBag' OR detail ? 'bag';

-- 4. The tables (migrations 013, 023, 029, 041, 050, 054, 088, 100).
DROP TABLE IF EXISTS wheel_spins;
DROP TABLE IF EXISTS wheel_funds;
DROP TABLE IF EXISTS lucky_bag_grabs;
DROP TABLE IF EXISTS lucky_bag_entries;
DROP TABLE IF EXISTS lucky_bags;
DROP TABLE IF EXISTS lucky_sends;
DROP TABLE IF EXISTS lucky_config;
DROP TABLE IF EXISTS lucky_art;
DROP SEQUENCE IF EXISTS lucky_art_rev;
DROP TABLE IF EXISTS casino_rounds;
DROP TABLE IF EXISTS casino_bank;
DROP TABLE IF EXISTS casino_jackpots;
DROP TABLE IF EXISTS room_tables;
DROP TABLE IF EXISTS rocket_rounds;

-- 5. Stored settings. Canlı ayarlar: the retired keys' rows go, and a saved "Kapalı özellikler" list loses 'games'
-- (no such switch now; a rollback to such a save still validates). Seviye ayarları: Cömertlik's retired perk.
DELETE FROM live_settings WHERE key IN ('casino_off', 'casino_open', 'games_staff', 'casino_max_bet', 'casino_daily_rounds', 'rocket_house_pct',
  'lucky_announce_min_coins', 'lucky_bag_coins', 'lucky_bag_coin_packets', 'lucky_bag_gift_counts', 'lucky_bag_gift_packets', 'lucky_bag_delays',
  'lucky_bags_open', 'lucky_bag_seconds');
UPDATE live_settings SET value = CASE WHEN jsonb_array_length(value - 'games') = 0 THEN 'null'::jsonb ELSE value - 'games' END
 WHERE key = 'features_off' AND jsonb_typeof(value) = 'array' AND value ? 'games';
UPDATE level_settings SET doc = jsonb_set(doc, '{perks}', coalesce((SELECT jsonb_agg(p) FROM jsonb_array_elements(doc->'perks') p WHERE p->>'key' IS DISTINCT FROM 'casino'), '[]'::jsonb))
 WHERE jsonb_typeof(doc->'perks') = 'array' AND EXISTS (SELECT 1 FROM jsonb_array_elements(doc->'perks') p WHERE p->>'key' = 'casino');

ALTER TABLE ledger ENABLE TRIGGER ledger_append_only;
ALTER TABLE live_settings ENABLE TRIGGER live_settings_append_only;

-- 6. The arcade room theme is gone (catalog.mjs ROOM_THEMES): its rooms take the plain one.
UPDATE rooms SET theme = 'chat' WHERE theme = 'game';
