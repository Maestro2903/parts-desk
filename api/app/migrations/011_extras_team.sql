-- Staff can take something off the parts and add a delivery charge. The total stays worked out here.
ALTER TABLE orders
    ADD COLUMN discount_paise bigint NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
    ADD COLUMN delivery_paise bigint NOT NULL DEFAULT 0 CHECK (delivery_paise >= 0);

-- Each person signs in with their own password. Only a keyed hash of it is kept.
ALTER TABLE staff
    ADD COLUMN password_hash text UNIQUE,
    ADD COLUMN last_seen timestamptz;
UPDATE staff SET role = 'owner' WHERE email = 'demo.staff@example.com';
