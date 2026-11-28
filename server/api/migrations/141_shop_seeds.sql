-- The owners' one-time additions to the shop, made once at the server's start (shop-items.mjs ownerShopWaves: the 18
-- voice waves of 28 Nov 2026, added as the team's own as if in Yönetim › Mağaza): which one was done, when, and the
-- items it added. A row here keeps it from running again, even after the team deletes or renames what it added.
CREATE TABLE shop_seeds (
  key     text PRIMARY KEY CHECK (char_length(key) BETWEEN 1 AND 60),
  done_at timestamptz NOT NULL DEFAULT now(),
  items   text[] NOT NULL DEFAULT '{}'
);
