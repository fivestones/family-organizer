-- An event can keep to a weekday of a Nepali month: 2083-10-sat-1 for the first Saturday of Magh, and 2083-10-sat-last for
-- its last.
ALTER TABLE calendar_items DROP CONSTRAINT calendar_items_nepali_start_check;
ALTER TABLE calendar_items
    ADD CONSTRAINT calendar_items_nepali_start_check CHECK (nepali_start ~ '^2[0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[0-2]|last|(sun|mon|tue|wed|thu|fri|sat)-([1-4]|last))$');
