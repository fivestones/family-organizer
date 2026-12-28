-- A message's files, reactions and acknowledgements know which conversation it is in, so the sync service can tell by
-- the conversation whom to send them to. It told by the message, and looks up no more than 1,000 things for one person:
-- anyone whose conversations held about that many messages would have been sent nothing any more, of anything.
--
-- The database fills it in, so nothing that writes them has to, and a message never changes conversations.

CREATE FUNCTION keep_thread_of_message() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    SELECT thread_id INTO NEW.thread_id FROM messages WHERE id = NEW.message_id;
    RETURN NEW;
END;
$$;

ALTER TABLE message_attachments ADD COLUMN thread_id uuid;
ALTER TABLE message_reactions ADD COLUMN thread_id uuid;
ALTER TABLE message_acknowledgements ADD COLUMN thread_id uuid;

CREATE TRIGGER message_attachments_keep_thread BEFORE INSERT OR UPDATE ON message_attachments FOR EACH ROW EXECUTE FUNCTION keep_thread_of_message();
CREATE TRIGGER message_reactions_keep_thread BEFORE INSERT OR UPDATE ON message_reactions FOR EACH ROW EXECUTE FUNCTION keep_thread_of_message();
CREATE TRIGGER message_acknowledgements_keep_thread BEFORE INSERT OR UPDATE ON message_acknowledgements FOR EACH ROW EXECUTE FUNCTION keep_thread_of_message();

-- The ones there are already. The trigger finds each its conversation.
UPDATE message_attachments SET message_id = message_id;
UPDATE message_reactions SET message_id = message_id;
UPDATE message_acknowledgements SET message_id = message_id;
