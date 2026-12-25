-- What was answered to each request to move money. A device that never hears the answer asks again under the same id,
-- and is told what it would have been told, with nothing done twice. Kept as long as the record of uploads. Only the
-- server reads it, so it is not published to devices.

CREATE TABLE finance_requests (
    request_id  uuid PRIMARY KEY,
    asked_by    uuid NOT NULL REFERENCES family_members (id) ON DELETE CASCADE,
    -- A hash of what was asked, so that an id used again for something else is not taken for a repeat.
    fingerprint text NOT NULL,
    result      jsonb,
    received_at timestamptz NOT NULL
);

CREATE INDEX finance_requests_received ON finance_requests (received_at);
