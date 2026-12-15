-- Ajans dışından asistan (owners, 15 Dec 2026; docs/AJANS_ASISTANI.md): an owner may name someone who is neither a
-- streamer nor on the team of the agency (a man, mostly: men can't be streamers). Such an assignment is not ended when
-- the person "isn't one of the agency's own" (that is what it is from the start); it ends as any other (removed with
-- consent, by the centre, the account deleted) or when the person joins another agency as a streamer.
ALTER TABLE agency_assistants ADD COLUMN IF NOT EXISTS outside boolean NOT NULL DEFAULT false;
