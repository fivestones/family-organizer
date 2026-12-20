-- The installation is server-only. An empty local roster never authorizes setup.
ALTER TABLE installation
    ADD COLUMN setup_closed_at timestamptz,
    ADD COLUMN setup_code_hash text,
    ADD COLUMN setup_code_expires_at timestamptz,
    ADD CONSTRAINT setup_code_issued_together CHECK ((setup_code_hash IS NULL) = (setup_code_expires_at IS NULL)),
    ADD CONSTRAINT setup_closed_has_no_code CHECK (setup_closed_at IS NULL OR setup_code_hash IS NULL);

-- An existing household, even one that has lost its parents, needs recovery.
UPDATE installation SET setup_closed_at = now()
WHERE EXISTS (SELECT 1 FROM family_members)
   OR EXISTS (SELECT 1 FROM history_events)
   OR EXISTS (SELECT 1 FROM allowance_envelopes)
   OR EXISTS (SELECT 1 FROM chores);

-- Also covers imported households and non-UI inserts. Deleting the last member cannot reopen setup.
CREATE FUNCTION close_first_parent_setup() RETURNS trigger AS $$
BEGIN
    UPDATE installation
       SET setup_closed_at = now(), setup_code_hash = NULL, setup_code_expires_at = NULL
     WHERE setup_closed_at IS NULL;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER close_first_parent_setup
    BEFORE INSERT ON family_members
    FOR EACH ROW EXECUTE FUNCTION close_first_parent_setup();
