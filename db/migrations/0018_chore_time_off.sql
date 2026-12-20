-- An edit can cover several chores. The return date is the first eligible date.
CREATE TABLE chore_time_off (
    id uuid PRIMARY KEY,
    group_id uuid NOT NULL,
    chore_id uuid NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
    family_member_id uuid NOT NULL REFERENCES family_members(id) ON DELETE CASCADE,
    first_day date NOT NULL,
    return_day date NOT NULL CHECK (return_day > first_day),
    UNIQUE (group_id, chore_id)
);
CREATE INDEX chore_time_off_member ON chore_time_off(family_member_id);
CREATE INDEX chore_time_off_job ON chore_time_off(chore_id);
ALTER PUBLICATION powersync ADD TABLE chore_time_off;

-- Preserve the original denominator when reviewing time off later. Only the difference
-- attributable to availability should change a paid period.
ALTER TABLE allowance_settlements ADD COLUMN time_off_weight double precision NOT NULL DEFAULT 0;
