-- How many times running someone's PIN has been tried, and until when no more will be looked at (lib/pin-tries.ts).
-- One row for a person, whichever device asks. Only the server reads it, so it is not published to devices.

CREATE TABLE pin_tries (
    family_member_id uuid PRIMARY KEY REFERENCES family_members (id) ON DELETE CASCADE,
    count            integer NOT NULL CHECK (count >= 0),
    last_try_at      timestamptz NOT NULL,
    blocked_until    timestamptz
);
