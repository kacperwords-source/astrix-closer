-- skrzynki Gmail (jedna organizacja Workspace): osobny, zaszyfrowany token odświeżania dla każdej
CREATE TABLE IF NOT EXISTS gmail_accounts (
  email TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ok',
  added_at INTEGER NOT NULL
);
-- stary zapis jednego tokenu (nieużywany od wersji z wieloma skrzynkami)
DELETE FROM kv WHERE k = 'gmail_refresh';
