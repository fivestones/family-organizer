-- Time off that repeats (docs/chore-walkthroughs/large-families/implementation-plan.md, "7. Repeating time off").
--
-- first_day to return_day are the days off, and with repeat_weeks they come round again every so many weeks. Someone who
-- only visits is away for the whole of each cycle but for days_here, which are days of the first one.

ALTER TABLE time_off
    ADD COLUMN repeat_weeks   smallint CHECK (repeat_weeks BETWEEN 1 AND 4),
    ADD COLUMN days_here      date[] NOT NULL DEFAULT '{}',
    -- No day after it is off. One that repeats and has none goes on.
    ADD COLUMN last_day       date,
    -- They leave and come back in the afternoon, so a morning chore goes by the day before.
    ADD COLUMN from_afternoon boolean NOT NULL DEFAULT false;
