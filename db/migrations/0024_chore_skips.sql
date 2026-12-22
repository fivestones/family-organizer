-- "Not today" (docs/chore-walkthroughs/large-families/implementation-plan.md, "8. Not today").
--
-- A chore that is off for a day, for everyone on it: nobody has it to do, and nobody is charged for it. There is one for a
-- chore and a day, so two devices that skip the same one make one skip. It is kept apart from `chores.exdates`, which
-- pauses write and take back, because on a rotation the turn of whoever is skipped waits for them.

CREATE TABLE chore_skips (
    chore_id   uuid NOT NULL REFERENCES chores (id) ON DELETE CASCADE,
    day        date NOT NULL,
    reason     text,
    -- The family's day it was entered on. A turn that waits goes to the first one after both days, so that no turn
    -- already past changes hands.
    entered_on date NOT NULL,
    skipped_by uuid REFERENCES family_members (id) ON DELETE SET NULL,
    skipped_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (chore_id, day)
);

ALTER PUBLICATION powersync ADD TABLE chore_skips;
