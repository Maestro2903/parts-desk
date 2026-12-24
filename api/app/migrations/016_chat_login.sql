-- Customers sign in to the web chat with their phone and a code sent to it.
-- Set only when the code really went to the phone, never when a demo showed it on screen.
ALTER TABLE customers ADD COLUMN phone_verified_at timestamptz;
CREATE UNIQUE INDEX one_customer_per_phone ON customers (phone)
    WHERE channel = 'web' AND phone_verified_at IS NOT NULL;

CREATE TABLE chat_sessions (
    key_hash text PRIMARY KEY,
    customer_id uuid NOT NULL REFERENCES customers ON DELETE CASCADE,
    verified boolean NOT NULL,
    expires_at timestamptz NOT NULL
);
-- People who already gave a number stay signed in.
INSERT INTO chat_sessions (key_hash, customer_id, verified, expires_at)
    SELECT external_id, id, false, now() + interval '30 days' FROM customers
    WHERE channel = 'web' AND phone IS NOT NULL AND external_id ~ '^[0-9a-f]{64}$';

CREATE TABLE chat_codes (
    id uuid PRIMARY KEY,
    phone text NOT NULL,
    name text NOT NULL,
    code_hash text,  -- null when Twilio made the code
    tries integer NOT NULL DEFAULT 0,
    used boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_codes_recent ON chat_codes (created_at);
