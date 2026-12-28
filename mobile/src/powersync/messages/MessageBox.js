import React, { useLayoutEffect, useMemo, useState } from 'react';
import {
  aboutDraft,
  answerWith,
  EMPTY_DRAFT,
  keptDraft,
  peopleIn,
  pointDraft,
  pointerAt,
  pointerForNext,
  seenTogether,
  useDiscussed,
  useMessage,
  useThings,
  writeIn,
} from '../../lib/data';
import { useDraft } from '../drafts';
import { ThingPicker } from '../things/ThingPicker';
import { Composer } from './Composer';

const BLANK = { message: EMPTY_DRAFT };
const isBlank = ({ message }) => keptDraft(message) === null;

/**
 * Where a message in a conversation is written. It works out what the message will be about until its writer says
 * otherwise. `shown` is what the conversation shows, with what is on its way, and `answering` has the `message` someone
 * chose to answer: a new object each time, so that the same one can be answered again.
 */
export function MessageBox({ thread, shown, people, isParent, frozen, now, answering, editing, onStopEditing, onSaveEdit, onOpenThing, onSend, onComposing }) {
  const { me } = people;
  const [held, change, startOver] = useDraft({ kind: 'message', id: thread.id, writerId: me, blank: BLANK, isEmpty: isBlank });
  const draft = held?.message ?? EMPTY_DRAFT;
  const setDraft = (next) => change(({ message }) => ({ message: next(message) }));
  const [isPicking, setPicking] = useState(false);
  const { data: discussed } = useDiscussed(thread.id);
  // The one that was kept with the draft may be further back than what is shown.
  const { data: kept } = useMessage(draft.replyToId ?? null);
  const replyTo = !draft.replyToId ? null : answering?.message.id === draft.replyToId ? answering.message : kept?.id === draft.replyToId ? kept : null;

  // Before anything else can happen, so that what is sent right after Reply is sent as an answer.
  useLayoutEffect(() => {
    if (answering) setDraft((current) => answerWith(current, answering.message.id));
  }, [answering]); // eslint-disable-line react-hooks/exhaustive-deps

  const lastReadAt = thread.membership?.lastReadAt ?? null;
  const next = useMemo(
    () => pointerForNext({ messages: shown, replyTo, ...discussed, me, lastReadAt, seenTogether: seenTogether(me, thread.id), now }),
    [discussed, lastReadAt, me, now, replyTo, shown, thread.id]
  );
  const { pointer, offered } = aboutDraft(draft, next, discussed.lately);
  const thingOf = useThings(pointer ? [pointer] : offered);
  const thing = pointer && thingOf(pointer);

  return (
    <>
      <Composer
        people={people}
        isParent={isParent}
        frozen={frozen}
        text={draft.text}
        isReady={Boolean(held)}
        onText={(text) => setDraft((current) => writeIn(current, text, pointer))}
        pointing={{
          thing,
          offered: pointer ? [] : offered.map(thingOf).filter(({ opens }) => opens),
          onPoint: (about) => setDraft((current) => pointDraft(current, about)),
          onOpen: ({ address, name, within }) => onOpenThing({ address, name, within }),
          onPick: () => setPicking(true),
        }}
        answering={replyTo}
        onStopAnswering={() => setDraft((current) => answerWith(current, null))}
        editing={editing}
        onStopEditing={onStopEditing}
        onSaveEdit={onSaveEdit}
        onSend={({ body, files, importance }) => {
          onSend({ threadId: thread.id, body, files, importance, replyTo, about: thing && pointerAt(thing) });
          startOver();
        }}
        onComposing={onComposing}
      />
      {isPicking ? (
        <ThingPicker title="Something in the app" threadId={thread.id} people={[...peopleIn(thread).filter((id) => id !== me), me]} onPick={(about) => setDraft((current) => pointDraft(current, about))} onClose={() => setPicking(false)} />
      ) : null}
    </>
  );
}
