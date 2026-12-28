import React, { useMemo, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import {
  EMPTY_DRAFT,
  labeledMessages,
  openThread,
  peopleIn,
  pointerAt,
  talkedWithLately,
  thingRows,
  threadFor,
  threadPeople,
  useMessagesBetween,
  useMessageThreads,
  useThingMessages,
  useThings,
  wallClock,
} from '../../lib/data';
import { useDraft } from '../drafts';
import { attempt } from '../messages/attempt';
import { Bubble } from '../messages/Bubble';
import { Composer } from '../messages/Composer';
import { useLook } from '../messages/look';
import { useSession } from '../session';
import { Faces } from './Faces';

const PAGE = 50;
const WIDEST_BUBBLE = 440;
const NOBODY = new Set();
const nothing = () => undefined;

/** Who the messages from here on are between: "You and Sam". */
function Between({ thread, people }) {
  const { styles } = useLook();
  if (!thread) return null;
  return (
    <View style={styles.divider}>
      <View style={styles.rule} />
      <Text style={styles.underText}>{threadPeople(thread, people.names, people.me)}</Text>
      <View style={styles.rule} />
    </View>
  );
}

/** Messages about nothing that were written between two about this. They open in place. */
function Meanwhile({ threadId, count, after, before, draw }) {
  const { c, styles } = useLook();
  const [isOpen, setOpen] = useState(false);
  const { data } = useMessagesBetween(isOpen ? threadId : '', after, before);
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: isOpen }} hitSlop={6} style={styles.meanwhile} onPress={() => setOpen(!isOpen)}>
        <Text style={[styles.underText, { color: c.blue, fontWeight: '600' }]}>{`${isOpen ? 'Hide ' : ''}${count} message${count === 1 ? '' : 's'} in between`}</Text>
      </Pressable>
      {isOpen ? data.map((message) => draw(message, true, true, null)) : null}
    </View>
  );
}

/**
 * What is said about a thing: its messages, from every conversation this person is in. Each one leads to where it was
 * said. `openPhotos` and `openFile` show what is in them.
 */
export function ThingMessages({ thing, people, outbox, now, width, onShow, onOpenThing, openPhotos, openFile }) {
  const { c, styles } = useLook();
  const { frozen, member } = useSession();
  const isParent = member.role === 'parent';
  const [withInside, setWithInside] = useState(true);
  const [withOverseen, setWithOverseen] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const { data, isLoading } = useThingMessages(thing.address, { withInside, withOverseen: isParent && withOverseen, limit });
  const { data: threads } = useMessageThreads();
  const threadsById = useMemo(() => new Map(threads.map((thread) => [thread.id, thread])), [threads]);
  const said = useMemo(() => [...data.messages, ...outbox.waitingAbout(thing.address, data.messages).map((message) => ({ ...message, between: null }))], [data.messages, outbox, thing.address]);
  const today = wallClock(new Date(now)).day;
  const rows = useMemo(() => thingRows(said, { today }), [said, today]);
  const labeled = useMemo(() => labeledMessages(said), [said]);
  const thingOf = useThings(useMemo(() => said.flatMap(({ about }) => about ?? []), [said]));
  const actions = useMemo(
    () => ({
      reply: nothing,
      openMenu: nothing,
      details: nothing,
      acknowledge: nothing,
      openPhotos,
      openFile,
      show: ({ threadId, id }) => onShow(threadId, id),
      openThing: ({ about }) => about && onOpenThing(about),
      tryAgain: ({ id }) => outbox.tryAgain(id),
      discard: ({ id }) => outbox.discard(id),
    }),
    [onOpenThing, onShow, openFile, openPhotos, outbox]
  );

  const bubble = (message, isFirst, isLast, about) => {
    const thread = threadsById.get(message.threadId);
    return thread ? (
      <Bubble
        key={message.id}
        message={message}
        isFirst={isFirst}
        isLast={isLast}
        thread={thread}
        people={people}
        isGroup
        now={now}
        width={Math.min(WIDEST_BUBBLE, Math.round((width - 60) * 0.84))}
        canWrite={false}
        frozen={frozen}
        about={about}
        isElsewhere
        actions={actions}
      />
    ) : null;
  };
  const option = (name, isOn, set) => (
    <View style={styles.option}>
      <Text style={[styles.said, { fontSize: 15 }]}>{name}</Text>
      <Switch accessibilityLabel={name} value={isOn} onValueChange={set} trackColor={{ true: c.blue }} />
    </View>
  );

  return (
    <View testID="thing-messages" style={{ paddingBottom: 12 }}>
      {data.inside > 0 ? option('Include everything in it', withInside, setWithInside) : null}
      {isParent && data.overseen > 0 ? option('Show conversations I’m not in', withOverseen, setWithOverseen) : null}
      {data.total > data.messages.length ? (
        <Pressable accessibilityRole="button" style={styles.meanwhile} onPress={() => setLimit(limit + PAGE)}>
          <Text style={[styles.underText, { color: c.blue, fontWeight: '600' }]}>Show earlier messages</Text>
        </Pressable>
      ) : null}
      {said.length === 0 && !isLoading ? <Text style={[styles.note, { padding: 24 }]}>Nobody has said anything about this yet.</Text> : null}
      {rows.map((row) => {
        if (row.type === 'day') return <Text key={row.key} accessibilityRole="header" style={styles.day}>{row.name}</Text>;
        if (row.type === 'people') return <Between key={row.key} thread={threadsById.get(row.threadId)} people={people} />;
        if (row.type === 'between') return <Meanwhile key={row.key} threadId={row.threadId} count={row.count} after={row.after} before={row.before} draw={bubble} />;
        if (row.type === 'event') return null;
        const { message } = row;
        // About the thing itself needs no saying here. About something in it does.
        return bubble(message, row.isFirst, row.isLast, message.about && message.about.address !== thing.address && labeled.has(message.id) ? thingOf(message.about) : null);
      })}
    </View>
  );
}

const BLANK = { message: EMPTY_DRAFT };
const isBlank = ({ message }) => !message.text.trim();

/**
 * Where a message about a thing is written, and who it goes to. The faces start as those it was last discussed with. It
 * goes on in the conversation those people have, or starts one.
 */
export function ThingBox({ thing, people, outbox, onSent }) {
  const { me } = people;
  const { frozen, member } = useSession();
  const [draft, change, startOver] = useDraft({ kind: 'message', id: thing.address, writerId: me, blank: BLANK, isEmpty: isBlank });
  const [picked, setPicked] = useState(null);
  const { data: threads } = useMessageThreads();
  const { data } = useThingMessages(thing.address, { withInside: true, withOverseen: false, limit: 1 });
  const last = threads.find(({ id }) => id === data.lastThreadId);
  const lastWith = useMemo(() => (last ? new Set(peopleIn(last).filter((id) => id !== me)) : NOBODY), [last, me]);
  const chosen = picked ?? lastWith;
  const ids = useMemo(() => talkedWithLately(threads, me, people.ids), [me, people.ids, threads]);
  const isMine = last?.membership && last.membership.memberRole !== 'watcher';

  function send({ body, files, importance }) {
    const go = (threadId) => {
      outbox.send({ threadId, body, files, importance, replyTo: null, about: pointerAt(thing) });
      startOver();
      setPicked(chosen);
      onSent();
    };
    const theirs = threadFor(threads, new Set([me, ...chosen]), people.names, isMine ? data.lastThreadId : null);
    if (theirs) return go(theirs.id);
    return attempt('Unable to start the conversation', async () => go(await openThread({ threadType: 'between', participantIds: [...chosen] })));
  }

  return (
    <Composer
      people={people}
      isParent={member.role === 'parent'}
      frozen={frozen}
      text={draft?.message.text ?? ''}
      isReady={Boolean(draft)}
      onText={(text) => change({ message: { text } })}
      to={<Faces ids={ids} chosen={chosen} onChange={setPicked} people={people} />}
      isToSomeone={chosen.size > 0}
      label={`Message about ${thing.name}`}
      onSend={send}
    />
  );
}
