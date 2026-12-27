import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { ScreenScaffold } from '../../components/ScreenScaffold';
import { ensureStandingThreads, momentName, openThread, useMessageThreads } from '../../lib/data';
import { useNetworkStatus } from '../../providers/NetworkStatusProvider';
import { useAppTheme } from '../../theme/ThemeProvider';
import { spacing, withAlpha } from '../../theme/tokens';
import { useCheckingOff } from '../CheckingOff';
import { useKeyboardRoom } from '../keyboard';
import { useSession } from '../session';
import { useFamilyDay } from '../time';
import { attempt } from './Bubble';
import { askToNotify } from './MessageNotices';
import { describeThread, listThreads, namesOf } from './messages-data';
import { NewThread } from './NewThread';
import { NotifySheet } from './NotifySheet';
import { useMessageStyles } from './styles';
import { Thread } from './Thread';

// The old Messages tab, with its reads and writes on PowerSync. It opens on the list, or on the thread another tab asked
// for.

export function Messages() {
  const { member } = useSession();
  return member ? <Inbox /> : <LoggedOut />;
}

/** A message is someone's own, so with nobody logged in there is nothing here but a way to log in. */
function LoggedOut() {
  const { colors } = useAppTheme();
  const styles = useMessageStyles();
  const { openHousehold } = useCheckingOff();
  return (
    <ScreenScaffold title="Messages" subtitle="Family inbox with direct messages and group threads." accent={colors.accentDashboard} headerMode="compact">
      <View style={[styles.card, styles.center]}>
        <Text style={styles.centerText}>Log in to see your messages.</Text>
        <Pressable accessibilityRole="button" style={styles.primary} onPress={openHousehold}>
          <Text style={styles.primaryText}>Log in</Text>
        </Pressable>
      </View>
    </ScreenScaffold>
  );
}

function Inbox() {
  const { colors } = useAppTheme();
  const styles = useMessageStyles();
  const { family, frozen, member } = useSession();
  const { isOnline } = useNetworkStatus();
  const { today } = useFamilyDay();
  const keyboard = useKeyboardRoom();
  const isParent = member.role === 'parent';

  const [openId, setOpenId] = useState(null);
  const [search, setSearch] = useState('');
  const [overseeing, setOverseeing] = useState(false);
  const [creating, setCreating] = useState(null);
  const [showsNotify, setShowsNotify] = useState(false);

  const { data: threads, isLoading, error } = useMessageThreads();
  const names = useMemo(() => namesOf(family), [family]);
  const listed = useMemo(() => listThreads(threads, { names, member, overseeing, search }), [member, names, overseeing, search, threads]);
  const openThreadRow = threads.find(({ id }) => id === openId);
  const described = useMemo(() => openThreadRow && describeThread(openThreadRow, names, member), [member, names, openThreadRow]);

  // Another tab opens this one on a thread. It is taken once and put away, so that asking for it again is seen again.
  const { threadId } = useLocalSearchParams();
  const askedId = Array.isArray(threadId) ? threadId[0] : threadId;
  useEffect(() => {
    if (!askedId) return;
    setOpenId(askedId);
    setCreating(null);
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

  if (openId && described) return <Thread key={openId} described={described} onBack={() => setOpenId(null)} />;
  if (openId) {
    // Made a moment ago, and on its way here.
    return (
      <ScreenScaffold title="Messages" accent={colors.accentDashboard} headerMode="compact">
        <View style={[styles.card, styles.center]}>
          <ActivityIndicator size="small" color={colors.accentDashboard} />
          <Text style={styles.centerText}>{isOnline ? 'Opening the thread…' : 'This thread is not on this device yet. It comes once you are back online.'}</Text>
          <Pressable accessibilityRole="button" style={styles.quick} onPress={() => setOpenId(null)}>
            <Text style={styles.quickText}>Back</Text>
          </Pressable>
        </View>
      </ScreenScaffold>
    );
  }

  /** One of the two threads every family has. The server is only asked when it is not here. */
  function openStanding(threadType, name) {
    const held = threads.find((thread) => thread.threadType === threadType);
    if (held) setOpenId(held.id);
    else void attempt(`Unable to open the ${name} thread`, async () => setOpenId(await openThread({ threadType })));
  }

  const headerChip = (label, onPress, isOn = false) => (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: isOn }} style={[styles.headerChip, isOn && styles.headerChipOn]} onPress={onPress}>
      <Text style={[styles.headerChipText, isOn && styles.headerChipTextOn]}>{label}</Text>
    </Pressable>
  );
  const quick = (label, onPress) => (
    <Pressable accessibilityRole="button" style={styles.quick} onPress={onPress}>
      <Text style={styles.quickText}>{label}</Text>
    </Pressable>
  );

  return (
    <ScreenScaffold
      title="Messages"
      subtitle={overseeing ? 'Every thread in the family, with those you are not in.' : 'Family inbox with direct messages and group threads.'}
      accent={colors.accentDashboard}
      headerMode="compact"
      headerAction={
        <View style={[styles.row, { gap: 6 }]}>
          {headerChip('Notify', () => setShowsNotify(true))}
          {isParent ? headerChip(overseeing ? 'Oversee' : 'Inbox', () => setOverseeing(!overseeing), overseeing) : null}
          {headerChip('New', () => setCreating('direct'))}
        </View>
      }
    >
      <View ref={keyboard.ref} onLayout={keyboard.onLayout} collapsable={false} style={[styles.fills, { gap: spacing.md, paddingBottom: keyboard.room }]}>
        {creating ? null : (
          <TextInput
            accessibilityLabel="Search threads"
            value={search}
            onChangeText={setSearch}
            autoCorrect={false}
            placeholder="Search threads, names, or previews"
            placeholderTextColor={withAlpha(colors.inkMuted, 0.7)}
            style={styles.input}
          />
        )}

        {creating ? (
          <NewThread
            key={creating}
            kind={creating}
            onClose={() => setCreating(null)}
            onOpen={(id) => {
              setCreating(null);
              setOpenId(id);
            }}
          />
        ) : (
          <View style={styles.wrap}>
            {quick('Family', () => openStanding('family', 'family'))}
            {isParent ? quick('Parents', () => openStanding('parents_only', 'parents')) : null}
            {quick('Group', () => setCreating('group'))}
          </View>
        )}

        <ScrollView style={styles.fills} contentContainerStyle={styles.threads} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          {listed.map(({ thread, name, people, preview, kind, isOverseen, isPinned, isUnread }) => (
            <Pressable
              key={thread.id}
              testID={`thread-${thread.id}`}
              accessibilityRole="button"
              accessibilityLabel={`${name}${isUnread ? ', unread' : ''}. ${preview}`}
              style={[styles.thread, isOverseen && styles.threadOverseen]}
              onPress={() => setOpenId(thread.id)}
            >
              <View style={styles.between}>
                <Text style={styles.threadTitle} numberOfLines={1}>{name}</Text>
                {isPinned ? <Ionicons name="pin" size={14} color={colors.inkMuted} /> : null}
                {isOverseen ? (
                  <View style={styles.overseeBadge}>
                    <Text style={styles.overseeBadgeText}>Oversee</Text>
                  </View>
                ) : null}
                {isUnread ? <View style={styles.unreadDot} /> : null}
              </View>
              {people ? <Text style={styles.threadPeople} numberOfLines={1}>{people}</Text> : null}
              <Text style={[styles.threadPreview, isUnread && styles.threadPreviewUnread]} numberOfLines={2}>{preview}</Text>
              <View style={styles.between}>
                <Text style={styles.meta} numberOfLines={1}>{kind}</Text>
                <Text style={styles.meta}>{thread.latestMessageAt ? momentName(thread.latestMessageAt, 'short', { today }) : ''}</Text>
              </View>
            </Pressable>
          ))}

          {listed.length === 0 ? (
            <View style={[styles.card, styles.center]}>
              {isLoading && !error ? <ActivityIndicator size="small" color={colors.accentDashboard} /> : null}
              <Text style={styles.centerText}>{error ? error.message || 'Failed to load threads' : isLoading ? 'Loading threads…' : search.trim() ? 'No thread matches.' : 'No threads yet.'}</Text>
            </View>
          ) : null}
        </ScrollView>
      </View>

      {showsNotify ? <NotifySheet onClose={() => setShowsNotify(false)} /> : null}
    </ScreenScaffold>
  );
}
