import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { FadeIn } from 'react-native-reanimated';
import { AttachmentPreviewModal } from '../../components/AttachmentPreviewModal';
import {
  acknowledgeMessage,
  applyFilter,
  conversationRows,
  distanceTo,
  editMessage,
  filterOn,
  isNarrowed,
  labeledMessages,
  markThreadRead,
  passes,
  peopleIn,
  pointMessage,
  removeMessage,
  seeTogether,
  threadInWords,
  toggleReaction,
  typingInWords,
  useMessageFilter,
  useMessages,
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
import { FilterBar, FilterSheet } from './Filter';
import { putInFront } from './front';
import { useLook } from './look';
import { MessageBox } from './MessageBox';
import { MessageMenu } from './MessageMenu';
import { ThreadFace } from './people';
import { PhotoViewer } from './PhotoViewer';
import { MessageDetails, ThreadActions } from './sheets';
import { ThreadPeople } from './ThreadPeople';

const PAGE = 100;
/** How much is read around a message that is far back. */
const AROUND = 30;
/** How far back a search in the thread looks. */
const SEARCHED = 1000;
/** How long a message that was gone to stands out. */
const POINTED_OUT_MS = 1500;
/** Scrolled this far from the newest, there is a button to go back to it. */
const AWAY = 400;
const WIDEST_BUBBLE = 440;
const NO_IDS = [];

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
  // What it is narrowed to, or `null`, and the match being looked at in the conversation.
  const [filter, setFilter] = useState(null);
  const [matchId, setMatchId] = useState(null);
  const [matchLimit, setMatchLimit] = useState(PAGE);
  // The sheet that is up: what can be done with the thread, who is in it, or what to show of it.
  const [sheet, setSheet] = useState(null);
  const [photos, setPhotos] = useState(null);
  const [openedFile, setOpenedFile] = useState(null);
  const [goingTo, setGoingTo] = useState(null);
  const [pointedOut, setPointedOut] = useState(null);
  const [isAway, setAway] = useState(false);
  const list = useRef(null);

  const { data, isLoading, error } = useThreadMessages(thread.id, limit);
  const waiting = useMemo(() => outbox.waitingIn(thread.id, data), [data, outbox, thread.id]);
  const filtered = useMessageFilter(thread.id, filter);
  // The matches are read by themselves, however far apart they are.
  const isAlone = filter !== null && filter.isAlone && isNarrowed(filter);
  const matchIds = useMemo(() => (isAlone ? filtered.ids.slice(-matchLimit) : NO_IDS), [filtered.ids, isAlone, matchLimit]);
  const { data: matches } = useMessages(matchIds);
  const messages = useMemo(() => {
    if (!isAlone) return [...data, ...waiting];
    const areMatches = new Set(matchIds);
    return [...matches.filter(({ id }) => areMatches.has(id)), ...waiting.filter((message) => passes(filtered.outline, filter, message))];
  }, [data, filter, filtered.outline, isAlone, matchIds, matches, waiting]);
  const wanted = search?.trim().toLowerCase() ?? '';
  const today = wallClock(new Date(now)).day;
  // The list is upside down, which is what keeps it at its newest: a day comes after its messages.
  const { found, rows, labeled, pointers } = useMemo(() => {
    const some = wanted ? messages.filter(({ body, authorId }) => `${body} ${people.names.get(authorId) ?? ''}`.toLowerCase().includes(wanted)) : messages;
    return { found: some.length, rows: conversationRows(some, { today }).reverse(), labeled: labeledMessages(some), pointers: some.flatMap(({ about }) => about ?? []) };
  }, [messages, people.names, today, wanted]);
  const thingOf = useThings(pointers);
  const hasMore = isAlone ? filtered.ids.length > matchLimit : data.length >= limit;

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
    // What the filter leaves out has not been seen.
    if (!newestId || !isMember || !hasUnread || !isInFront || !isOnline || frozen || isAlone) return;
    seeTogether(me, thread.id, data, membership.lastReadAt);
    // It is no trouble of theirs if it fails: it is tried again with the next message, and the next time it is opened.
    markThreadRead(thread.id, newestId).catch(() => undefined);
  }, [frozen, hasUnread, isAlone, isInFront, isMember, isOnline, newestId, thread.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => (isInFront ? putInFront(thread.id) : undefined), [isInFront, thread.id]);

  useEffect(() => {
    if (!goal) return;
    setSearch(null);
    setGoingTo(goal.messageId);
  }, [goal]);
  useEffect(() => {
    if (!goingTo) return undefined;
    const index = rows.findIndex(({ key }) => key === goingTo);
    if (index >= 0) {
      list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
      setPointedOut(goingTo);
      setGoingTo(null);
      return undefined;
    }
    if (isAlone) {
      if (filtered.isLoading) return undefined;
      const match = filtered.ids.indexOf(goingTo);
      // It is not one of those, so it is shown where it was said.
      if (match < 0) setFilter((current) => current && { ...current, isAlone: false });
      else setMatchLimit((current) => Math.max(current, filtered.ids.length - match + AROUND));
      return undefined;
    }
    // It may be further back than what has been read so far.
    let isWanted = true;
    void distanceTo(thread.id, goingTo).then((distance) => isWanted && distance !== null && setLimit((current) => Math.max(current, distance + AROUND)));
    return () => {
      isWanted = false;
    };
  }, [filtered.ids, filtered.isLoading, goingTo, isAlone, rows, thread.id]);
  useEffect(() => {
    if (!pointedOut) return undefined;
    const timer = setTimeout(() => setPointedOut(null), POINTED_OUT_MS);
    return () => clearTimeout(timer);
  }, [pointedOut]);

  const isStepping = filter !== null && isNarrowed(filter) && !filter.isAlone;
  const place = isStepping && matchId ? filtered.ids.indexOf(matchId) + 1 : 0;
  const lookAt = (id) => {
    setMatchId(id);
    setGoingTo(id);
  };
  const changeFilter = (next) => {
    setFilter(next);
    setMatchLimit(PAGE);
    if (!next || !isNarrowed(next) || next.isAlone) return;
    // In the conversation, the one that was being looked at if it still matches, and otherwise the latest.
    const { ids } = applyFilter(filtered.outline, next);
    lookAt(matchId && ids.includes(matchId) ? matchId : ids.at(-1) ?? null);
  };

  const actions = useMemo(
    () => ({
      reply: (message) => {
        setEditing(null);
        setAnswering({ message });
      },
      edit: setEditing,
      point: setPointing,
      openThing: ({ about }) => about && openThing(about),
      filter: ({ id, about }) => {
        if (!about) return;
        setSearch(null);
        setMatchId(id);
        setMatchLimit(PAGE);
        setFilter(filterOn(about.address));
        setSheet('filter');
      },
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
        {iconButton('Filter this conversation', filter ? 'filter' : 'filter-outline', () => {
          setFilter((current) => current ?? filterOn(null));
          setSheet('filter');
        })}
        {iconButton('More about this conversation', 'ellipsis-horizontal', () => setSheet('actions'))}
      </View>

      {filter && isNarrowed(filter) ? (
        <FilterBar
          filter={filter}
          read={filtered}
          people={people}
          place={place}
          onStep={(by) => {
            const id = filtered.ids[place === 0 ? filtered.ids.length - 1 : place - 1 + by];
            if (id) lookAt(id);
          }}
          onOpen={() => setSheet('filter')}
          onStop={() => changeFilter(null)}
        />
      ) : null}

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
              <Bubble {...bubble} message={item.message} isFirst={item.isFirst} isLast={item.isLast} canWrite={isMember} frozen={frozen} about={item.message.about && labeled.has(item.key) ? thingOf(item.message.about) : null} isPointedOut={pointedOut === item.key || (place > 0 && matchId === item.key)} actions={actions} />
            )
          }
          ListHeaderComponent={typing ? <Typing isGroup={isGroup} /> : null}
          ListFooterComponent={
            error ? (
              <Text style={[styles.note, { color: c.danger, padding: 24 }]}>{`These messages could not be read on this phone. ${error.message || ''}`}</Text>
            ) : hasMore || (isLoading && data.length === 0) || (isAlone && filtered.isLoading) ? (
              <ActivityIndicator accessibilityLabel="Loading messages" color={c.soft} style={{ padding: 20 }} />
            ) : wanted ? (
              rows.length === 0 ? <Text style={[styles.note, { padding: 32 }]}>{`Nothing here says “${search.trim()}”.`}</Text> : null
            ) : isAlone ? (
              rows.length === 0 ? <Text style={[styles.note, { padding: 32 }]}>Nobody has said anything about this here.</Text> : null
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
            if (hasMore) (isAlone ? setMatchLimit : setLimit)((current) => current + PAGE);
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
            // Whoever sends something sees it, whatever the conversation was narrowed to.
            if (isAlone && !passes(filtered.outline, filter, { authorId: me, about: message.about ?? null })) changeFilter(null);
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
      {sheet === 'filter' && filter ? (
        <FilterSheet
          filter={filter}
          read={filtered}
          people={people}
          onChange={changeFilter}
          onClose={() => {
            setSheet(null);
            setFilter((current) => (current && isNarrowed(current) ? current : null));
          }}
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
