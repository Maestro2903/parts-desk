-- Orders staff take on the phone or at the counter. Nothing is ever sent to these customers.
ALTER TABLE customers DROP CONSTRAINT customers_channel_check,
    ADD CONSTRAINT customers_channel_check CHECK (channel IN ('web', 'whatsapp', 'shop')),
    -- Only staff see this.
    ADD COLUMN note text NOT NULL DEFAULT '';
ALTER TABLE messages DROP CONSTRAINT messages_channel_check,
    ADD CONSTRAINT messages_channel_check CHECK (channel IN ('web', 'whatsapp', 'shop'));
