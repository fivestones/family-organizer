-- The app runs on this database and PowerSync, and nothing else. While it was being moved here from InstantDB, the
-- installation told each device which of the two to use, and each device said which it was on.
ALTER TABLE installation DROP COLUMN backend;
ALTER TABLE devices DROP COLUMN backend;
