-- Aile parçası silme (owners, 4 Dec 2026: "yönetim panelinde sınır istemiyorum"): a piece can be deleted from the
-- panel. Its row stays (who held it, the treasury's history point to it) with deleted_at; it leaves the catalog, is
-- taken back from every family and member and taken off wherever it was worn (family-eco.mjs).
ALTER TABLE family_items ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE family_items ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES users(id) ON DELETE SET NULL;
