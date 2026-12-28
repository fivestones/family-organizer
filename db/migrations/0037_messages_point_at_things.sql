-- A conversation is who, and a pointer is what (docs/discuss-anything.md). Any message can say what in the app it is
-- about, so a conversation no longer has to be about one thing, and one that was becomes a group like any other.

ALTER TABLE messages
    -- What it is about, as an address: `task:<id>`, `all:calendar`. It may outlive the thing.
    ADD COLUMN about text,
    -- What that was called when it was said, and what it was in, the nearest first. For once the thing is gone.
    ADD COLUMN about_name text,
    ADD COLUMN about_within text[] NOT NULL DEFAULT '{}',
    ADD CONSTRAINT messages_about CHECK ((about IS NULL) = (about_name IS NULL) AND (about IS NOT NULL OR about_within = '{}'));

-- What was said where a thread was about a page or a series points at it from now on. An id of neither says nothing.
WITH discussed AS (
    SELECT id, CASE
        WHEN linked_domain = 'tasks' AND linked_entity_id = 'tasks-board' THEN 'all:tasks'
        WHEN linked_domain = 'chores' AND linked_entity_id = 'chores-board' THEN 'all:chores'
        WHEN linked_domain = 'calendar' AND linked_entity_id = 'calendar-board' THEN 'all:calendar'
        WHEN linked_domain = 'finance' AND linked_entity_id = 'finance-board' THEN 'all:money'
        WHEN linked_domain = 'tasks' AND linked_entity_id ~* '^task-series:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            THEN 'series:' || lower(substr(linked_entity_id, 13))
    END AS about, title
    FROM message_threads WHERE thread_type = 'linked'
), named AS (
    SELECT discussed.id, discussed.about, CASE discussed.about
        WHEN 'all:tasks' THEN 'All task series'
        WHEN 'all:chores' THEN 'All chores'
        WHEN 'all:calendar' THEN 'The calendar'
        WHEN 'all:money' THEN 'All money'
        ELSE coalesce(nullif(btrim(series.name), ''), nullif(btrim(discussed.title), ''), 'Untitled series')
    END AS name
    FROM discussed LEFT JOIN task_series AS series ON discussed.about = 'series:' || series.id::text
    WHERE discussed.about IS NOT NULL
)
UPDATE messages SET about = named.about, about_name = left(named.name, 200), about_within = CASE WHEN named.about LIKE 'series:%' THEN ARRAY['all:tasks'] ELSE '{}' END
FROM named WHERE messages.thread_id = named.id AND NOT messages.is_system AND messages.deleted_at IS NULL;

UPDATE message_threads SET thread_type = 'group', thread_key = 'group:' || id::text WHERE thread_type = 'linked';

ALTER TABLE message_threads
    DROP COLUMN linked_domain,
    DROP COLUMN linked_entity_id,
    DROP CONSTRAINT message_threads_thread_type_check,
    ADD CONSTRAINT message_threads_thread_type_check CHECK (thread_type IN ('family', 'parents_only', 'direct', 'group'));
