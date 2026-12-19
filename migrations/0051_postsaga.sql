-- Póstsaga: kerfispóstur sem vefurinn sendir (innskráning, tilkynningar, prufupóstar) og staða hans frá Resend.
-- Aðeins viðtakandi og efnislína eru geymd, aldrei meginmál (í því eru t.d. innskráningartenglar). Eytt eftir eitt ár.
CREATE TABLE IF NOT EXISTS mail_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'kerfi',
  provider TEXT NOT NULL DEFAULT '',
  message_id TEXT,
  status TEXT NOT NULL DEFAULT 'sent',
  error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  delivered_at TEXT,
  opened_at TEXT,
  clicked_at TEXT
);
CREATE INDEX IF NOT EXISTS mail_log_created ON mail_log(created_at DESC);
CREATE INDEX IF NOT EXISTS mail_log_message ON mail_log(message_id);
CREATE INDEX IF NOT EXISTS mail_log_email ON mail_log(to_email);
