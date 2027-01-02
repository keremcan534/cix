-- Ana panel › Çarşı kazancı (shop-earnings.mjs) adds up every coin Çarşı took since the opening. Without this it read the
-- whole ledger, most of it games and gifts, each time the panel's home page opened. Only Çarşı's rows are in it.
CREATE INDEX ledger_shop ON ledger (created_at)
  WHERE currency = 'coin' AND detail ?| ARRAY['sku', 'decor', 'animation', 'seatColor', 'vipExtend', 'refundOf', 'refund'];
