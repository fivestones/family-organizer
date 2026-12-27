import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { arrangeThreads, threadInWords, threadPreview, threadTime } from '../../lib/data';
import { useLook } from './look';
import { ThreadFace } from './people';
import { Action, Sheet, ThreadActions } from './sheets';

function ThreadRow({ thread, unread, people, now, isOpen, onOpen, onHold }) {
  const { c, styles } = useLook();
  const words = threadInWords(thread, people.names, people.me);
  const preview = threadPreview(thread, people.names, people.me);
  const isMuted = thread.membership?.notificationLevel === 'mute';
  return (
    <Pressable
      testID={`thread-${thread.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${words.name}${unread > 0 ? `, ${unread} unread` : ''}${isMuted ? ', muted' : ''}. ${preview}`}
      accessibilityState={{ selected: isOpen }}
      accessibilityActions={[{ name: 'longpress', label: 'What can be done with this conversation' }]}
      onAccessibilityAction={onHold}
      style={({ pressed }) => [styles.thread, (pressed || isOpen) && styles.threadOn]}
      delayLongPress={350}
      onLongPress={onHold}
      onPress={onOpen}
    >
      <ThreadFace thread={thread} words={words} people={people} size={52} />
      <View style={[styles.fills, { gap: 2 }]}>
        <View style={styles.threadTop}>
          <Text style={[styles.threadName, unread > 0 && styles.threadUnread]} numberOfLines={1}>{words.name}</Text>
          {isMuted ? <Ionicons name="notifications-off" size={13} color={c.soft} /> : null}
          <Text style={[styles.threadTime, unread > 0 && { color: c.ink, fontWeight: '600' }]}>{threadTime(thread.latestMessageAt, now)}</Text>
        </View>
        <View style={styles.threadBottom}>
          <Text style={[styles.threadSaid, unread > 0 && { color: c.ink }]} numberOfLines={2}>{preview}</Text>
          {unread > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

/** Every conversation, the pinned ones first. Held, one shows what can be done with it. */
export function ThreadList({ threads, isLoading, error, unread, people, now, openId, isParent, isOverseeing, onOversee, onOpen, onNew, onNotify, onGone }) {
  const { c, isDark, styles } = useLook();
  const [search, setSearch] = useState('');
  const [isInArchive, setInArchive] = useState(false);
  const [showsMore, setShowsMore] = useState(false);
  const [heldId, setHeldId] = useState(null);
  const { pinned, chats, overseen, archived } = useMemo(() => arrangeThreads(threads, { names: people.names, me: people.me, unread, search }), [people, search, threads, unread]);

  const theirs = isParent && isOverseeing ? overseen : [];
  // Someone searching is looking for a conversation wherever it was put.
  const isSearching = Boolean(search.trim());
  const shown = isInArchive ? archived : [...pinned, ...chats, ...theirs, ...(isSearching ? archived : [])];
  const held = threads.find(({ id }) => id === heldId);

  const listOf = (some, title, beside) =>
    some.length === 0 ? null : (
      <View>
        {title ? (
          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionText}>{title}</Text>
            {beside}
          </View>
        ) : null}
        {some.map((thread) => (
          <ThreadRow key={thread.id} thread={thread} unread={unread.get(thread.id) ?? 0} people={people} now={now} isOpen={thread.id === openId} onOpen={() => onOpen(thread.id)} onHold={() => setHeldId(thread.id)} />
        ))}
      </View>
    );
  const iconButton = (name, icon, onPress) => (
    <Pressable accessibilityRole="button" accessibilityLabel={name} style={styles.iconButton} onPress={onPress}>
      <Ionicons name={icon} size={24} color={c.ink} />
    </Pressable>
  );
  const nothing = error ? error.message || 'Your messages could not be read on this phone.'
    : isLoading && threads.length === 0 ? 'Loading your messages…'
    : isSearching ? `Nothing found for “${search.trim()}”.`
    : isInArchive ? 'Nothing is archived. A conversation you archive waits here until somebody writes in it.'
    : 'No conversations yet.';

  return (
    <>
      <View style={styles.top}>
        {isInArchive ? iconButton('Back to all messages', 'chevron-back', () => setInArchive(false)) : null}
        <Text accessibilityRole="header" style={styles.title}>{isInArchive ? 'Archived' : 'Messages'}</Text>
        {isInArchive ? null : (
          <>
            {iconButton('More', 'ellipsis-horizontal', () => setShowsMore(true))}
            {iconButton('New message', 'create-outline', onNew)}
          </>
        )}
      </View>
      <View style={styles.search}>
        <Ionicons name="search" size={17} color={c.soft} />
        <TextInput accessibilityLabel="Search the conversations" value={search} onChangeText={setSearch} autoCorrect={false} placeholder="Search" placeholderTextColor={c.soft} clearButtonMode="while-editing" keyboardAppearance={isDark ? 'dark' : 'light'} style={styles.searchField} />
      </View>

      <ScrollView style={styles.fills} contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {isInArchive ? (
          listOf(archived)
        ) : (
          <>
            {listOf(pinned, 'Pinned')}
            {listOf(chats, pinned.length > 0 || theirs.length > 0 ? 'Chats' : null)}
            {listOf(
              theirs,
              'Conversations you’re not in',
              <Pressable accessibilityRole="button" accessibilityLabel="Hide conversations I’m not in" hitSlop={10} onPress={() => onOversee(false)}>
                <Text style={[styles.word, { fontSize: 14 }]}>Hide</Text>
              </Pressable>
            )}
            {isSearching ? listOf(archived, 'Archived') : null}
          </>
        )}
        {shown.length === 0 ? <Text style={[styles.note, { padding: 40 }]}>{nothing}</Text> : null}
        {isParent && isOverseeing && overseen.length === 0 && !isSearching && !isInArchive ? <Text style={[styles.note, { padding: 20 }]}>There are no conversations you’re not in.</Text> : null}
      </ScrollView>

      {showsMore ? (
        <Sheet title="Messages" testID="messages-more" onClose={() => setShowsMore(false)}>
          {(go) => (
            <View>
              <Action icon="notifications-outline" label="Notifications" onPress={() => go(onNotify)} />
              <Action icon="archive-outline" label="Archived conversations" onPress={() => go(() => setInArchive(true))} />
              {isParent ? <Action icon="shield-outline" label="Show conversations I’m not in" isOn={isOverseeing} onPress={() => go(() => onOversee(!isOverseeing))} /> : null}
            </View>
          )}
        </Sheet>
      ) : null}
      {held ? <ThreadActions thread={held} words={threadInWords(held, people.names, people.me)} onGone={() => onGone(held.id)} onClose={() => setHeldId(null)} /> : null}
    </>
  );
}
