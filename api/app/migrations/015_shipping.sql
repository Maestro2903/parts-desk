-- For e-way bills and for checking HSN codes.
ALTER TABLE shop_profile
    ADD COLUMN place text NOT NULL DEFAULT '',
    ADD COLUMN pincode text NOT NULL DEFAULT '',
    -- Sales over 5 crore a year need 6 digits instead of 4.
    ADD COLUMN hsn_digits int NOT NULL DEFAULT 4 CHECK (hsn_digits IN (4, 6)),
    -- Between states the limit is always 50,000 rupees. Inside one, each state sets its own.
    ADD COLUMN eway_limit_paise bigint NOT NULL DEFAULT 5000000 CHECK (eway_limit_paise >= 5000000);

-- Where the parts go. The order keeps its own copy, and the customer's is for next time.
ALTER TABLE customers ADD COLUMN send_to jsonb;
ALTER TABLE orders
    ADD COLUMN send_to jsonb,
    ADD COLUMN to_send boolean NOT NULL DEFAULT false;

CREATE TABLE shipments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE,
    method text NOT NULL CHECK (method IN ('post', 'courier', 'transport', 'own')),
    carrier text NOT NULL DEFAULT '',
    tracking_no text NOT NULL DEFAULT '',
    tracking_url text NOT NULL DEFAULT '',
    vehicle_no text NOT NULL DEFAULT '',
    transporter_id text NOT NULL DEFAULT '',
    distance_km int CHECK (distance_km BETWEEN 1 AND 4000),
    eway_no text NOT NULL DEFAULT '',
    eway_at timestamptz,                        -- when the number was entered
    eway_by_carrier boolean NOT NULL DEFAULT false,
    send_to jsonb,                              -- as it was when it left
    created_at timestamptz NOT NULL DEFAULT now(),
    sent_at timestamptz,
    delivered_at timestamptz,
    returned_at timestamptz
);
-- One parcel at a time. One that came back makes room for the next.
CREATE UNIQUE INDEX one_live_shipment ON shipments (order_id) WHERE returned_at IS NULL;
