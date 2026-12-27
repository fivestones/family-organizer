-- A withdrawal that someone who is not a parent made from their own money, and what a parent said to it. The money comes
-- from a parent, so one has to agree. It is out of the envelope from the moment it is asked for, and so cannot be spent
-- twice. If a parent declines, or whoever asked takes it back, a ledger row of its own puts it back.
CREATE TABLE withdrawal_approvals (
    -- The withdrawal's own ledger row.
    id                      uuid PRIMARY KEY REFERENCES allowance_transactions (id) ON DELETE CASCADE,
    -- Empty while it waits.
    outcome                 text CHECK (outcome IN ('agreed', 'declined', 'canceled')),
    decided_by              uuid REFERENCES family_members (id) ON DELETE SET NULL,
    decided_at              timestamptz,
    -- Why it was declined, if the parent said.
    note                    text,
    -- The ledger row that put the money back.
    returned_transaction_id uuid REFERENCES allowance_transactions (id) ON DELETE RESTRICT,
    CHECK ((outcome IS NULL) = (decided_at IS NULL)),
    CHECK (COALESCE(outcome IN ('declined', 'canceled'), false) = (returned_transaction_id IS NOT NULL))
);

ALTER PUBLICATION powersync ADD TABLE withdrawal_approvals;
