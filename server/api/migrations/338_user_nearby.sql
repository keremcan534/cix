-- Yakındakiler (nearby.mjs, docs/YAKINDAKILER.md): the phone's approximate location, only as the middle of a cell of
-- about 5.5 km, only the last one, emptied 7 days after it was last sent, when the permission or the setting is turned
-- off and with the account. `hidden` (Uzaklığımı gizle): it is never used for anyone else. `moved_at`, `moves`: how
-- often the cell changed today; kept when the location is emptied, so emptying it doesn't start the count again.
-- Older code never reads the table.
CREATE TABLE IF NOT EXISTS user_nearby (
  user_id    uuid PRIMARY KEY REFERENCES users(id),
  lat        double precision,
  lon        double precision,
  located_at timestamptz,
  hidden     boolean NOT NULL DEFAULT false,
  moved_at   timestamptz,
  moves      integer NOT NULL DEFAULT 0,
  CHECK ((lat IS NULL) = (lon IS NULL) AND (lat IS NULL) = (located_at IS NULL))
);
CREATE INDEX IF NOT EXISTS user_nearby_cell ON user_nearby (lat, lon) WHERE lat IS NOT NULL;
CREATE INDEX IF NOT EXISTS user_nearby_located ON user_nearby (located_at) WHERE lat IS NOT NULL;
-- Everyone of one city (Yakındakiler without a location).
CREATE INDEX IF NOT EXISTS users_city ON users (city) WHERE city IS NOT NULL AND deleted_at IS NULL;
