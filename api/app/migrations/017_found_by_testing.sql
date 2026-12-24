-- "I've paid" and "cancel" can both be waiting for staff, and news only holds one of them.
ALTER TABLE orders ADD COLUMN says_paid boolean NOT NULL DEFAULT false;
UPDATE orders SET says_paid = true WHERE news = 'says_paid';

-- The number a customer last confirmed by text. If staff mistype it and put it back, the
-- customer can sign in to the same orders again.
ALTER TABLE customers ADD COLUMN verified_phone text;
UPDATE customers SET verified_phone = phone WHERE phone_verified_at IS NOT NULL;

-- Two sample parts had the same name, so neither could be put back after archiving it.
UPDATE parts SET name = name || ' (' || brand || ')'
WHERE sku IN ('OIL-20W40-V', 'OIL-20W40-K') AND name = 'Engine Oil 20W40 1L';
