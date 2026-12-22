-- What a period's base allowance was made of (docs/chore-walkthroughs/large-families/implementation-plan.md, "2. Pay
-- changes partway through a period").
--
-- A base that changes partway through a period is shared out by days, so one set of terms no longer says what a
-- settlement was worked out with, and a change of currency gives a base in two. A settlement now records each run of
-- days under one version of the member's terms: which version, its first and last day, what it gave for a whole cycle,
-- in what unit, and how much of a cycle those days were. The base follows from the parts, so its amount goes too.

ALTER TABLE allowance_settlements ADD COLUMN base_parts jsonb CHECK (jsonb_typeof(base_parts) = 'array');

-- Every settlement so far was worked out with one set of terms, those of its period's last day, over all of its days,
-- and stays as it was. Its rate is that of its terms where that comes to the base it recorded, and otherwise the one
-- that does: a settlement can be older than the first terms on record.
UPDATE allowance_settlements AS settlement
SET base_parts = jsonb_build_array(jsonb_build_object(
        'termsId', settlement.terms_id,
        'firstDay', settlement.period_start,
        'lastDay', settlement.period_end,
        'amount', known.rate,
        'unit', CASE WHEN known.rate IS NOT NULL THEN upper(btrim(settlement.unit)) END,
        'fraction', known.fraction
    ))
FROM (
    SELECT row.id,
           COALESCE(row.cycle_fraction, 1) AS fraction,
           CASE
               WHEN row.unit IS NULL OR COALESCE(row.allowance_amount, 0) <= 0 THEN NULL
               WHEN abs(terms.amount * COALESCE(row.cycle_fraction, 1) - row.allowance_amount) <= 0.0051 THEN terms.amount
               ELSE row.allowance_amount / COALESCE(row.cycle_fraction, 1)
           END AS rate
    FROM allowance_settlements AS row
    LEFT JOIN allowance_terms AS terms ON terms.id = row.terms_id
) AS known
WHERE known.id = settlement.id AND settlement.outcome <> 'legacy';

ALTER TABLE allowance_settlements
    DROP COLUMN terms_id,
    DROP COLUMN cycle_fraction,
    DROP COLUMN allowance_amount;

-- The rule that a settlement records what it was worked out from named the base's amount, and went with it.
ALTER TABLE allowance_settlements ADD CONSTRAINT allowance_settlements_inputs
    CHECK (outcome = 'legacy' OR (base_parts IS NOT NULL AND total_weight IS NOT NULL AND completed_weight IS NOT NULL AND entitlement IS NOT NULL));
