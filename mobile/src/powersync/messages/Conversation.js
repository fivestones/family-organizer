import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { FadeIn } from 'react-native-reanimated';
import { AttachmentPreviewModal } from '../../components/AttachmentPreviewModal';
import {
  acknowledgeMessage,
  conversationRows,
  editMessage,
  labeledMessages,
  markThreadRead,
  peopleIn,
  pointMessage,
  removeMessage,
  seeTogether,
  threadInWords,
  toggleReaction,
  typingInWords,
  useThings,
  useThreadMessages,
  useThreadPresence,
  wallClock,
  watchThread,
} from '../../lib/data';
import { useNetworkStatus } from '../../providers/NetworkStatusProvider';
import { useKeyboardRoom } from '../keyboard';
import { useSession } from '../session';
import { openThing } from '../things/open';
import { ThingPicker } from '../things/ThingPicker';
import { attempt } from './attempt';
import { Bubble } from './Bubble';
import { putInFront } from './front';
import { useLook } from './look';
import { MessageBox } from './MessageBox';
import { MessageMenu } from './MessageMenu';
import { ThreadFace } from './people';
import { PhotoViewer } from './PhotoViewer';
import { MessageDetails, ThreadActions } from './sheets';
import { ThreadPeople } from './ThreadPeople';

const PAGE = 100;
/** How far back a search in the thread looks. */
const SEARCHED = 1000;
/** How long a message that was gone to stands out. */
const POINTED_OUT_MS = 1500;
/** Scrolled this far from the newest, there is a button to go back to it. */
const AWAY = 400;
const WIDEST_BUBBLE = 440;

/** Three dots where the message being written will be. */
function Typing({ isGroup }) {
  const { styles } = useLook();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.line, { marginTop: 12 }]}>
      {isGroup ? <View style={{ width: 28 }} /> : null}
      <Animated.View entering={FadeIn.duration(150)} style={styles.dots}>
        {[0.45, 0.7, 1].map((opacity) => <View key={opacity} style={[styles.dot, { opacity }]} />)}
      </Animated.View>
    </View>
  );
}

/**
 * One thread, opened at its newest message. `now` is the server's time and `isInFront` whether the page is the one being
 * looked at. `onBack` goes to the list, where there is only room for one of the two, and `onGone` is for a thread that
 * was put away or left. `goal` has a message to show, for whoever came to see it: a new object each time. `back` is where
 * they came from, with its `name` and `onPress`. Mounted afresh for each thread.
 */
export function Conversation({ thread, unread, people, outbox, now, isInFront, width, goal, back, onBack, onGone }) {
  const { c, isDark, styles } = useLook();
  const { frozen, member } = useSession();
  const { isOnline } = useNetworkStatus();
  const keyboard = useKeyboardRoom();
  const { me } = people;
  const isParent = member.role === 'parent';

  const [limit, setLimit] = useState(PAGE);
  // `null` while nobody is searching.
  const [search, setSearch] = useState(null);
  const [answering, setAnswering] = useState(null);
  const [editing, setEditing] = useState(null);
  // The sent message whose thing is being chosen.
  const [pointing, setPointing] = useState(null);
  const [held, setHeld] = useState(null);
  const [detailsOf, setDetailsOf] = useState(null);
  // The sheet that is up: what can be done with the thread, or who is in it.
  const [sheet, setSheet] = useState(null);
  const [photos, setPhotos] = useState(null);
  const [openedFile, setOpenedFile] = useState(null);
  const [goingTo, setGoingTo] = useState(null);
  const [pointedOut, setPointedOut] = useState(null);
  const [isAway, setAway] = useState(false);
  const list = useRef(null);

  const { data, isLoading, error } = useThreadMessages(thread.id, limit);
  const messages = useMemo(() => [...data, ...outbox.waitingIn(thread.id, data)], [data, outbox, thread.id]);
  const wanted = search?.trim().toLowerCase() ?? '';
  const today = wallClock(new Date(now)).day;
  // The list is upside down, which is what keeps it at its newest: a day comes after its messages.
  const { found, rows, labeled, pointers } = useMemo(() => {
    const some = wanted ? messages.filter(({ body, authorId }) => `${body} ${people.names.get(authorId) ?? ''}`.toLowerCase().includes(wanted)) : messages;
    return { found: some.length, rows: conversationRows(some, { today }).reverse(), labeled: labeledMessages(some), pointers: some.flatMap(({ about }) => about ?? []) };
  }, [messages, people.names, today, wanted]);
  const thingOf = useThings(pointers);
  const hasMore = data.length >= limit;

  const words = useMemo(() => threadInWords(thread, people.names, me), [me, people.names, thread]);
  const { membership } = thread;
  const isMember = Boolean(membership);
  const isGroup = words.others.length > 1 || words.isOverseen;
  const photoUrls = member.photoUrls;
  const presence = useThreadPresence(isInFront ? thread.id : null, photoUrls?.['64'] || photoUrls?.['320'] || '');
  const here = presence.peers.map(({ familyMemberId }) => familyMemberId);
  const typing = typingInWords(presence.typing);
  const line = typing || (here.length === 0 ? words.people : isGroup ? `Here now: ${here.map(people.called).join(', ')}` : 'Here now');

  // Read once it has been in front of them, and again for each that comes while they look.
  const newestId = data.at(-1)?.id;
  const hasUnread = unread > 0;
  useEffect(() => {
    if (!newestId || !isMember || !hasUnread || !isInFront || !isOnline || frozen) return;
    seeTogether(me, thread.id, data, membership.lastReadAt);
    // It is no trouble of theirs if it fails: it is tried again with the next message, and the next time it is opened.
    markThreadRead(thread.id, newestId).catch(() => undefined);
  }, [frozen, hasUnread, isInFront, isMember, isOnline, newestId, thread.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => (isInFront ? putInFront(thread.id) : undefined), [isInFront, thread.id]);

  useEffect(() => {
    if (!goal) return;
    setSearch(null);
    setGoingTo(goal.messageId);
  }, [goal]);
  useEffect(() => {
    if (!goingTo) return;
    const index = rows.findIndex(({ key }) => key === goingTo);
    if (index >= 0) {
      list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
      setPointedOut(goingTo);
      setGoingTo(null);
    } else if (hasMore) {
      // It is further back than what has been read so far.
      setLimit((current) => current + SEARCHED);
    }
  }, [goingTo, hasMore, rows]);
  useEffect(() => {
    if (!pointedOut) return undefined;
    const timer = setTimeout(() => setPointedOut(null), POINTED_OUT_MS);
    return () => clearTimeout(timer);
  }, [pointedOut]);

  const actions = useMemo(
    () => ({
      reply: (message) => {
        setEditing(null);
        setAnswering({ message });
      },
      edit: setEditing,
      point: setPointing,
      openThing: ({ about }) => about && openThing(about),
      remove: ({ id }) =>
        Alert.alert('Delete this message?', 'It is deleted for everyone in the conversation, with anything sent with it. This cannot be undone.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: () => void attempt('Unable to delete the message', () => removeMessage(id)) },
        ]),
      react: ({ id }, emoji) => void attempt('Unable to react', () => toggleReaction(id, emoji)),
      acknowledge: ({ id }) => void attempt('Unable to acknowledge the message', () => acknowledgeMessage(id, 'acknowledged')),
      details: ({ id }) => setDetailsOf(id),
      openMenu: setHeld,
      openPhotos: (files, index) => setPhotos({ files, index }),
      openFile: setOpenedFile,
      goTo: (id) => {
        setSearch(null);
        setGoingTo(id);
      },
      tryAgain: ({ id }) => outbox.tryAgain(id),
      discard: ({ id }) => outbox.discard(id),
    }),
    [outbox]
  );

  const bubble = { thread, people, isGroup, now, width: Math.min(WIDEST_BUBBLE, Math.round((width - 24 - (isGroup ? 36 : 0)) * 0.84)) };
  const heldMessage = held && (messages.find(({ id }) => id === held.message.id) ?? held.message);
  const isInTime = Boolean(heldMessage) && heldMessage.authorId === me && Boolean(heldMessage.editableUntil) && Date.parse(heldMessage.editableUntil) > now;
  const isThere = Boolean(heldMessage) && !heldMessage.deletedAt;
  const details = detailsOf && messages.find(({ id }) => id === detailsOf);

  const iconButton = (name, icon, onPress) => (
    <Pressable accessibilityRole="button" accessibilityLabel={name} style={styles.iconButton} onPress={onPress}>
      <Ionicons name={icon} size={24} color={c.ink} />
    </Pressable>
  );

  return (
    <View ref={keyboard.ref} onLayout={keyboard.onLayout} collapsable={false} style={[styles.fills, { paddingBottom: keyboard.room }]}>
      <View style={[styles.top, styles.topLine]}>
        {onBack ? iconButton('Back to all messages', 'chevron-back', onBack) : <View style={{ width: 8 }} />}
        <Pressable accessibilityRole="button" accessibilityLabel={`${words.name}. See who is in it`} style={styles.who} onPress={() => setSheet('people')}>
          <ThreadFace thread={thread} words={words} people={people} size={36} />
          <View style={styles.fills}>
            <Text style={styles.whoName} numberOfLines={1}>{words.name}</Text>
            {line ? <Text accessibilityLiveRegion="polite" style={[styles.whoLine, typing && { color: c.blue }]} numberOfLines={1}>{line}</Text> : null}
          </View>
        </Pressable>
        {iconButton('More about this conversation', 'ellipsis-horizontal', () => setSheet('actions'))}
      </View>

      {search !== null ? (
        <View style={[styles.row, { paddingTop: 8 }]}>
          <View style={[styles.search, styles.fills, { marginRight: 0 }]}>
            <Ionicons name="search" size={17} color={c.soft} />
            <TextInput accessibilityLabel="Search in this conversation" value={search} onChangeText={setSearch} autoFocus autoCorrect={false} placeholder="Search in this conversation" placeholderTextColor={c.soft} keyboardAppearance={isDark ? 'dark' : 'light'} style={styles.searchField} />
            {wanted ? <Text style={{ color: c.soft, fontSize: 13 }}>{`${found} found`}</Text> : null}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close the search" style={{ paddingHorizontal: 14, paddingBottom: 8 }} onPress={() => setSearch(null)}>
            <Text style={styles.word}>Done</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.fills}>
        <FlatList
          ref={list}
          testID="messages"
          inverted
          style={styles.fills}
          contentContainerStyle={styles.messages}
          data={rows}
          keyExtractor={({ key }) => key}
          renderItem={({ item }) =>
            item.type === 'day' ? (
              <Text accessibilityRole="header" style={styles.day}>{item.name}</Text>
            ) : item.type === 'event' ? (
              <Text style={styles.event}>{`${people.called(item.message.authorId)} ${item.message.body}`}</Text>
            ) : (
              <Bubble {...bubble} message={item.message} isFirst={item.isFirst} isLast={item.isLast} canWrite={isMember} frozen={frozen} about={item.message.about && labeled.has(item.key) ? thingOf(item.message.about) : null} isPointedOut={pointedOut === item.key} actions={actions} />
            )
          }
          ListHeaderComponent={typing ? <Typing isGroup={isGroup} /> : null}
          ListFooterComponent={
            error ? (
              <Text style={[styles.note, { color: c.danger, padding: 24 }]}>{`These messages could not be read on this phone. ${error.message || ''}`}</Text>
            ) : hasMore || (isLoading && data.length === 0) ? (
              <ActivityIndicator accessibilityLabel="Loading messages" color={c.soft} style={{ padding: 20 }} />
            ) : wanted ? (
              rows.length === 0 ? <Text style={[styles.note, { padding: 32 }]}>{`Nothing here says “${search.trim()}”.`}</Text> : null
            ) : (
              <View style={styles.beginning}>
                <ThreadFace thread={thread} words={words} people={people} size={84} />
                <Text style={styles.beginningName}>{words.name}</Text>
                {words.people ? <Text style={styles.note}>{words.people}</Text> : null}
                {rows.length === 0 ? <Text style={[styles.note, { marginTop: 8 }]}>No messages yet. Say hello.</Text> : null}
              </View>
            )
          }
          onEndReached={() => {
            if (hasMore) setLimit(limit + PAGE);
          }}
          onEndReachedThreshold={1}
          onScroll={({ nativeEvent }) => setAway(nativeEvent.contentOffset.y > AWAY)}
          scrollEventThrottle={64}
          // Its height is not known until it has been drawn: it is gone near to, drawn, and then gone to.
          onScrollToIndexFailed={({ index, averageItemLength }) => {
            list.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
            setTimeout(() => list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true }), 120);
          }}
          maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 120 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        />
        {isAway ? (
          <Pressable accessibilityRole="button" accessibilityLabel="To the newest message" style={styles.toNewest} onPress={() => list.current?.scrollToOffset({ offset: 0, animated: true })}>
            <Ionicons name="chevron-down" size={22} color={c.ink} />
          </Pressable>
        ) : null}
        {back ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Back to ${back.name}`} style={({ pressed }) => [styles.wayBack, pressed && { opacity: 0.8 }]} onPress={back.onPress}>
            <Ionicons name="arrow-back" size={18} color={c.back} />
            <Text style={styles.wayBackText} numberOfLines={1}>{`Back to ${back.name}`}</Text>
          </Pressable>
        ) : null}
      </View>

      {isMember ? (
        <MessageBox
          thread={thread}
          shown={messages}
          people={people}
          isParent={isParent}
          frozen={frozen}
          now={now}
          answering={answering}
          onOpenThing={openThing}
          editing={editing}
          onStopEditing={() => setEditing(null)}
          onSaveEdit={({ id }, body) => attempt('Unable to change the message', () => editMessage(id, body))}
          onSend={(message) => {
            outbox.send(message);
            setSearch(null);
            list.current?.scrollToOffset({ offset: 0, animated: false });
          }}
          onComposing={presence.setComposing}
        />
      ) : (
        <View style={styles.lookingIn}>
          <Text style={styles.soft}>You’re looking in on this conversation as a parent. Join it to write, and to hear of new messages.</Text>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: frozen }} disabled={frozen} style={[styles.main, frozen && styles.faint]} onPress={() => void attempt('Unable to join the conversation', () => watchThread(thread.id))}>
            <Text style={styles.mainText}>Join</Text>
          </Pressable>
        </View>
      )}

      {held ? (
        <MessageMenu
          held={{ ...held, message: heldMessage, about: heldMessage.about && labeled.has(heldMessage.id) ? thingOf(heldMessage.about) : null }}
          bubble={bubble}
          people={people}
          canWrite={isMember}
          canEdit={isThere && isInTime && isMember && Boolean(heldMessage.body)}
          canDelete={isThere && (isInTime || isParent)}
          canPoint={isThere && isMember && (heldMessage.authorId === me || isParent)}
          frozen={frozen}
          actions={actions}
          onClose={() => setHeld(null)}
        />
      ) : null}
      {details ? <MessageDetails message={details} thread={thread} people={people} today={today} onRemoveReaction={frozen ? null : (emoji) => actions.react(details, emoji)} onClose={() => setDetailsOf(null)} /> : null}
      {sheet === 'people' ? <ThreadPeople thread={thread} words={words} people={people} here={here} onClose={() => setSheet(null)} /> : null}
      {sheet === 'actions' ? (
        <ThreadActions
          thread={thread}
          words={words}
          onSearch={() => {
            setLimit((current) => Math.max(current, SEARCHED));
            setSearch('');
          }}
          onPeople={() => setSheet('people')}
          onGone={onGone}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {pointing ? (
        <ThingPicker
          title="This is about…"
          threadId={thread.id}
          people={peopleIn(thread)}
          offersNothing={pointing.about !== null}
          onPick={(about) => void attempt('Unable to change what the message is about', () => pointMessage(pointing.id, about))}
          onClose={() => setPointing(null)}
        />
      ) : null}
      {photos ? <PhotoViewer {...photos} onClose={() => setPhotos(null)} /> : null}
      <AttachmentPreviewModal attachment={openedFile} visible={Boolean(openedFile)} onClose={() => setOpenedFile(null)} />
    </View>
  );
}
