-- Takvim ve Özel Günler (calendar.mjs, calendar-rules.mjs, docs/TAKVIM.md): one calendar for the burç seasons and the
-- special days. An event is a lasting definition (its date model and rule, the windows around its real day, its
-- content profile, its state); calendar_dates holds a year's verified day where the rule can't compute it (bayramlar,
-- kandiller) or a manual exception; calendar_items links existing gifts and shop items to it, which are then sold
-- only while one of their ready events' sale window is open. Nothing here refers to a person: the actor of every
-- change is in audit_events.

CREATE SEQUENCE calendar_rev_seq;

CREATE TABLE calendar_events (
  id            bigserial PRIMARY KEY,
  -- The seeded ones' fixed name ('burc-yay', 'cumhuriyet'); null for those staff add.
  key           text UNIQUE CHECK (key ~ '^[a-z0-9-]{2,40}$'),
  category      text NOT NULL,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
  description   text NOT NULL DEFAULT '' CHECK (char_length(description) <= 300),
  model         text NOT NULL CHECK (model IN ('fixed', 'nth', 'range', 'yearly', 'once')),
  rule          jsonb NOT NULL,
  -- Days around the real day: the event begins `before` earlier and ends `after` later; the sale its own (null: the event's).
  before_days   int NOT NULL DEFAULT 0 CHECK (before_days BETWEEN 0 AND 60),
  after_days    int NOT NULL DEFAULT 0 CHECK (after_days BETWEEN 0 AND 60),
  sale_before   int CHECK (sale_before BETWEEN 0 AND 60),
  sale_after    int CHECK (sale_after BETWEEN 0 AND 60),
  announce_days int NOT NULL DEFAULT 0 CHECK (announce_days BETWEEN 0 AND 30),
  profile       text NOT NULL,
  notify        boolean NOT NULL DEFAULT false,
  priority      int NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 100),
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'paused', 'archived')),
  rev           bigint NOT NULL DEFAULT nextval('calendar_rev_seq'),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE calendar_dates (
  event_id    bigint NOT NULL REFERENCES calendar_events (id) ON DELETE CASCADE,
  year        int NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  starts_on   date NOT NULL,
  days        int NOT NULL CHECK (days BETWEEN 1 AND 62),
  -- Where the day comes from (Diyanet's yearly table, Resmî Gazete, a decision of the team).
  source      text NOT NULL CHECK (char_length(source) BETWEEN 2 AND 120),
  verified    boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, year)
);

CREATE TABLE calendar_items (
  event_id   bigint NOT NULL REFERENCES calendar_events (id) ON DELETE CASCADE,
  -- gift: a gift's id (catalog.mjs or an admin's); shop: a shop item's or an emoji pack's sku.
  item_kind  text NOT NULL CHECK (item_kind IN ('gift', 'shop')),
  item_id    text NOT NULL CHECK (char_length(item_id) BETWEEN 1 AND 40),
  sort       int NOT NULL DEFAULT 0,
  PRIMARY KEY (event_id, item_kind, item_id)
);
CREATE INDEX calendar_items_item ON calendar_items (item_kind, item_id);

-- The set of events whose sale is open, as the sweep last saw it, and how many times it changed: added to the
-- catalog's version, so every phone reads the catalog again when a season opens or closes.
CREATE TABLE calendar_state (
  id         int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  open_ids   text NOT NULL DEFAULT '',
  flips      bigint NOT NULL DEFAULT 0,
  changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO calendar_state DEFAULT VALUES;

-- The drafts the owners' spec asks for: the 12 burç seasons and Turkey's days. All start as drafts: nothing is shown
-- or sold until staff link content and set one ready. The religious days move every year: they need the year's
-- verified date (Diyanet) before they can run.
INSERT INTO calendar_events (key, category, name, model, rule, profile, notify) VALUES
  ('burc-koc', 'burc', 'Koç Burcu', 'range', '{"from":{"month":3,"day":21},"to":{"month":4,"day":19}}', 'celebration', true),
  ('burc-boga', 'burc', 'Boğa Burcu', 'range', '{"from":{"month":4,"day":20},"to":{"month":5,"day":20}}', 'celebration', true),
  ('burc-ikizler', 'burc', 'İkizler Burcu', 'range', '{"from":{"month":5,"day":21},"to":{"month":6,"day":20}}', 'celebration', true),
  ('burc-yengec', 'burc', 'Yengeç Burcu', 'range', '{"from":{"month":6,"day":21},"to":{"month":7,"day":22}}', 'celebration', true),
  ('burc-aslan', 'burc', 'Aslan Burcu', 'range', '{"from":{"month":7,"day":23},"to":{"month":8,"day":22}}', 'celebration', true),
  ('burc-basak', 'burc', 'Başak Burcu', 'range', '{"from":{"month":8,"day":23},"to":{"month":9,"day":22}}', 'celebration', true),
  ('burc-terazi', 'burc', 'Terazi Burcu', 'range', '{"from":{"month":9,"day":23},"to":{"month":10,"day":22}}', 'celebration', true),
  ('burc-akrep', 'burc', 'Akrep Burcu', 'range', '{"from":{"month":10,"day":23},"to":{"month":11,"day":21}}', 'celebration', true),
  ('burc-yay', 'burc', 'Yay Burcu', 'range', '{"from":{"month":11,"day":22},"to":{"month":12,"day":21}}', 'celebration', true),
  ('burc-oglak', 'burc', 'Oğlak Burcu', 'range', '{"from":{"month":12,"day":22},"to":{"month":1,"day":19}}', 'celebration', true),
  ('burc-kova', 'burc', 'Kova Burcu', 'range', '{"from":{"month":1,"day":20},"to":{"month":2,"day":18}}', 'celebration', true),
  ('burc-balik', 'burc', 'Balık Burcu', 'range', '{"from":{"month":2,"day":19},"to":{"month":3,"day":20}}', 'celebration', true),
  ('yilbasi', 'resmi', 'Yılbaşı', 'fixed', '{"month":1,"day":1,"days":1}', 'celebration', true),
  ('sevgililer', 'uluslararasi', 'Sevgililer Günü', 'fixed', '{"month":2,"day":14,"days":1}', 'celebration', true),
  ('kadinlar', 'uluslararasi', 'Dünya Kadınlar Günü', 'fixed', '{"month":3,"day":8,"days":1}', 'celebration', true),
  ('canakkale', 'anma', 'Çanakkale Zaferi ve Şehitleri Anma Günü', 'fixed', '{"month":3,"day":18,"days":1}', 'commemoration', false),
  ('23-nisan', 'milli', 'Ulusal Egemenlik ve Çocuk Bayramı', 'fixed', '{"month":4,"day":23,"days":1}', 'celebration', true),
  ('1-mayis', 'resmi', 'Emek ve Dayanışma Günü', 'fixed', '{"month":5,"day":1,"days":1}', 'celebration', true),
  ('anneler', 'uluslararasi', 'Anneler Günü', 'nth', '{"month":5,"weekday":0,"nth":2,"days":1}', 'celebration', true),
  ('19-mayis', 'milli', 'Atatürk''ü Anma, Gençlik ve Spor Bayramı', 'fixed', '{"month":5,"day":19,"days":1}', 'celebration', true),
  ('babalar', 'uluslararasi', 'Babalar Günü', 'nth', '{"month":6,"weekday":0,"nth":3,"days":1}', 'celebration', true),
  ('15-temmuz', 'anma', 'Demokrasi ve Millî Birlik Günü', 'fixed', '{"month":7,"day":15,"days":1}', 'commemoration', false),
  ('30-agustos', 'milli', 'Zafer Bayramı', 'fixed', '{"month":8,"day":30,"days":1}', 'celebration', true),
  ('cumhuriyet', 'milli', 'Cumhuriyet Bayramı', 'fixed', '{"month":10,"day":29,"days":1}', 'celebration', true),
  ('10-kasim', 'anma', 'Atatürk''ü Anma Günü', 'fixed', '{"month":11,"day":10,"days":1}', 'commemoration', false),
  ('ogretmenler', 'kulturel', 'Öğretmenler Günü', 'fixed', '{"month":11,"day":24,"days":1}', 'cultural', true),
  ('ramazan-ayi', 'dini', 'Ramazan Ayı', 'yearly', '{"days":30}', 'religious', false),
  ('ramazan-bayrami', 'dini', 'Ramazan Bayramı', 'yearly', '{"days":3}', 'religious', false),
  ('kurban-bayrami', 'dini', 'Kurban Bayramı', 'yearly', '{"days":4}', 'religious', false),
  ('regaip', 'dini', 'Regaip Kandili', 'yearly', '{"days":1}', 'religious', false),
  ('mirac', 'dini', 'Miraç Kandili', 'yearly', '{"days":1}', 'religious', false),
  ('berat', 'dini', 'Berat Kandili', 'yearly', '{"days":1}', 'religious', false),
  ('kadir', 'dini', 'Kadir Gecesi', 'yearly', '{"days":1}', 'religious', false),
  ('mevlid', 'dini', 'Mevlid Kandili', 'yearly', '{"days":1}', 'religious', false);

-- The religious days' verified dates (Diyanet İşleri Başkanlığı, Vakit Hesaplama › Dini Günler, read 8 Dec 2026:
-- dinigunler.php?yil=2026, icerik.php?icerik=154 for 2027, icerik=185 for 2028). A kandil is the night of the listed
-- day (2028's table writes it "11/12 Ocak": the first). Ramazan Ayı runs from its first day to the eve of the bayram.
INSERT INTO calendar_dates (event_id, year, starts_on, days, source, verified)
SELECT e.id, d.year, d.starts_on::date, d.days, 'Diyanet Dini Günler ' || d.year || ' (vakithesaplama.diyanet.gov.tr)', true
  FROM (VALUES
    ('regaip', 2026, '2026-12-10', 1), ('regaip', 2027, '2027-12-02', 1), ('regaip', 2028, '2028-11-23', 1),
    ('mirac', 2027, '2027-01-04', 1), ('mirac', 2028, '2028-12-13', 1),
    ('berat', 2027, '2027-01-22', 1), ('berat', 2028, '2028-01-11', 1),
    ('ramazan-ayi', 2027, '2027-02-08', 29), ('ramazan-ayi', 2028, '2028-01-28', 29),
    ('kadir', 2027, '2027-03-05', 1), ('kadir', 2028, '2028-02-22', 1),
    ('ramazan-bayrami', 2027, '2027-03-09', 3), ('ramazan-bayrami', 2028, '2028-02-26', 3),
    ('kurban-bayrami', 2027, '2027-05-16', 4), ('kurban-bayrami', 2028, '2028-05-05', 4),
    ('mevlid', 2027, '2027-08-13', 1), ('mevlid', 2028, '2028-08-02', 1)
  ) AS d (key, year, starts_on, days)
  JOIN calendar_events e ON e.key = d.key;

-- The seeded rows don't count as changes: a fresh server's /api/config and catalog version start at 0 (calendarRev).
UPDATE calendar_events SET rev = 0;
