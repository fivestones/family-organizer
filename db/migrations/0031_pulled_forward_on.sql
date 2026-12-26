-- The day a series' sitting was brought forward to. The count alone never went back, so the day after a sitting was
-- pulled forward and done, the next one was passed over. It now counts on this day and no other: with none, for nothing.
ALTER TABLE task_series
    ADD COLUMN pulled_forward_on date;
