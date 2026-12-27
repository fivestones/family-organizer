import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { createMessageServerTimeAnchor, getMessageServerNowMs } from '../../../../lib/message-server-time';
import { ensureStandingThreads, messageServerTime, useMessageThreads, useUnreadCounts } from '../../lib/data';
import { useNetworkStatus } from '../../providers/NetworkStatusProvider';
import { useCheckingOff } from '../CheckingOff';
import { useKeyboardRoom } from '../keyboard';
import { useSession } from '../session';
import { Conversation } from './Conversation';
import { useLook } from './look';
import { askToNotify } from './MessageNotices';
import { NewMessage } from './NewMessage';
import { NotifySheet } from './NotifySheet';
import { useOutbox } from './outbox';
import { usePeople } from './people';
import { ThreadList } from './ThreadList';

// Messages, looking and working as Signal does. On a phone the list and a conversation take turns, and on an iPad they
// are side by side. It opens on the list, or on the thread another tab asked for.

const TICK_MS = 15_000;
const ASK_AGAIN_MS = 5 * 60_000;
/** From this width there is room for the list beside a conversation. */
const TWO_COLUMNS = 768;
const LIST_WIDTH = 340;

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

/** The whole page, light or dark up to its top edge, with the clock and the battery to be read on it. */
function Page({ children }) {
  const { isDark, styles } = useLook();
  const isInFront = useIsInFront();
  return (
    <SafeAreaView style={styles.page} edges={['top', 'left', 'right']}>
      {isInFront ? <StatusBar style={isDark ? 'light' : 'dark'} /> : null}
      {children(isInFront)}
    </SafeAreaView>
  );
}

export function Messages() {
  const { member } = useSession();
  return <Page>{(isInFront) => (member ? <Inbox key={member.id} member={member} isInFront={isInFront} /> : <LoggedOut />)}</Page>;
}

/** A message is someone's own, so with nobody logged in there is nothing here but a way to log in. */
function LoggedOut() {
  const { c, styles } = useLook();
  const { openHousehold } = useCheckingOff();
  return (
    <>
      <View style={styles.top}><Text accessibilityRole="header" style={styles.title}>Messages</Text></View>
      <View style={styles.center}>
        <Ionicons name="chatbubbles-outline" size={44} color={c.soft} />
        <Text style={styles.note}>Log in to see your messages.</Text>
        <Pressable accessibilityRole="button" style={styles.main} onPress={openHousehold}>
          <Text style={styles.mainText}>Log in</Text>
        </Pressable>
      </View>
    </>
  );
}

function Inbox({ member, isInFront }) {
  const { c, styles } = useLook();
  const { frozen } = useSession();
  const { isOnline } = useNetworkStatus();
  const { width } = useWindowDimensions();
  const people = usePeople();
  const outbox = useOutbox(member.id);
  const now = useServerNow(isOnline);
  const keyboard = useKeyboardRoom();
  const isParent = member.role === 'parent';
  const isWide = width >= TWO_COLUMNS;

  const [openId, setOpenId] = useState(null);
  const [isOverseeing, setOverseeing] = useState(false);
  const [isWriting, setWriting] = useState(false);
  const [showsNotify, setShowsNotify] = useState(false);

  const { data: threads, isLoading, error } = useMessageThreads();
  const { data: unread } = useUnreadCounts();
  const thread = threads.find(({ id }) => id === openId);

  const open = (id) => {
    setWriting(false);
    setOpenId(id);
  };

  // Another tab opens this one on a thread. It is taken once and put away, so that asking for it again is seen again.
  const { threadId } = useLocalSearchParams();
  const askedId = Array.isArray(threadId) ? threadId[0] : threadId;
  useEffect(() => {
    if (!askedId) return;
    open(askedId);
    router.setParams({ threadId: undefined });
  }, [askedId]);

  // The family's own thread and the parents' are there from the first time anyone looks.
  const hasAsked = useRef(false);
  const isMissingOne = !isLoading && !threads.some(({ threadType }) => threadType === 'family');
  useEffect(() => {
    if (!isMissingOne || !isOnline || frozen || hasAsked.current) return;
    hasAsked.current = true;
    ensureStandingThreads().catch(() => {
      hasAsked.current = false;
    });
  }, [frozen, isMissingOne, isOnline]);

  useEffect(() => void askToNotify(), []);

  const list = isWriting ? (
    <NewMessage people={people} frozen={frozen} onOpen={open} onClose={() => setWriting(false)} />
  ) : (
    <ThreadList
      threads={threads}
      isLoading={isLoading}
      error={error}
      unread={unread}
      people={people}
      now={now}
      openId={isWide ? openId : null}
      isParent={isParent}
      isOverseeing={isOverseeing}
      onOversee={setOverseeing}
      onOpen={open}
      onNew={() => setWriting(true)}
      onNotify={() => setShowsNotify(true)}
      onGone={(id) => {
        if (id === openId) setOpenId(null);
      }}
    />
  );
  const conversation = thread ? (
    <Conversation
      key={thread.id}
      thread={thread}
      unread={unread.get(thread.id) ?? 0}
      people={people}
      outbox={outbox}
      now={now}
      isInFront={isInFront}
      width={isWide ? width - LIST_WIDTH : width}
      onBack={isWide ? null : () => setOpenId(null)}
      onGone={() => setOpenId(null)}
    />
  ) : openId ? (
    // Made a moment ago, and on its way here.
    <View style={styles.center}>
      <ActivityIndicator color={c.soft} />
      <Text style={styles.note}>{isOnline ? 'Opening the conversation…' : 'This conversation is not on this phone yet. It comes once you are back online.'}</Text>
      <Pressable accessibilityRole="button" hitSlop={12} onPress={() => setOpenId(null)}>
        <Text style={styles.word}>Back to all messages</Text>
      </Pressable>
    </View>
  ) : (
    <View style={styles.center}>
      <Ionicons name="chatbubbles-outline" size={44} color={c.off} />
      <Text style={styles.note}>Choose a conversation, or start a new one.</Text>
    </View>
  );
  const listed = <View ref={keyboard.ref} onLayout={keyboard.onLayout} collapsable={false} style={[styles.fills, { paddingBottom: keyboard.room }]}>{list}</View>;

  return (
    <>
      {isWide ? (
        <View style={styles.columns}>
          <View style={styles.listColumn}>{listed}</View>
          <View style={styles.fills}>{conversation}</View>
        </View>
      ) : openId && !isWriting ? conversation : listed}
      {showsNotify ? <NotifySheet onClose={() => setShowsNotify(false)} /> : null}
    </>
  );
}
