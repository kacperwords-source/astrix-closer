-- Astrix Closer: baza D1
CREATE TABLE IF NOT EXISTS profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  brand TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS clients_updated ON clients (archived, updated_at DESC);

-- numeracja AW/RRRRMMDD/NN: NN liczone osobno dla każdego dnia
CREATE TABLE IF NOT EXISTS numbers (
  day TEXT NOT NULL,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  client_id TEXT NOT NULL,
  issued_at INTEGER NOT NULL,
  PRIMARY KEY (day, seq),
  UNIQUE (client_id, kind)
);

-- drobne wartości: zaszyfrowany token Gmaila, jednorazowe stany logowania OAuth
CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL,
  expires_at INTEGER
);
