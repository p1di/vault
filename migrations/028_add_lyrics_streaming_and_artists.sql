-- Add lyrics to tracks
ALTER TABLE tracks ADD COLUMN lyrics TEXT;

-- Add streaming_links to projects
ALTER TABLE projects ADD COLUMN streaming_links TEXT;

-- Create artists table
CREATE TABLE IF NOT EXISTS artists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    photo_path TEXT,
    photo_mime TEXT,
    photo_updated_at TIMESTAMP,
    streaming_links TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_artists_name_lower ON artists(LOWER(name));
