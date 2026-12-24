ALTER TABLE parts
    ADD COLUMN min_stock integer NOT NULL DEFAULT 3 CHECK (min_stock >= 0),
    ADD COLUMN location text NOT NULL DEFAULT '',
    ADD COLUMN notes text NOT NULL DEFAULT '',
    ADD COLUMN cost_paise integer CHECK (cost_paise >= 0),
    ADD COLUMN image text;  -- a hash of the photo, so a new photo gets a new address

-- Kept in the database because the server's own disk is wiped on every deploy.
CREATE TABLE part_images (
    part_id uuid PRIMARY KEY REFERENCES parts ON DELETE CASCADE,
    photo bytea NOT NULL,
    thumb bytea NOT NULL
);

-- The history now covers every movement: sales, deliveries, damage, returns and edits.
ALTER TABLE part_changes
    DROP CONSTRAINT part_changes_field_check,
    ALTER COLUMN staff_id DROP NOT NULL,
    ALTER COLUMN new_value DROP NOT NULL,
    ADD COLUMN reason text,
    ADD COLUMN note text NOT NULL DEFAULT '',
    ADD COLUMN order_id uuid REFERENCES orders ON DELETE SET NULL,
    ADD CONSTRAINT part_changes_field_check CHECK (field IN (
        'stock_qty', 'price_paise', 'cost_paise', 'added', 'details', 'archived', 'restored'));
