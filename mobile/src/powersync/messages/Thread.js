import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { createMessageServerTimeAnchor, getMessageServerNowMs } from '../../../../lib/message-server-time';
import { AttachmentPreviewModal } from '../../components/AttachmentPreviewModal';
import { ScreenScaffold } from '../../components/ScreenScaffold';
import { markThreadRead, messageServerTime, stopWatchingThread, updateThreadPreferences, useThreadMessages, useThreadPresence, watchThread } from '../../lib/data';
import { useNetworkStatus } from '../../providers/NetworkStatusProvider';
import { useAppTheme } from '../../theme/ThemeProvider';
import { spacing, withAlpha } from '../../theme/tokens';
import { useKeyboardRoom } from '../keyboard';
import { memberName } from '../names';
import { useSession } from '../session';
import { useFamilyDay } from '../time';
import { attempt, Bubble } from './Bubble';
import { Composer } from './Composer';
import { putInFront } from './front';
import { typingLine } from './messages-data';
import { useMessageStyles } from './styles';

const PAGE = 100;
const EVERY_ONE = 100_000;
const TICK_MS = 15_000;
const ASK_AGAIN_MS = 5 * 60_000;

/** Whether the page this is in is the one being looked at. A tab stays as it was left while another is open. */
function useIsInFront() {
  const [isInFront, setInFront] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setInFront(true);
      return () => setInFront(false);
    }, [])
  );
  return isInFront;
}

/** Live. The server's time, which says how long a message may still be changed. This device's own until it has been asked. */
function useServerNow(isOnline) {
  const [anchor, setAnchor] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isOnline) return undefined;
    let isCurrent = true;
    const ask = () =>
      messageServerTime().then(
        ({ serverNow }) => {
          if (isCurrent) setAnchor((was) => createMessageServerTimeAnchor(serverNow) || was);
        },
        () => undefined
      );
    void ask();
    const timer = setInterval(ask, ASK_AGAIN_MS);
    return () => {
      isCurrent = false;
      clearInterval(timer);
    };
  }, [isOnline]);
  useEffect(() => {
    const tick = () => setNow(getMessageServerNowMs(anchor));
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => clearInterval(timer);
  }, [anchor]);
  return now;
}

/** One thread, with its newest message at the bottom. `described` is from `describeThread`. Mounted afresh for each. */
export function Thread({ described, onBack }) {
  const { thread, name, people, isOverseen, isPinned } = described;
  const { colors } = useAppTheme();
  const styles = useMessageStyles();
  const { family, frozen, member } = useSession();
  const { isOnline } = useNetworkStatus();
  const { today } = useFamilyDay();
  const now = useServerNow(isOnline);
  const isInFront = useIsInFront();
  const keyboard = useKeyboardRoom();

  const [limit, setLimit] = useState(PAGE);
  // `null` while nobody is searching.
  const [search, setSearch] = useState(null);
  const [answeringId, setAnsweringId] = useState(null);
  const [openedFile, setOpenedFile] = useState(null);

  const query = search?.trim().toLowerCase() || '';
  const { data: messages, isLoading, error } = useThreadMessages(thread.id, query ? EVERY_ONE : limit);
  const presence = useThreadPresence(isInFront ? thread.id : null, member.photoUrls?.['64'] || member.photoUrls?.['320'] || '');

  const shown = useMemo(() => {
    const found = query ? messages.filter((message) => `${message.body} ${memberName(family, message.authorId)}`.toLowerCase().includes(query)) : messages;
    // The list is upside down, which is what keeps it at its newest.
    return [...found].reverse();
  }, [family, messages, query]);
  const answering = messages.find(({ id }) => id === answeringId) ?? null;

  // Read once it has been in front of them, and again for each that comes while they look.
  const newestId = messages.at(-1)?.id;
  const { membership } = thread;
  const isMember = Boolean(membership);
  useEffect(() => {
    if (!newestId || !isMember || !isInFront || !isOnline || frozen) return;
    // It is no trouble of theirs if it fails: it is tried again with the next message, and the next time it is opened.
    markThreadRead(thread.id, newestId).catch(() => undefined);
  }, [frozen, isInFront, isMember, isOnline, newestId, thread.id]);

  useEffect(() => (isInFront ? putInFront(thread.id) : undefined), [isInFront, thread.id]);

  const button = (label, onPress, { isOn = false, change = false } = {}) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: isOn, disabled: change && frozen }}
      disabled={change && frozen}
      style={[styles.quick, isOn && styles.quickOn, change && frozen && styles.faint]}
      onPress={onPress}
    >
      <Text style={[styles.quickText, isOn && styles.quickTextOn]}>{label}</Text>
    </Pressable>
  );

  const typing = typingLine(presence.typing);
  const isSearching = search !== null;

  return (
    <ScreenScaffold title={name} subtitle={people} accent={colors.accentDashboard} headerMode="compact">
      <View ref={keyboard.ref} onLayout={keyboard.onLayout} collapsable={false} style={[styles.fills, { gap: spacing.sm, paddingBottom: keyboard.room && keyboard.room + spacing.sm }]}>
        <View style={styles.between}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back to messages" style={styles.quick} onPress={onBack}>
            <Ionicons name="chevron-back" size={16} color={colors.ink} />
            <Text style={styles.quickText}>Back</Text>
          </Pressable>
          <View style={styles.row}>
            {button('Search', () => setSearch(isSearching ? null : ''), { isOn: isSearching })}
            {membership?.memberRole === 'watcher'
              ? button('Leave', async () => {
                  if (await attempt('Unable to leave watch mode', () => stopWatchingThread(thread.id))) onBack();
                }, { change: true })
              : null}
            {isMember ? button(isPinned ? 'Unpin' : 'Pin', () => void attempt('Unable to update thread', () => updateThreadPreferences(thread.id, { isPinned: !isPinned })), { change: true }) : null}
          </View>
        </View>

        {isSearching ? (
          <TextInput
            accessibilityLabel="Search this thread"
            value={search}
            onChangeText={setSearch}
            autoFocus
            autoCorrect={false}
            placeholder="Search this thread"
            placeholderTextColor={withAlpha(colors.inkMuted, 0.7)}
            style={styles.input}
          />
        ) : null}
        {presence.peers.length > 0 ? <Text style={styles.presence} numberOfLines={1}>{`Online now: ${presence.peers.map((peer) => peer.name).join(', ')}`}</Text> : null}

        {shown.length > 0 ? (
          <FlatList
            testID="messages"
            inverted
            style={styles.fills}
            contentContainerStyle={styles.messages}
            data={shown}
            keyExtractor={({ id }) => id}
            renderItem={({ item }) => (
              <Bubble message={item} now={now} today={today} canTakePart={isMember} onReply={setAnsweringId} onOpenFile={setOpenedFile} />
            )}
            onEndReached={() => {
              if (!query && messages.length >= limit) setLimit(limit + PAGE);
            }}
            onEndReachedThreshold={1}
            maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 120 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          />
        ) : (
          <View style={[styles.fills, styles.center]}>
            {isLoading && !error ? <ActivityIndicator size="small" color={colors.accentDashboard} /> : null}
            <Text style={styles.centerText}>
              {error ? `Could not load this thread’s messages: ${error.message || 'Unknown error'}` : isLoading ? 'Loading conversation…' : query ? 'Nothing in this thread matches.' : 'No messages in this thread yet.'}
            </Text>
          </View>
        )}

        {typing ? <Text accessibilityLiveRegion="polite" style={styles.typing}>{typing}</Text> : null}
        {isMember ? (
          <Composer
            threadId={thread.id}
            answering={answering}
            onStopAnswering={() => setAnsweringId(null)}
            onComposing={presence.setComposing}
            onSent={() => setSearch(null)}
          />
        ) : (
          <View style={styles.overseeNotice}>
            <Text style={styles.overseeNoticeText}>{isOverseen ? 'You are reading this as a parent, and are not in it. Join it to reply.' : 'You are not in this thread.'}</Text>
            {isOverseen ? <View style={styles.wrap}>{button('Join', () => void attempt('Unable to join thread', () => watchThread(thread.id)), { change: true })}</View> : null}
          </View>
        )}
      </View>
      <AttachmentPreviewModal attachment={openedFile} visible={Boolean(openedFile)} onClose={() => setOpenedFile(null)} />
    </ScreenScaffold>
  );
}
