-- Nepali (Bikram Samvat) dates that stay right.
--
-- How long the months of a year are is settled by Nepal's calendar committee shortly before it begins. Until then any
-- table is a guess, and the one the app comes with is out by a day in some months. The server reads the calendars that
-- are published, and what it reads is kept here, in place of the app's own table for that year.

CREATE TABLE nepali_years (
    year          integer PRIMARY KEY CHECK (year BETWEEN 2000 AND 2200),
    -- From Baisakh to Chait.
    month_lengths integer[] NOT NULL CHECK (cardinality(month_lengths) = 12 AND 29 <= ALL (month_lengths) AND 32 >= ALL (month_lengths)),
    -- When published calendars were last found to agree on it.
    read_at       timestamptz NOT NULL DEFAULT now()
);

-- The Nepali date an event keeps to, as 2084-03-01 for Asar 1. Its other dates are then worked out from this one, and
-- move when the calendar is corrected. Empty for an event that keeps to its Gregorian date.
ALTER TABLE calendar_items ADD COLUMN nepali_start text CHECK (nepali_start ~ '^2[0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[0-2])$');

-- One for each time dates were corrected. Every parent is shown it until one of them says it has been seen.
CREATE TABLE nepali_corrections (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    found_at     timestamptz NOT NULL DEFAULT now(),
    -- The months that changed, and what it did to the events on the calendar.
    changes      jsonb NOT NULL,
    confirmed_by uuid REFERENCES family_members (id) ON DELETE SET NULL,
    confirmed_at timestamptz
);

ALTER PUBLICATION powersync ADD TABLE nepali_years, nepali_corrections;
