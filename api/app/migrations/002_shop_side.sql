-- Reasons become a list, so editing a line can clear its own reason and keep the others.
ALTER TABLE orders ADD COLUMN person_reasons text[] NOT NULL DEFAULT '{}';
UPDATE orders SET person_reasons = ARRAY[person_reason] WHERE person_reason IS NOT NULL;
ALTER TABLE orders DROP COLUMN person_reason;

-- Visitors can approve their own demo orders, which uses up stock. This is the level to refill to.
ALTER TABLE parts ADD COLUMN demo_stock_qty integer CHECK (demo_stock_qty >= 0);
