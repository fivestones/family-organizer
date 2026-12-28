import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AttachmentPreviewModal } from '../../components/AttachmentPreviewModal';
import { pointerToTask, useTaskSeriesWithTasks, useThings } from '../../lib/data';
import { useNetworkStatus } from '../../providers/NetworkStatusProvider';
import { useCheckingOff } from '../CheckingOff';
import { useKeyboardRoom } from '../keyboard';
import { useLook } from '../messages/look';
import { useOutbox } from '../messages/outbox';
import { usePeople } from '../messages/people';
import { PhotoViewer } from '../messages/PhotoViewer';
import { useServerNow } from '../messages/useServerNow';
import { useSession } from '../session';
import { single } from '../tasks/pieces';
import { SeriesTasks } from '../tasks/SeriesTasks';
import { TaskHistoryCard, TaskReferenceCard, TaskUpdateCard, useTask } from '../tasks/TaskParts';
import { FileChips } from '../tasks/Updates';
import { openThing, pointerIn, showMessage, wayTo } from './open';
import { ThingBox, ThingMessages } from './ThingMessages';
import { ThingFace } from './ThingLabel';

// Something in the app, over the page it was opened from: what it is, as on its own page, everything said about it, and
// a place to say more.

function TaskView({ id, onOpenFile }) {
  const shown = useTask(id);
  if (!shown.task) return null;
  return (
    <>
      <TaskReferenceCard shown={shown} onOpenFile={onOpenFile} />
      <TaskUpdateCard shown={shown} onOpenFile={onOpenFile} />
      <TaskHistoryCard shown={shown} onOpenFile={onOpenFile} />
    </>
  );
}

function SeriesView({ id }) {
  const { styles } = useLook();
  const entry = useTaskSeriesWithTasks().data.find(({ series }) => series.id === id);
  if (!entry) return null;
  return (
    <>
      {entry.series.description ? <Text style={styles.said}>{entry.series.description}</Text> : null}
      <SeriesTasks tasks={entry.tasks} onOpen={(task) => openThing(pointerToTask(task))} />
    </>
  );
}

function FileView({ id, onOpenFile }) {
  const file = useTaskSeriesWithTasks().data.flatMap(({ tasks }) => tasks).flatMap(({ attachments }) => attachments).find((each) => each.id === id);
  return file ? <FileChips files={[file]} onOpenFile={onOpenFile} /> : null;
}

/** What each kind of thing opens as. A whole page has nothing to it but what is said about it. */
const VIEWS = { task: TaskView, task_file: FileView, series: SeriesView };

export function About() {
  const { c, isDark, styles } = useLook();
  const { member } = useSession();
  const { openHousehold } = useCheckingOff();
  const params = useLocalSearchParams();
  const pointer = useMemo(() => pointerIn({ address: single(params.address), name: single(params.name), within: single(params.within) }), [params.address, params.name, params.within]);
  const thing = useThings([pointer])(pointer);
  const [previewing, setPreviewing] = useState(null);
  // "Back" is what it is called from wherever this was opened: that page is still there behind this one.
  const go = wayTo(thing, '');
  const View_ = thing.opens ? VIEWS[thing.kind] : null;
  const details = View_ ? <View style={[styles.column, { gap: 12, padding: 16 }]}><View_ id={thing.id} onOpenFile={setPreviewing} /></View> : null;

  return (
    <SafeAreaView style={styles.page} edges={['top', 'left', 'right']} testID="thing">
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={[styles.top, styles.topLine, { paddingLeft: 14, paddingVertical: 6, gap: 10 }]}>
        <ThingFace thing={thing} />
        <View style={styles.fills}>
          <Text accessibilityRole="header" style={styles.whoName} numberOfLines={2}>{thing.name}</Text>
          {thing.under ? <Text style={styles.whoLine} numberOfLines={1}>{thing.under}</Text> : null}
          {go ? (
            <Pressable accessibilityRole="button" accessibilityLabel={thing.goThere} hitSlop={{ top: 4, bottom: 8 }} style={[styles.row, { gap: 4, paddingTop: 3 }]} onPress={go}>
              <Text style={[styles.word, { fontSize: 14, flexShrink: 1 }]} numberOfLines={1}>{thing.goThere}</Text>
              <Ionicons name="arrow-forward" size={14} color={c.blue} />
            </Pressable>
          ) : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={styles.iconButton} onPress={() => router.back()}>
          <Ionicons name="close" size={26} color={c.ink} />
        </Pressable>
      </View>
      {member ? (
        <Talk key={`${member.id} ${thing.address}`} thing={thing} pointer={pointer} details={details} toDiscuss={single(params.discuss) === '1'} openFile={setPreviewing} />
      ) : (
        <ScrollView style={styles.fills}>
          {details}
          <Pressable accessibilityRole="button" style={[styles.main, { margin: 16 }]} onPress={openHousehold}>
            <Text style={styles.mainText}>Log in to discuss this</Text>
          </Pressable>
        </ScrollView>
      )}
      <AttachmentPreviewModal attachment={previewing} visible={Boolean(previewing)} onClose={() => setPreviewing(null)} />
    </SafeAreaView>
  );
}

/** The thing with its messages under it, and the box for the next one, which stays in sight. */
function Talk({ thing, pointer, details, toDiscuss, openFile }) {
  const { styles } = useLook();
  const { isOnline } = useNetworkStatus();
  const { width } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const people = usePeople();
  const outbox = useOutbox();
  const now = useServerNow(isOnline);
  const keyboard = useKeyboardRoom();
  const [photos, setPhotos] = useState(null);
  const scroll = useRef(null);
  // To the latest, as in a conversation. Whoever opened it to look at it starts at its top. What is over the messages
  // grows as it is read, so this holds until they scroll.
  const holdsEnd = useRef(toDiscuss);
  const toEnd = () => {
    if (holdsEnd.current) scroll.current?.scrollToEnd({ animated: false });
  };
  useEffect(toEnd, [keyboard.room]);
  const openPhotos = useCallback((files, index) => setPhotos({ files, index }), []);
  const show = useCallback((threadId, messageId) => showMessage({ threadId, messageId, back: pointer }), [pointer]);

  return (
    <View ref={keyboard.ref} onLayout={keyboard.onLayout} collapsable={false} style={[styles.fills, { paddingBottom: Math.max(keyboard.room, bottom) }]}>
      <ScrollView
        ref={scroll}
        style={styles.fills}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets={false}
        onContentSizeChange={toEnd}
        onScrollBeginDrag={() => {
          holdsEnd.current = false;
        }}
      >
        {details}
        <View style={[styles.column, details && styles.overLine]}>
          <Text accessibilityRole="header" style={[styles.sectionText, { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 }]}>Messages</Text>
          <ThingMessages thing={thing} people={people} outbox={outbox} now={now} width={Math.min(width, 720)} onShow={show} onOpenThing={openThing} openPhotos={openPhotos} openFile={openFile} />
        </View>
      </ScrollView>
      <View style={[styles.column, styles.overLine]}>
        <ThingBox
          thing={thing}
          people={people}
          outbox={outbox}
          onSent={() => {
            holdsEnd.current = true;
            toEnd();
          }}
        />
      </View>
      {photos ? <PhotoViewer {...photos} onClose={() => setPhotos(null)} /> : null}
    </View>
  );
}
