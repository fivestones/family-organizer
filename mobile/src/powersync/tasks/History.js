import React, { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { AttachmentPreviewModal } from '../../components/AttachmentPreviewModal';
import { SubscreenScaffold } from '../../components/SubscreenScaffold';
import { momentName, useHistory } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { memberName } from '../names';
import { useSession } from '../session';
import { useFamilyDay } from '../time';
import { Button, single, useTaskStyles } from './pieces';
import { moveLabel } from './tasks-data';
import { FileChips } from './Updates';

// What has happened to a series, or to one of its tasks, the latest first. The old page, read from PowerSync.

const PAGE = 100;

export function History() {
  const params = useLocalSearchParams();
  const taskId = single(params.taskId);
  const { colors } = useAppTheme();
  const styles = useTaskStyles();
  const { family } = useSession();
  const { today } = useFamilyDay();
  const [limit, setLimit] = useState(PAGE);
  const [previewing, setPreviewing] = useState(null);
  const { data: events, isLoading, error } = useHistory({ limit, newestFirst: true, ...(taskId ? { taskId } : { taskSeriesId: single(params.seriesId) }) });

  return (
    <SubscreenScaffold
      title={single(params.title) || 'Task History'}
      subtitle={taskId ? 'Task-level update history' : 'Series-level task history'}
      accent={colors.accentMore}
      statusChips={[{ label: `${events.length}${events.length >= limit ? '+' : ''} ${events.length === 1 ? 'event' : 'events'}`, tone: 'accent' }]}
    >
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.page}>
        {events.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.body}>{error ? error.message || 'Failed to load the history.' : isLoading ? 'Loading…' : `Nothing has happened to this ${taskId ? 'task' : 'series'} yet.`}</Text>
          </View>
        ) : null}
        {events.map((event) => {
          const { fromState, toState, note, gradeDisplayValue } = event.metadata || {};
          const about = [event.actorFamilyMemberId && `by ${memberName(family, event.actorFamilyMemberId)}`, momentName(event.occurredAt, 'short', { today }), moveLabel(fromState, toState)];
          return (
            <View key={event.id} style={styles.card}>
              <Text style={styles.title}>{event.summary || 'History event'}</Text>
              <Text style={styles.body}>{about.filter(Boolean).join(' • ')}</Text>
              {gradeDisplayValue ? <Text style={styles.grade}>Grade: {String(gradeDisplayValue)}</Text> : null}
              {note ? <Text style={styles.said}>{String(note)}</Text> : null}
              <FileChips files={event.attachments} onOpenFile={setPreviewing} />
            </View>
          );
        })}
        {events.length >= limit ? <Button label="Load older history" onPress={() => setLimit((current) => current + PAGE)} /> : null}
      </ScrollView>
      <AttachmentPreviewModal attachment={previewing} visible={Boolean(previewing)} onClose={() => setPreviewing(null)} />
    </SubscreenScaffold>
  );
}
