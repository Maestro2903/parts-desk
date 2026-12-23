CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE customers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    channel text NOT NULL CHECK (channel IN ('web', 'whatsapp')),
    external_id text NOT NULL,
    name text NOT NULL,
    language text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ta', 'hi')),
    is_fake boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (channel, external_id)
);

CREATE TABLE staff (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    email text NOT NULL UNIQUE,
    role text NOT NULL DEFAULT 'staff' CHECK (role IN ('staff', 'owner')),
    active boolean NOT NULL DEFAULT true
);

CREATE TABLE parts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    sku text NOT NULL UNIQUE,
    name text NOT NULL,
    brand text NOT NULL,
    category text NOT NULL,
    unit text NOT NULL DEFAULT 'piece',
    price_paise integer NOT NULL CHECK (price_paise >= 0),
    stock_qty integer NOT NULL CHECK (stock_qty >= 0),
    active boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE part_aliases (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    part_id uuid NOT NULL REFERENCES parts ON DELETE CASCADE,
    alias text NOT NULL,
    language text NOT NULL,
    embedding vector(1024),
    UNIQUE (part_id, alias)
);
CREATE INDEX part_aliases_embedding ON part_aliases USING hnsw (embedding vector_cosine_ops);

-- A part with no rows here fits any vehicle.
CREATE TABLE part_fitments (
    part_id uuid NOT NULL REFERENCES parts ON DELETE CASCADE,
    make text NOT NULL,
    model text NOT NULL,
    year_from integer,
    year_to integer,
    PRIMARY KEY (part_id, make, model)
);

CREATE TABLE messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
    channel text NOT NULL CHECK (channel IN ('web', 'whatsapp')),
    external_id text NOT NULL,
    customer_id uuid NOT NULL REFERENCES customers,
    order_id uuid,
    direction text NOT NULL CHECK (direction IN ('in', 'out')),
    kind text NOT NULL CHECK (kind IN ('text', 'voice', 'image', 'question', 'confirmation')),
    body text NOT NULL,
    options jsonb NOT NULL DEFAULT '[]',
    media_key text,
    status text NOT NULL CHECK (status IN ('received', 'done', 'failed', 'queued', 'sent')),
    attempts integer NOT NULL DEFAULT 0,
    error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (channel, external_id)
);
CREATE INDEX messages_customer ON messages (customer_id, seq);
CREATE INDEX messages_unfinished ON messages (created_at) WHERE status = 'received';

CREATE TABLE orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_no bigint GENERATED ALWAYS AS IDENTITY (START WITH 1001) UNIQUE,
    customer_id uuid NOT NULL REFERENCES customers,
    source_message_id uuid NOT NULL UNIQUE REFERENCES messages,
    status text NOT NULL DEFAULT 'collecting' CHECK (
        status IN ('collecting', 'awaiting_approval', 'confirmed', 'rejected', 'cancelled')),
    needs_person boolean NOT NULL DEFAULT false,
    person_reason text,
    total_paise bigint NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
    version integer NOT NULL DEFAULT 1,
    approved_by uuid REFERENCES staff,
    approved_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT confirmed_needs_approval CHECK (
        status <> 'confirmed' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);
CREATE INDEX orders_status ON orders (status, created_at);
CREATE INDEX orders_customer ON orders (customer_id, created_at);
-- One conversation can only have one order waiting on a question.
CREATE UNIQUE INDEX one_collecting_order ON orders (customer_id) WHERE status = 'collecting';

ALTER TABLE messages ADD FOREIGN KEY (order_id) REFERENCES orders;
CREATE UNIQUE INDEX one_confirmation_per_order ON messages (order_id) WHERE kind = 'confirmation';

CREATE TABLE order_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE,
    position integer NOT NULL,
    raw_text text NOT NULL,
    vehicle text,
    part_id uuid REFERENCES parts,
    qty integer CHECK (qty > 0),
    unit_price_paise integer CHECK (unit_price_paise >= 0),
    line_total_paise bigint GENERATED ALWAYS AS (qty::bigint * unit_price_paise) STORED,
    match_method text NOT NULL,
    match_score real NOT NULL DEFAULT 0,
    candidates jsonb NOT NULL DEFAULT '[]',
    stock_ok boolean,
    UNIQUE (order_id, position)
);

CREATE TABLE clarifications (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id uuid NOT NULL UNIQUE REFERENCES orders ON DELETE CASCADE,
    order_line_id uuid NOT NULL REFERENCES order_lines ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('choice', 'quantity', 'details')),
    question text NOT NULL,
    options jsonb NOT NULL DEFAULT '[]',
    asked_at timestamptz NOT NULL DEFAULT now(),
    answer_message_id uuid REFERENCES messages
);

CREATE TABLE order_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE,
    actor text NOT NULL,
    action text NOT NULL,
    before jsonb,
    after jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_order ON order_events (order_id, id);

CREATE TABLE model_calls (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    message_id uuid REFERENCES messages,
    purpose text NOT NULL,
    model text NOT NULL,
    tokens_in integer NOT NULL DEFAULT 0,
    tokens_out integer NOT NULL DEFAULT 0,
    cost_usd numeric(12, 8) NOT NULL DEFAULT 0,
    latency_ms integer NOT NULL,
    ok boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX model_calls_day ON model_calls (created_at);
