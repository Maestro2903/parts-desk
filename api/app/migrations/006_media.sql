-- Voice notes and photos customers send. Kept in the database, because the server's disk is wiped
-- on every deploy, and deleted after 30 days.
CREATE TABLE message_media (
    message_id uuid PRIMARY KEY REFERENCES messages ON DELETE CASCADE,
    mime text NOT NULL,
    data bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX message_media_age ON message_media (created_at);
