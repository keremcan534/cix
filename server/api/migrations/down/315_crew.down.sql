-- Undo of 315_crew.sql: the wall and its tables go. The test accounts become ordinary accounts again: close them (or
-- empty their balances) before this, or what they made while testing can be cashed out and counted.
DROP TRIGGER IF EXISTS crew_wall ON ledger;
DROP TRIGGER IF EXISTS crew_wall ON gift_events;
DROP TRIGGER IF EXISTS crew_wall ON coin_transfers;
DROP TRIGGER IF EXISTS crew_wall ON entitlements;
DROP TRIGGER IF EXISTS crew_wall ON bonds;
DROP TRIGGER IF EXISTS crew_wall ON calls;
DROP TRIGGER IF EXISTS crew_wall ON referrals;
DROP TRIGGER IF EXISTS crew_wall ON family_invites;
DROP TRIGGER IF EXISTS crew_wall ON family_members;
DROP TRIGGER IF EXISTS crew_wall ON agency_streamers;
DROP TRIGGER IF EXISTS crew_wall ON agency_assistants;
DROP TRIGGER IF EXISTS crew_wall ON agency_requests;
DROP TRIGGER IF EXISTS crew_wall ON bd_assignments;
DROP TRIGGER IF EXISTS crew_wall ON agencies;
DROP TRIGGER IF EXISTS crew_wall ON withdrawals;
DROP TRIGGER IF EXISTS crew_wall ON agency_payouts;
DROP TRIGGER IF EXISTS crew_wall ON purchases;
DROP FUNCTION IF EXISTS crew_pair();
DROP FUNCTION IF EXISTS crew_family();
DROP FUNCTION IF EXISTS crew_agency();
DROP FUNCTION IF EXISTS crew_agency_tree();
DROP FUNCTION IF EXISTS crew_money();
DROP TABLE IF EXISTS crew_accounts;
DROP FUNCTION IF EXISTS crew_accounts_keep();
DROP FUNCTION IF EXISTS is_crew(uuid);
DROP TABLE IF EXISTS crew_devices;
