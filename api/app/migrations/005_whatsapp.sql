-- WhatsApp's own ID for a reply, so a later "could not deliver" notice finds the right message.
ALTER TABLE messages ADD COLUMN provider_id text;
CREATE UNIQUE INDEX messages_provider ON messages (provider_id) WHERE provider_id IS NOT NULL;
CREATE INDEX messages_queued ON messages (seq) WHERE status = 'queued';
-- Visitors can no longer open the shop side.
UPDATE staff SET active = false WHERE email = 'demo.visitor@example.com';
