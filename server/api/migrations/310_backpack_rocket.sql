-- Oda roketi's gift prizes (owners, 21 Dec 2026: party gifts as rocket prizes): a launch puts the gift its level names
-- in the winner's Çantam (backpack.mjs grantBagGift, ref rocket:<launch>:<slot>), as the call task puts Kalp there.
ALTER TABLE backpack_moves DROP CONSTRAINT IF EXISTS backpack_moves_source_check;
ALTER TABLE backpack_moves ADD CONSTRAINT backpack_moves_source_check CHECK (source IN ('call_task', 'send', 'rocket'));
