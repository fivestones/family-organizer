-- A parent who is fine with a corrected Nepali calendar can leave it to the others to confirm. The notice is then gone for
-- them alone, and stays for the others until one of them confirms.
CREATE TABLE nepali_corrections_left (
    correction_id    uuid NOT NULL REFERENCES nepali_corrections (id) ON DELETE CASCADE,
    family_member_id uuid NOT NULL REFERENCES family_members (id) ON DELETE CASCADE,
    left_at          timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (correction_id, family_member_id)
);

ALTER PUBLICATION powersync ADD TABLE nepali_corrections_left;
