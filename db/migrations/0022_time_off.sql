-- Time off that covers only the days off (docs/chore-walkthroughs/large-families/implementation-plan.md, "6. Time off
-- that covers only the days off").
--
-- A row a chore, holding a person and some dates, moved a rotation on for good and could give a chore to nobody but the
-- others already on it. One time off is now one row, with who covers it, and a row for each chore that is chosen or
-- covered in its own way. Whose turn a day is comes from the rotation as though nobody were away.

CREATE TABLE time_off (
    id               uuid PRIMARY KEY,
    family_member_id uuid NOT NULL REFERENCES family_members (id) ON DELETE CASCADE,
    first_day        date NOT NULL,
    -- The first day they are back.
    return_day       date NOT NULL CHECK (return_day > first_day),
    -- It covers every chore of theirs, those with no row of their own too, and any given to them later.
    every_chore      boolean NOT NULL DEFAULT false,
    -- Who does a chore that has no row, where it is not one that rotates. Nobody means that it is skipped.
    cover_by         uuid REFERENCES family_members (id) ON DELETE SET NULL,
    -- Turns that others in the rotation took are given back, from this day at the earliest. None are when it is empty.
    owes_from        date,
    created_by       uuid REFERENCES family_members (id) ON DELETE SET NULL,
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX time_off_member ON time_off (family_member_id);

CREATE TABLE time_off_jobs (
    time_off_id uuid NOT NULL REFERENCES time_off (id) ON DELETE CASCADE,
    chore_id    uuid NOT NULL REFERENCES chores (id) ON DELETE CASCADE,
    -- The next person in its rotation, one person, or nobody. It goes by the time off itself when this is empty.
    cover       text CHECK (cover IN ('rotation', 'person', 'none')),
    cover_by    uuid REFERENCES family_members (id) ON DELETE SET NULL,
    -- Days that do not follow the cover, by day: whoever had already done it then, or null where the day was over and
    -- nobody had.
    days        jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(days) = 'object'),
    PRIMARY KEY (time_off_id, chore_id),
    CHECK (cover_by IS NULL OR cover IS NOT DISTINCT FROM 'person')
);
CREATE INDEX time_off_jobs_chore ON time_off_jobs (chore_id);

-- The people in `days` are not foreign keys. A day of someone who has left the family is nobody's.
CREATE FUNCTION family_members_leave_time_off() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE time_off_jobs
    SET days = (SELECT jsonb_object_agg(key, CASE WHEN value = to_jsonb(OLD.id::text) THEN 'null'::jsonb ELSE value END) FROM jsonb_each(days))
    WHERE jsonb_path_exists(days, '$.* ? (@ == $person)', jsonb_build_object('person', OLD.id::text));
    RETURN OLD;
END;
$$;

CREATE TRIGGER family_members_leave_time_off
    AFTER DELETE ON family_members
    FOR EACH ROW EXECUTE FUNCTION family_members_leave_time_off();

-- Each group becomes one time off. It is read by the new rule from here on: only its own days move.
INSERT INTO time_off (id, family_member_id, first_day, return_day)
SELECT DISTINCT ON (group_id) group_id, family_member_id, first_day, return_day FROM chore_time_off ORDER BY group_id, id;
INSERT INTO time_off_jobs (time_off_id, chore_id, cover)
SELECT group_id, chore_id, 'rotation' FROM chore_time_off;

DROP TABLE chore_time_off;
ALTER PUBLICATION powersync ADD TABLE time_off, time_off_jobs;
