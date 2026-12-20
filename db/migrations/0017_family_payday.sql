-- The family's payday, and each member's allowance terms (docs/chore-walkthroughs/implementation-plan.md, "4. Family
-- payday and fixed rewards").
--
-- Both are kept as every version they have had, each saying from which day it applies, because a change can be made
-- for days already paid: a base set up a week late puts that week right with a correction, and a new payday leaves
-- the periods settled under the old one as they were. For any day, the highest version whose first day has come is
-- the one that applies. Devices read both; the finance route writes them, each change in one transaction with the
-- member changes it brings.

CREATE TABLE allowance_paydays (
    id                uuid PRIMARY KEY,
    version           integer NOT NULL UNIQUE CHECK (version >= 1),
    -- The first day of work it covers.
    effective_from    date NOT NULL,
    -- When each period ends and the next begins, counted from start_date: the first day of a cycle.
    rrule             text NOT NULL,
    start_date        date NOT NULL,
    -- How many days after a period's last day it can be paid.
    payout_delay_days integer NOT NULL CHECK (payout_delay_days >= 0),
    created_by        uuid REFERENCES family_members (id) ON DELETE SET NULL,
    created_at        timestamptz NOT NULL,
    -- The request that wrote it, so that a request sent again is answered without changing anything twice.
    request_id        uuid NOT NULL UNIQUE
);

CREATE TABLE allowance_terms (
    id                uuid PRIMARY KEY,
    family_member_id  uuid NOT NULL REFERENCES family_members (id) ON DELETE CASCADE,
    version           integer NOT NULL CHECK (version >= 1),
    effective_from    date NOT NULL,
    -- A base allowance for each full period, in a unit. Neither, for a child paid only the fixed rewards they win.
    amount            double precision CHECK (amount > 0),
    unit              text,
    -- The member's own schedule. None: the family payday.
    rrule             text,
    start_date        date,
    payout_delay_days integer CHECK (payout_delay_days >= 0),
    created_by        uuid REFERENCES family_members (id) ON DELETE SET NULL,
    created_at        timestamptz NOT NULL,
    request_id        uuid NOT NULL,
    UNIQUE (family_member_id, version),
    CHECK ((amount IS NULL) = (unit IS NULL)),
    CHECK ((rrule IS NULL) = (start_date IS NULL) AND (rrule IS NULL) = (payout_delay_days IS NULL))
);

CREATE INDEX allowance_terms_request ON allowance_terms (request_id);

-- Each member's allowance as it was set up becomes the first version of their terms, from the day it started. A
-- schedule without a start, or an amount without a unit, never made a period, and is left behind.
INSERT INTO allowance_terms (id, family_member_id, version, effective_from, amount, unit, rrule, start_date, payout_delay_days, created_by, created_at, request_id)
SELECT gen_random_uuid(), id, 1, COALESCE(allowance_start_date, DATE '2000-01-01'),
       CASE WHEN has_base THEN allowance_amount END,
       CASE WHEN has_base THEN upper(btrim(allowance_currency)) END,
       CASE WHEN has_schedule THEN btrim(allowance_rrule) END,
       CASE WHEN has_schedule THEN allowance_start_date END,
       CASE WHEN has_schedule THEN allowance_payout_delay_days END,
       NULL, now(), gen_random_uuid()
FROM (
    SELECT *,
           allowance_amount > 0 AND btrim(COALESCE(allowance_currency, '')) <> '' AS has_base,
           btrim(COALESCE(allowance_rrule, '')) <> '' AND allowance_start_date IS NOT NULL AS has_schedule
    FROM family_members
) AS member
WHERE has_base OR has_schedule;

ALTER TABLE family_members
    DROP COLUMN allowance_amount,
    DROP COLUMN allowance_currency,
    DROP COLUMN allowance_rrule,
    DROP COLUMN allowance_start_date,
    DROP COLUMN allowance_payout_delay_days,
    DROP COLUMN allowance_config;

-- A child paid only fixed rewards has no unit of their own.
ALTER TABLE allowance_settlements ALTER COLUMN unit DROP NOT NULL;
-- The terms a settlement was worked out with, so that a later version for its days shows as a change; and how much
-- of a whole cycle its period was, less than 1 where a schedule changed part way through one.
ALTER TABLE allowance_settlements
    ADD COLUMN terms_id uuid REFERENCES allowance_terms (id) ON DELETE SET NULL,
    ADD COLUMN cycle_fraction double precision CHECK (cycle_fraction > 0 AND cycle_fraction <= 1);

-- A period settled before now was worked out from the allowance that became the member's first terms, and was a whole
-- cycle of their schedule.
UPDATE allowance_settlements AS settlement
SET terms_id = terms.id, cycle_fraction = 1
FROM allowance_terms AS terms
WHERE terms.family_member_id = settlement.family_member_id AND terms.version = 1 AND settlement.outcome <> 'legacy';

ALTER PUBLICATION powersync ADD TABLE allowance_paydays, allowance_terms;
