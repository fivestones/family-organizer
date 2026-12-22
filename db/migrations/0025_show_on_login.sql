-- Who the login screen and the names for checking off chores show (docs/chore-walkthroughs/large-families/
-- implementation-plan.md, "9. Checking off chores with nobody logged in"). A parent turns it off for someone with no
-- chores and no money, such as a baby.

ALTER TABLE family_members ADD COLUMN show_on_login boolean NOT NULL DEFAULT true;
