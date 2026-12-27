-- An event can keep to the last day of a Nepali month, however many days that has: 2084-03-last for Asar. One on the
-- 32nd is otherwise on the 1st of the next month, in a month with 31.
ALTER TABLE calendar_items DROP CONSTRAINT calendar_items_nepali_start_check;
ALTER TABLE calendar_items
    ADD CONSTRAINT calendar_items_nepali_start_check CHECK (nepali_start ~ '^2[0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[0-2]|last)$');
