-- The parts are packed and the customer has been told to come.
ALTER TABLE orders ADD COLUMN ready_at timestamptz;
