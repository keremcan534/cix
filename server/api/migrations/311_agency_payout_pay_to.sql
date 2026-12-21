-- Ajans ödeme talebinin ödeme bilgisi (owners, 21 Dec 2026: "yayıncılardaki gibi IBAN ve hesap sahibi alanı"): where
-- staff send a payout requested from the app (agency.mjs payouts/request), copied onto the request as it was typed,
-- with the same rules as a diamond withdrawal (withdraw.mjs payoutDetails: plain Latin letters, an IBAN without
-- spaces). holder_matches_id: the holder against the name on the agency owner's verified ID document
-- (verify-rules.mjs holderMatches; null without one). All null on a request from an older app, and on a transfer to a
-- Jeton Noktası or to the owner's own diamonds (payouts/bank, payouts/self), which send no money from the bank.
ALTER TABLE agency_payouts
  ADD COLUMN pay_method text CHECK (pay_method IN ('iban', 'other')),
  ADD COLUMN pay_holder text CHECK (char_length(pay_holder) <= 80),
  ADD COLUMN pay_account text CHECK (char_length(pay_account) <= 120),
  ADD COLUMN holder_matches_id boolean,
  ADD CONSTRAINT agency_payouts_pay_to_whole CHECK ((pay_method IS NULL) = (pay_holder IS NULL) AND (pay_method IS NULL) = (pay_account IS NULL));
