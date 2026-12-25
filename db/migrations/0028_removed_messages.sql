-- A removed message is gone from everywhere it was shown. Its files' rows went on being sent to everyone in the
-- thread, and a thread went on showing the words of a message removed or reworded since. The message routes now see
-- to both as a message is changed (lib/server/messaging.ts); this puts right what was left before they did.

DELETE FROM message_attachments AS file
USING messages AS message
WHERE message.id = file.message_id AND message.deleted_at IS NOT NULL;

WITH newest AS (
    SELECT DISTINCT ON (thread_id) thread_id, deleted_at IS NOT NULL OR edited_at IS NOT NULL AS changed
    FROM messages
    ORDER BY thread_id, created_at DESC, id DESC
),
standing AS (
    SELECT DISTINCT ON (thread_id) id, thread_id, author_id, created_at, trim(regexp_replace(body, '\s+', ' ', 'g')) AS said
    FROM messages
    WHERE deleted_at IS NULL
    ORDER BY thread_id, created_at DESC, id DESC
),
shown AS (
    SELECT standing.*, count(file.id) AS files, min(file.name) AS file_name
    FROM standing LEFT JOIN message_attachments AS file ON file.message_id = standing.id
    GROUP BY standing.id, standing.thread_id, standing.author_id, standing.created_at, standing.said
)
UPDATE message_threads AS thread
SET latest_message_at        = shown.created_at,
    latest_message_author_id = shown.author_id,
    latest_message_preview   = CASE
        WHEN shown.id IS NULL THEN NULL
        WHEN shown.said <> '' THEN left(shown.said, 160)
        WHEN shown.files = 1 THEN 'Attachment: ' || shown.file_name
        WHEN shown.files > 1 THEN shown.files || ' attachments'
        ELSE 'New message'
    END
FROM newest LEFT JOIN shown ON shown.thread_id = newest.thread_id
WHERE newest.thread_id = thread.id AND newest.changed;
