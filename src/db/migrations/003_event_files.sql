-- The files an event changed (JSON {added, modified, removed}), shown by the "Show files" button.
ALTER TABLE events ADD COLUMN files TEXT;
