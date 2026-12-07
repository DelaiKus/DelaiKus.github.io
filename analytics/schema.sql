CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  page_path TEXT NOT NULL,
  page_title TEXT,
  referrer_host TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  section_id TEXT,
  section_title TEXT,
  link_kind TEXT,
  link_host TEXT,
  link_path TEXT,
  link_label TEXT,
  country TEXT,
  region TEXT,
  region_code TEXT,
  city TEXT,
  timezone TEXT,
  asn INTEGER,
  as_org TEXT
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_time
  ON analytics_events (occurred_at);

CREATE INDEX IF NOT EXISTS idx_analytics_events_type_time
  ON analytics_events (event_type, occurred_at);

CREATE INDEX IF NOT EXISTS idx_analytics_events_location_time
  ON analytics_events (country, region, city, occurred_at);

CREATE INDEX IF NOT EXISTS idx_analytics_events_page_time
  ON analytics_events (page_path, occurred_at);

CREATE INDEX IF NOT EXISTS idx_analytics_events_link_time
  ON analytics_events (link_kind, link_host, occurred_at);
