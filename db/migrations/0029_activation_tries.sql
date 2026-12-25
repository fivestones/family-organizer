-- How many times running a wrong activation key has been given, and until when no more will be looked at
-- (lib/server/activation.ts). The key is the household's, so there is one count, in one row. Only the server reads it,
-- so it is not published to devices.

CREATE TABLE activation_tries (
    only_row      boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    count         integer NOT NULL CHECK (count >= 0),
    last_try_at   timestamptz NOT NULL,
    blocked_until timestamptz
);
