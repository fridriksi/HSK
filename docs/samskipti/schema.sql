-- Samskipti: samantekt á gagnagrunnsskema (D1 / SQLite) eins og það er eftir migrations
-- 0008, 0019, 0041, 0051, 0062 og 0064 í verkefni HSK.
-- Í nýju verkefni: keyrið sem eina migration. Línur merktar [HSK] vísa í töflur sem eru ekki hluti
-- af Samskiptum (clubs, users, persons); fjarlægið REFERENCES eða dálkinn ef þær eru ekki til.

-- Tengiliðir sem hægt er að senda á
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '' COLLATE NOCASE,
  phone TEXT NOT NULL DEFAULT '',
  club_id INTEGER REFERENCES clubs(id) ON DELETE SET NULL,        -- [HSK] eining/hópur; NULL = aðaleiningin
  kind TEXT NOT NULL DEFAULT 'felagi',                             -- hlutverk, sjá KINDS í campaigns.ts
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'handvirkt',                        -- handvirkt | innflutningur | stjorn | felag
  person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,     -- [HSK] einstaklingaskrá (aldur, stjórnir)
  unsubscribed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS contacts_club ON contacts(club_id);
CREATE INDEX IF NOT EXISTS contacts_person ON contacts(person_id);
CREATE UNIQUE INDEX IF NOT EXISTS contacts_email_club ON contacts(email, IFNULL(club_id, 0)) WHERE email <> '';

-- Útsendingar og sniðmát (is_template = 1)
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL DEFAULT 'email',
  status TEXT NOT NULL DEFAULT 'drog',                             -- drog | bidur_samthykktar | timasett | i_sendingu | sent | rusl
  is_template INTEGER NOT NULL DEFAULT 0,
  internal_name TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  sender_club_id INTEGER REFERENCES clubs(id) ON DELETE SET NULL, -- [HSK] NULL = aðaleiningin sendir
  subject TEXT NOT NULL DEFAULT '',
  header_image TEXT NOT NULL DEFAULT '',                           -- eldra snið (fyrir kubbaritil)
  body_html TEXT NOT NULL DEFAULT '',                              -- eldra snið (fyrir kubbaritil)
  content_json TEXT,                                               -- kubbaritill: { v, preheader, design, blocks[] }
  reply_to TEXT NOT NULL DEFAULT '',
  track_clicks INTEGER NOT NULL DEFAULT 1,
  audience TEXT NOT NULL DEFAULT '{}',                             -- JSON, sjá type Audience í campaigns.ts
  test_sent_at TEXT,
  scheduled_at TEXT,
  sent_at TEXT,
  recipient_count INTEGER NOT NULL DEFAULT 0,
  sendable_count INTEGER NOT NULL DEFAULT 0,
  parent_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,  -- framhaldsútsending
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,     -- [HSK] notendur vefumsjónar
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS campaigns_status ON campaigns(status, updated_at DESC);

-- Einn viðtakandi útsendingar. reason er staðlaður kóði; raw_error geymir hrátt villuboð aðeins hér.
CREATE TABLE IF NOT EXISTS campaign_recipients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued',                           -- queued | sent | delivered | failed | skipped
  reason TEXT NOT NULL DEFAULT '',                                 -- ekkert_netfang | ogilt_netfang | afthakkad | ovirkt | villa
  raw_error TEXT NOT NULL DEFAULT '',
  message_id TEXT,
  sent_at TEXT,
  delivered_at TEXT,
  opened_at TEXT,
  clicked_at TEXT,
  claim TEXT,                                                      -- lota tekin frá af einni keyrslu biðraðar
  claimed_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0                              -- hafnanir póstþjónustu; eftir 3 = mistókst
);
CREATE INDEX IF NOT EXISTS campaign_recipients_campaign ON campaign_recipients(campaign_id, status);
CREATE INDEX IF NOT EXISTS campaign_recipients_message ON campaign_recipients(message_id);
CREATE INDEX IF NOT EXISTS campaign_recipients_claim ON campaign_recipients(campaign_id, status, claim);
-- Hver viðtakandi aðeins einu sinni í hverri útsendingu
CREATE UNIQUE INDEX IF NOT EXISTS campaign_recipients_once ON campaign_recipients(campaign_id, email COLLATE NOCASE) WHERE email <> '';

CREATE TABLE IF NOT EXISTS campaign_clicks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  recipient_id INTEGER REFERENCES campaign_recipients(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  clicked_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS campaign_clicks_campaign ON campaign_clicks(campaign_id);

-- Netföng sem aldrei má senda á aftur (hart skopp, ruslpóstskvörtun, handvirkt)
CREATE TABLE IF NOT EXISTS suppressions (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Afskráningar (haldast þótt tengilið sé eytt)
CREATE TABLE IF NOT EXISTS unsubscribes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL COLLATE NOCASE,
  contact_id INTEGER,
  campaign_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS unsubscribes_created ON unsubscribes(created_at);

-- Póstsaga kerfispósts: aðeins viðtakandi og efnislína, aldrei meginmál. Eytt eftir eitt ár (cron).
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

-- Sniðmát: fundarboð (dæmi)
INSERT INTO campaigns (status, is_template, internal_name, subject, body_html)
SELECT 'drog', 1, 'Sniðmát: Fundarboð', 'Fundarboð: [heiti fundar]',
  '<p>Kæru félagar,</p><p>Boðað er til [heiti fundar] [Dagsetning] kl. [tími] í [fundarstaður].</p><p><strong>Dagskrá:</strong></p><ol><li>Fundarsetning</li><li>[Dagskrárliður]</li><li>Önnur mál</li></ol><p>Með kveðju,<br>[Nafn], formaður</p>'
WHERE NOT EXISTS (SELECT 1 FROM campaigns WHERE is_template = 1 AND internal_name = 'Sniðmát: Fundarboð');
