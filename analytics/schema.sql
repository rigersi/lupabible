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

-- One record per browser, UTC day and explicitly chosen study level.
CREATE TABLE IF NOT EXISTS study_depth_events (
  device_id TEXT NOT NULL,
  day INTEGER NOT NULL,
  level TEXT NOT NULL,
  PRIMARY KEY (device_id, day, level)
);

-- Estimated active minutes per browser and study level (UTC).
CREATE TABLE IF NOT EXISTS study_depth_minutes (
  device_id TEXT NOT NULL,
  minute INTEGER NOT NULL,
  level TEXT NOT NULL,
  PRIMARY KEY (device_id, minute, level)
);
