-- Balances at the precision their unit is counted to (docs/chore-walkthroughs/large-families/implementation-plan.md,
-- section 1). Deposits, withdrawals and transfers added amounts as doubles and kept the tail, so $13.63 was stored as
-- 13.629999999999999 and could not be taken out whole. The server now rounds every balance it writes. This puts right
-- the rows written before it did, and says in the database's own log what it changed.
--
-- The precision is the server's: a unit's own setting, or two places for money and none for a count of something, or a
-- currency's usual where the family has not defined it. A row that would move by more than half a cent holds something
-- this rule does not understand, such as halves of a unit counted in wholes. It is left alone, and logged.
DO $$
DECLARE
    held record;
    rounded double precision;
BEGIN
    FOR held IN
        SELECT b.envelope_id, b.currency, b.amount,
               coalesce(
                   u.decimal_places,
                   CASE WHEN u.is_monetary THEN 2 WHEN u.is_monetary = false THEN 0 END,
                   CASE
                       WHEN upper(trim(b.currency)) IN ('BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF') THEN 0
                       WHEN upper(trim(b.currency)) IN ('BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND') THEN 3
                       ELSE 2
                   END
               ) AS places
        FROM envelope_balances b
        LEFT JOIN unit_definitions u ON upper(trim(u.code)) = upper(trim(b.currency))
    LOOP
        rounded := round(held.amount::numeric, held.places)::double precision;
        CONTINUE WHEN rounded = held.amount;
        IF abs(rounded - held.amount) > 0.0050001 THEN
            RAISE LOG 'envelope_balances: left % % in envelope % as it is, finer than % decimal places', held.amount, held.currency, held.envelope_id, held.places;
        ELSIF rounded = 0 THEN
            DELETE FROM envelope_balances WHERE envelope_id = held.envelope_id AND currency = held.currency;
            RAISE LOG 'envelope_balances: removed % % from envelope %, which is none', held.amount, held.currency, held.envelope_id;
        ELSE
            UPDATE envelope_balances SET amount = rounded WHERE envelope_id = held.envelope_id AND currency = held.currency;
            RAISE LOG 'envelope_balances: rounded % % in envelope % to %', held.amount, held.currency, held.envelope_id, rounded;
        END IF;
    END LOOP;
END
$$;
