-- WhatsApp customers are known by their number. Web customers can leave one.
ALTER TABLE customers ADD COLUMN phone text;
-- Set when a person wrote the message, not the agent.
ALTER TABLE messages ADD COLUMN staff_id uuid REFERENCES staff;
-- The customer has answered a person, and nobody has opened the order since.
ALTER TABLE orders ADD COLUMN reply_waiting boolean NOT NULL DEFAULT false;
CREATE INDEX messages_order ON messages (order_id, seq) WHERE order_id IS NOT NULL;
CREATE INDEX orders_replied ON orders (id) WHERE reply_waiting;
