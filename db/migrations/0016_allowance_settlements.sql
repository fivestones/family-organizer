-- What each paid or skipped allowance period covered (docs/chore-walkthroughs/implementation-plan.md, "3. Settlement
-- and corrections").
--
-- A device reads all of it and writes none of it. A settlement is written by the finance route, in the transaction
-- that writes its ledger rows and balances, and never changed. Work marked, unmarked or claimed after a period was
-- settled is compared against what the settlement recorded, and a correction is a further settlement of the same
-- period: the next revision, with what it paid on top.

CREATE TABLE allowance_settlements (
    id                   uuid PRIMARY KEY,
    family_member_id     uuid NOT NULL REFERENCES family_members (id) ON DELETE CASCADE,
    period_start         date NOT NULL,
    period_end           date NOT NULL CHECK (period_end >= period_start),
    -- 0 for the period's first settlement, then one more for each correction.
    revision             integer NOT NULL CHECK (revision >= 0),
    -- `legacy` stands for a period settled before settlements were kept: its ledger rows are known, its inputs are
    -- not. It is only ever written as revision 0, together with the correction that reviewed it.
    outcome              text NOT NULL CHECK (outcome IN ('paid', 'skipped', 'legacy')),
    -- The member's allowance unit when it was settled.
    unit                 text NOT NULL,
    -- What it was worked out from. Empty for `legacy`.
    allowance_amount     double precision,
    allowance_rrule      text,
    allowance_start_date date,
    payout_delay_days    integer,
    total_weight         double precision,
    completed_weight     double precision,
    -- What the period was owed in full, by unit, as this revision worked it out: the chore share rounded once at
    -- the unit's precision, and the fixed rewards. Empty for `legacy`.
    entitlement          jsonb,
    -- What this revision moved, by unit. A correction's is the difference; a negative amount was taken back.
    paid                 jsonb NOT NULL,
    -- A parent paid something other than what the server worked out.
    edited               boolean NOT NULL DEFAULT false,
    created_by           uuid REFERENCES family_members (id) ON DELETE SET NULL,
    created_at           timestamptz NOT NULL,
    -- The request that wrote it, so that a request sent again is answered without paying twice.
    request_id           uuid NOT NULL,
    UNIQUE (family_member_id, period_start, revision),
    CHECK (outcome = 'legacy' OR (allowance_amount IS NOT NULL AND total_weight IS NOT NULL AND completed_weight IS NOT NULL AND entitlement IS NOT NULL))
);

CREATE INDEX allowance_settlements_request ON allowance_settlements (request_id);

-- The completions a settlement counted, each as it stood then. A correction records its own full set.
CREATE TABLE allowance_settlement_items (
    settlement_id uuid NOT NULL REFERENCES allowance_settlements (id) ON DELETE CASCADE,
    -- Not a reference: a completion can go with its chore, and what was paid for it stays on record.
    completion_id uuid NOT NULL,
    chore_id      uuid NOT NULL,
    date_due      date NOT NULL,
    -- Counted when it was settled: done, and for a chore up for grabs, the claim that won.
    done          boolean NOT NULL,
    -- Its chore's weight then, and the fixed reward its chore offered then.
    weight        double precision NOT NULL,
    reward_amount double precision,
    reward_unit   text,
    -- The settlement paid that reward. Not when someone else was paid it first, or a deposit already had.
    reward_paid   boolean NOT NULL DEFAULT false,
    PRIMARY KEY (settlement_id, completion_id),
    CHECK ((reward_amount IS NULL) = (reward_unit IS NULL)),
    CHECK (NOT reward_paid OR (done AND reward_amount IS NOT NULL))
);

CREATE INDEX allowance_settlement_items_completion ON allowance_settlement_items (completion_id);

-- Who each fixed reward went to: one person for one chore on one day, however the claims on it change. A reward
-- is paid with a settlement, or by a deposit a parent says already paid it. Paying it to someone else takes a
-- correction that gives it back first.
CREATE TABLE allowance_reward_payments (
    chore_id         uuid NOT NULL,
    date_due         date NOT NULL,
    family_member_id uuid NOT NULL REFERENCES family_members (id) ON DELETE CASCADE,
    completion_id    uuid NOT NULL,
    amount           double precision NOT NULL,
    unit             text NOT NULL,
    settlement_id    uuid REFERENCES allowance_settlements (id) ON DELETE CASCADE,
    transaction_id   uuid REFERENCES allowance_transactions (id) ON DELETE RESTRICT,
    created_by       uuid REFERENCES family_members (id) ON DELETE SET NULL,
    created_at       timestamptz NOT NULL,
    PRIMARY KEY (chore_id, date_due),
    CHECK ((settlement_id IS NULL) <> (transaction_id IS NULL))
);

CREATE INDEX allowance_reward_payments_member ON allowance_reward_payments (family_member_id);

ALTER PUBLICATION powersync ADD TABLE allowance_settlements, allowance_settlement_items, allowance_reward_payments;
