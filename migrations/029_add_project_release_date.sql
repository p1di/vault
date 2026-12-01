-- Add custom release_date to projects (ISO YYYY-MM-DD, YYYY-MM, or year/text)
ALTER TABLE projects ADD COLUMN release_date TEXT;
