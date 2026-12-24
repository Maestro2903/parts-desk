-- One row for each problem, from when it starts until it is over.
CREATE TABLE alerts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind text NOT NULL,
    title text NOT NULL,
    detail text NOT NULL,
    link text NOT NULL,
    mark bigint NOT NULL DEFAULT 0,  -- grows when the same problem happens again
    started_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz,
    pushed_at timestamptz,
    pushed_mark bigint
);
CREATE UNIQUE INDEX alerts_open ON alerts (kind) WHERE ended_at IS NULL;
CREATE TABLE shop_settings (name text PRIMARY KEY, value text NOT NULL);
