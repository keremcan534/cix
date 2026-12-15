-- finance-sync.mjs syncGameNets: the last finished day whose API games' net (stakes − wins, per game provider) went to
-- the finance panel as the provider's usage (TingU's 12 % comes out of its deposit there), and the panel's refusal.
-- None yet: the first round starts from the first day any game was played.
ALTER TABLE finance_sync ADD COLUMN IF NOT EXISTS game_day date, ADD COLUMN IF NOT EXISTS game_error text;
