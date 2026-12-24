-- Each person has a login ID, their own password and a role. app/team.py says what a role can do.
ALTER TABLE staff DROP CONSTRAINT staff_role_check;
UPDATE staff SET role = 'manager' WHERE role = 'staff';
ALTER TABLE staff
    ALTER COLUMN role SET DEFAULT 'counter',
    ADD CONSTRAINT staff_role_check CHECK (role IN ('owner', 'manager', 'counter', 'stock')),
    ADD COLUMN login text;
UPDATE staff SET login = CASE WHEN role = 'owner' THEN 'owner'
    ELSE coalesce(nullif(trim(BOTH '.' FROM left(regexp_replace(lower(name), '[^a-z0-9]+', '.', 'g'),
                                                 20)), ''), 'staff') || '.' || left(id::text, 4) END;
ALTER TABLE staff ALTER COLUMN login SET NOT NULL, ADD CONSTRAINT staff_login UNIQUE (login);
-- Old passwords were kept another way, so those people need a new one from the owner.
UPDATE staff SET password_hash = NULL;

-- A sign-in. The browser keeps a random key and only its hash is here, so it can be ended.
CREATE TABLE staff_sessions (
    key_hash text PRIMARY KEY,
    staff_id uuid NOT NULL REFERENCES staff ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);
CREATE INDEX staff_sessions_staff ON staff_sessions (staff_id);

-- Parts offered to a customer are kept for them until this time.
ALTER TABLE offers ADD COLUMN held_until timestamptz;
CREATE VIEW part_holds AS
    SELECT o.id AS order_id, (x ->> 'part_id')::uuid AS part_id, sum((x ->> 'qty')::int)::int AS qty
    FROM offers f JOIN orders o ON o.id = f.order_id
    CROSS JOIN LATERAL jsonb_array_elements(f.lines) x
    WHERE o.status = 'awaiting_approval' AND f.status IN ('open', 'accepted')
      AND f.held_until > now()
    GROUP BY 1, 2;
-- What one order may use: the shelf, less what is kept for everyone else.
CREATE FUNCTION free_stock(part uuid, for_order uuid) RETURNS int STABLE LANGUAGE sql AS $$
    SELECT CASE WHEN p.active THEN greatest(0, p.stock_qty - coalesce((
        SELECT sum(h.qty) FROM part_holds h
        WHERE h.part_id = p.id AND h.order_id IS DISTINCT FROM for_order), 0))::int ELSE 0 END
    FROM parts p WHERE p.id = part
$$;
