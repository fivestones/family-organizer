-- Edits from a date (docs/chore-walkthroughs/large-families/implementation-plan.md, "5. Edits from a date").
--
-- A chore held one version of itself, so changing who does it, how often, or what it is worth changed every day it had
-- ever been due, and the pay for them. A chore now keeps only what is true of all its days. What can change from one
-- day on is a row here for each day something did.
--
-- A row holds only what changed on its day. A column left empty is as it was the day before, so a change made from
-- March 1 also holds after one already made from April 1, unless that one changed the same thing. It also lets two
-- devices change the same chore from the same day: each sends the columns it changed, and both changes stand.

CREATE TABLE chore_versions (
    chore_id       uuid NOT NULL REFERENCES chores (id) ON DELETE CASCADE,
    -- The first day it holds. A chore's first version also holds for any day before.
    effective_from date NOT NULL,

    -- When it recurs: from a day, by an RFC 5545 rule. No rule means once, on start_date. The two change together.
    start_date date,
    rrule      text,
    -- It has stopped: no day is due until a later version says otherwise.
    is_ended   boolean,

    -- Who it is for, in the order of its rotation. One value, and not a row for each person, because it is one choice:
    -- of two parents' lists the later must win whole.
    assignee_ids  uuid[],
    rotation_type text CHECK (rotation_type IN ('none', 'daily', 'weekly', 'monthly')),
    -- Whose turn is first from this day, worked out when the change is saved. The rotation is counted from here.
    starts_with   uuid REFERENCES family_members (id) ON DELETE SET NULL,

    is_joint        boolean,
    is_up_for_grabs boolean,

    -- What it is worth. The type says which of the columns after it apply, and the four change together.
    reward_type     text CHECK (reward_type IN ('fixed', 'weight')),
    weight          double precision,
    reward_amount   double precision,
    reward_currency text,

    changed_by uuid REFERENCES family_members (id) ON DELETE SET NULL,
    changed_at timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (chore_id, effective_from),
    CHECK (rrule IS NULL OR start_date IS NOT NULL),
    CHECK (reward_type IS NOT NULL OR (weight IS NULL AND reward_amount IS NULL AND reward_currency IS NULL))
);

-- A list of people is not a foreign key, so these keep it to the family. Someone who has left is dropped from what a
-- device sends, and from every chore when they go.
CREATE FUNCTION chore_versions_known_assignees() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.assignee_ids IS NOT NULL THEN
        NEW.assignee_ids := ARRAY(
            SELECT person.id FROM unnest(NEW.assignee_ids) WITH ORDINALITY AS person (id, place)
            WHERE EXISTS (SELECT 1 FROM family_members WHERE family_members.id = person.id)
            ORDER BY person.place
        );
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER chore_versions_known_assignees
    BEFORE INSERT OR UPDATE OF assignee_ids ON chore_versions
    FOR EACH ROW EXECUTE FUNCTION chore_versions_known_assignees();

CREATE FUNCTION family_members_leave_chores() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE chore_versions SET assignee_ids = array_remove(assignee_ids, OLD.id) WHERE OLD.id = ANY (assignee_ids);
    RETURN OLD;
END;
$$;

CREATE TRIGGER family_members_leave_chores
    AFTER DELETE ON family_members
    FOR EACH ROW EXECUTE FUNCTION family_members_leave_chores();

-- Every chore as it stands becomes its first version. A pause with no end, and an end, had cut the rule short on the
-- day before and kept how it used to finish; that is put back, because the pause or the end now says so itself.
INSERT INTO chore_versions (
    chore_id, effective_from, start_date, rrule, is_ended, assignee_ids, rotation_type, is_joint, is_up_for_grabs,
    reward_type, weight, reward_amount, reward_currency, changed_at
)
SELECT
    chores.id, chores.start_date, chores.start_date, whole.rrule,
    cut.ended AND cut.first_day <= chores.start_date,
    ARRAY(SELECT family_member_id FROM chore_assignees WHERE chore_id = chores.id ORDER BY position, family_member_id),
    chores.rotation_type, chores.is_joint, chores.is_up_for_grabs,
    COALESCE(chores.reward_type, 'weight'), chores.weight, chores.reward_amount, chores.reward_currency, chores.created_at
FROM chores
CROSS JOIN LATERAL (
    SELECT
        COALESCE(chores.pause_state ->> 'mode' = 'open-ended', false) AS cut_short,
        COALESCE(chores.pause_state ->> 'intent' = 'ended', false) AS ended,
        (chores.pause_state ->> 'pauseStartDate')::date AS first_day,
        chores.pause_state -> 'originalEndCondition' AS finish
) AS cut
CROSS JOIN LATERAL (
    SELECT CASE
        WHEN chores.rrule IS NULL OR NOT cut.cut_short THEN chores.rrule
        ELSE regexp_replace(regexp_replace(chores.rrule, ';?(UNTIL|COUNT)=[^;]*', '', 'gi'), '(^|:);', '\1')
            || CASE cut.finish ->> 'type'
                WHEN 'until' THEN ';UNTIL=' || (cut.finish ->> 'value')
                WHEN 'count' THEN ';COUNT=' || (cut.finish ->> 'count')
                ELSE ''
            END
    END AS rrule
) AS whole;

INSERT INTO chore_versions (chore_id, effective_from, is_ended, changed_at)
SELECT id, (pause_state ->> 'pauseStartDate')::date, true, COALESCE((pause_state ->> 'createdAt')::timestamptz, created_at)
FROM chores
WHERE pause_state ->> 'intent' = 'ended' AND (pause_state ->> 'pauseStartDate')::date > start_date;

UPDATE chores SET pause_state = CASE WHEN pause_state ->> 'intent' = 'ended' THEN NULL ELSE pause_state - 'intent' END
WHERE pause_state IS NOT NULL;

DROP TABLE chore_assignees;
ALTER TABLE chores
    DROP COLUMN start_date,
    DROP COLUMN rrule,
    DROP COLUMN rotation_type,
    DROP COLUMN is_joint,
    DROP COLUMN is_up_for_grabs,
    DROP COLUMN weight,
    DROP COLUMN reward_type,
    DROP COLUMN reward_amount,
    DROP COLUMN reward_currency;

ALTER PUBLICATION powersync ADD TABLE chore_versions;

-- A paid period is now worked out again in full from each job as it was on each day, so it no longer needs the one
-- difference that time off made. It records what each job put into the total instead, which says which job has changed
-- since, and keeps a job's part when the job is deleted. Settlements made before this have none, and are compared by
-- their total alone.
ALTER TABLE allowance_settlements DROP COLUMN time_off_weight;
ALTER TABLE allowance_settlements ADD COLUMN assigned_weights jsonb CHECK (jsonb_typeof(assigned_weights) = 'object');
