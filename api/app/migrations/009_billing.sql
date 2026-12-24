-- What goes on a bill. One row, edited under Bill setup.
CREATE TABLE shop_logos (version text PRIMARY KEY, image bytea NOT NULL);
CREATE TABLE shop_profile (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    name text NOT NULL DEFAULT 'Parts Desk',
    address text NOT NULL DEFAULT '',
    state text NOT NULL DEFAULT '33',            -- GST state code
    phone text NOT NULL DEFAULT '',
    email text NOT NULL DEFAULT '',
    tax_mode text NOT NULL DEFAULT 'none' CHECK (tax_mode IN ('none', 'regular', 'composition')),
    gstin text NOT NULL DEFAULT '',
    gst_rate numeric(4,2) NOT NULL DEFAULT 18,   -- for parts without their own
    hsn text NOT NULL DEFAULT '8714',
    prefix text NOT NULL DEFAULT 'PD',
    footer text NOT NULL DEFAULT '',
    upi_id text NOT NULL DEFAULT '',
    logo text REFERENCES shop_logos
);
INSERT INTO shop_profile DEFAULT VALUES;

ALTER TABLE parts ADD COLUMN hsn text, ADD COLUMN gst_rate numeric(4,2);
-- Name, address, GSTIN and state for a customer who wants them on the bill.
ALTER TABLE customers ADD COLUMN bill_to jsonb NOT NULL DEFAULT '{}';

ALTER TABLE orders
    ADD COLUMN token text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
    ADD COLUMN payable boolean NOT NULL DEFAULT false,  -- approved since payments were added
    ADD COLUMN handed_over_at timestamptz,
    -- Something happened that staff haven't seen: cancelled, cancel_asked, paid, says_paid,
    -- paid_late or paid_twice.
    ADD COLUMN news text;
CREATE UNIQUE INDEX orders_token ON orders (token);
CREATE INDEX orders_news ON orders (id) WHERE news IS NOT NULL;

CREATE TABLE payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders,
    method text NOT NULL CHECK (method IN ('online', 'cash', 'upi', 'card', 'bank')),
    amount_paise bigint NOT NULL CHECK (amount_paise > 0),
    status text NOT NULL CHECK (status IN ('open', 'paid', 'closed', 'refunding', 'refunded')),
    link_id text UNIQUE,
    url text,
    provider_payment_id text UNIQUE,
    refund_id text,
    refund_error text,
    refund_tries int NOT NULL DEFAULT 0,  -- a refund that failed for certain gets a new key
    note text NOT NULL DEFAULT '',
    staff_id uuid REFERENCES staff,
    created_at timestamptz NOT NULL DEFAULT now(),
    checked_at timestamptz NOT NULL DEFAULT now(),
    paid_at timestamptz,
    refunded_at timestamptz
);
CREATE INDEX payments_order ON payments (order_id, created_at);
CREATE UNIQUE INDEX one_open_link ON payments (order_id) WHERE status = 'open';

-- A bill is a copy of everything on it, and never changes. A cancelled one gets a credit note.
CREATE TABLE bills (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders,
    kind text NOT NULL CHECK (kind IN ('bill', 'credit')),
    number text NOT NULL UNIQUE CHECK (length(number) <= 16),
    total_paise bigint NOT NULL,
    data jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (order_id, kind)
);
CREATE TABLE bill_counters (
    kind text NOT NULL, year text NOT NULL, last int NOT NULL, PRIMARY KEY (kind, year)
);
