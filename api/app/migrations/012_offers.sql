-- When stock is short, staff offer what is there and the customer answers.
CREATE TABLE offers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE,
    staff_id uuid NOT NULL REFERENCES staff,
    -- What each line becomes if they say yes. A quantity of 0 drops the line.
    lines jsonb NOT NULL,
    total_paise bigint NOT NULL,
    options jsonb NOT NULL,
    body text NOT NULL,
    status text NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'accepted', 'waiting', 'closed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    answered_at timestamptz
);
-- An order has one offer at a time: asked, or waiting for stock.
CREATE UNIQUE INDEX one_live_offer ON offers (order_id) WHERE status IN ('open', 'waiting');
