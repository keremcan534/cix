-- Kişiselleştirilmiş giriş efekti (rank-custom-entry.mjs, docs/RUTBE_MOTORU.md): a Dük's own entrance from a template,
-- a colour and a short line, shown only after staff approve it. `live_*`: what rooms show (approved); `draft_*`: the
-- one waiting for staff (or turned down, with `reason`). One row a person; deleted with the account.
CREATE TABLE IF NOT EXISTS rank_custom_entries (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  live_template text,
  live_color text,
  live_line text,
  live_at timestamptz,
  draft_template text,
  draft_color text,
  draft_line text,
  draft_status text CHECK (draft_status IN ('pending', 'rejected')),
  draft_at timestamptz,
  reason text,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz
);
CREATE INDEX IF NOT EXISTS rank_custom_entries_pending ON rank_custom_entries (draft_at) WHERE draft_status = 'pending';
