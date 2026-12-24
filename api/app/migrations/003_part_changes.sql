-- Who changed a price or a count, and from what.
CREATE TABLE part_changes (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    part_id uuid NOT NULL REFERENCES parts ON DELETE CASCADE,
    staff_id uuid NOT NULL REFERENCES staff,
    field text NOT NULL CHECK (field IN ('stock_qty', 'price_paise', 'added')),
    old_value integer,
    new_value integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX part_changes_part ON part_changes (part_id, id DESC);
CREATE INDEX order_lines_part ON order_lines (part_id);
