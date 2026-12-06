-- No study content, personal names, or IP addresses are stored here.
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  country TEXT
);
CREATE INDEX IF NOT EXISTS devices_last_seen ON devices(last_seen);
CREATE TABLE IF NOT EXISTS activity_minutes (
  device_id TEXT NOT NULL,
  minute INTEGER NOT NULL,
  country TEXT,
  PRIMARY KEY (device_id, minute)
);
CREATE INDEX IF NOT EXISTS activity_by_minute ON activity_minutes(minute);
