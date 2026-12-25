-- The household's devices (docs/powersync-migration.md, "The cutover protocol"). Each is let in once with the
-- activation key, and from then on shows a token of its own, so that one can be shut out without the others. A device
-- also reports in: which build it runs, on which backend, who is logged in, and what it has not sent. Only the server
-- reads any of this, so none of it is published to devices.

CREATE TABLE devices (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind             text NOT NULL CHECK (kind IN ('browser', 'phone')),
    -- What a parent named it. Until they do, it goes by what it says of itself.
    name             text CHECK (name = btrim(name) AND name <> ''),
    described_as     text,
    activated_at     timestamptz NOT NULL DEFAULT now(),
    last_seen_at     timestamptz NOT NULL DEFAULT now(),
    -- A removed device is kept, so that it is known for one and turned away whatever else it shows.
    removed_at       timestamptz,
    -- What it said when it last reported in. Nothing until it runs a build that does.
    reported_at      timestamptz,
    client_build     integer,
    backend          text CHECK (backend IN ('instant', 'powersync')),
    -- No reference: while the app is on InstantDB, the family is not in this database.
    family_member_id uuid,
    unsent_count     integer NOT NULL DEFAULT 0 CHECK (unsent_count >= 0),
    oldest_unsent_at timestamptz
);

-- The device holds the token. Only its hash is kept here, so reading this table lets no device in.
CREATE TABLE device_tokens (
    token_hash text PRIMARY KEY,
    device_id  uuid NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    -- A phone's token runs out and is exchanged for another. A browser's lasts as long as its cookie.
    expires_at timestamptz,
    -- The token this one was given in exchange for, which goes when this one is first used.
    replaces   text
);

CREATE INDEX device_tokens_device ON device_tokens (device_id);

ALTER TABLE installation
    -- Until when a device may still come in with what every device used to share: a cookie, or a phone's signed token.
    -- Each is given a token of its own the first time it reports in.
    ADD COLUMN shared_access_until timestamptz NOT NULL DEFAULT now() + interval '90 days',
    -- While writes are frozen, the one person who may write: whoever checks the app before everyone is let back in.
    ADD COLUMN writes_open_for uuid;
