import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { AttachmentPreviewModal } from '../../components/AttachmentPreviewModal';
import { SubscreenScaffold } from '../../components/SubscreenScaffold';
import { dayName, dayToDate, latestUpdate, pointerToTask, seriesQueue, taskStatusLabel, tasksForDate } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { spacing } from '../../theme/tokens';
import { memberName } from '../names';
import { useSession } from '../session';
import { useDiscuss } from '../things/Discuss';
import { openSeries, openTaskHistory } from './open';
import { Button, single, TaskPageMessage, useTaskStyles } from './pieces';
import { TaskHistoryCard, TaskReferenceCard, TaskUpdateCard, useTask } from './TaskParts';

// One task on one day: what it asks for, how it is going, and everything said about it. The old page, with its reads
// and writes on PowerSync.

export function TaskPage() {
  const params = useLocalSearchParams();
  const taskId = single(params.taskId);
  const { colors } = useAppTheme();
  const styles = useTaskStyles();
  const isWide = useWindowDimensions().width >= 960;
  const { family } = useSession();
  const discuss = useDiscuss();
  const [previewing, setPreviewing] = useState(null);
  const shown = useTask(taskId, single(params.date));
  const { chore, day, error, isLoading, series, task, tasks, today } = shown;

  if (error) return <TaskPageMessage title="Task">{error.message || 'Failed to load this task.'}</TaskPageMessage>;
  if (isLoading) return <TaskPageMessage title="Task">Loading…</TaskPageMessage>;
  if (!task) return <TaskPageMessage title="Task">The task could not be found. Pick one from the Tasks tab and try again.</TaskPageMessage>;

  const title = task.title || 'Task';
  const talk = discuss(pointerToTask(task));
  const ownerName = series.familyMemberId ? memberName(family, series.familyMemberId) : null;
  const scheduled = chore ? tasksForDate(tasks, chore, dayToDate(day), seriesQueue(series, today)) : [];
  const latest = latestUpdate(task);
  const facts = [
    ['Current State', taskStatusLabel(task.workflowState)],
    ['For Date', dayName(day, 'short', { today })],
    ['Owner', ownerName || 'Unassigned'],
    ['Current Block', `${scheduled.length} active ${scheduled.length === 1 ? 'task' : 'tasks'}`],
  ];

  return (
    <SubscreenScaffold
      title={title}
      subtitle={[series.name, chore?.title || 'Task series'].filter(Boolean).join(' • ')}
      accent={colors.accentMore}
      statusChips={[
        { label: taskStatusLabel(task.workflowState), tone: 'neutral' },
        single(params.review) === '1' ? { label: 'Review mode', tone: 'accent' } : null,
        ownerName ? { label: ownerName, tone: 'accent' } : null,
      ].filter(Boolean)}
    >
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={styles.page}>
        <View style={isWide ? layout.columns : layout.column}>
          <View style={[layout.column, isWide && layout.half]}>
            <View style={styles.card}>
              <Text style={styles.eyebrow}>Overview</Text>
              <Text style={styles.title}>{title}</Text>
              {task.notes ? <Text style={styles.body}>{task.notes}</Text> : null}
              <View style={layout.facts}>
                {facts.map(([label, value]) => (
                  <View key={label} style={layout.fact}>
                    <Text style={styles.eyebrow}>{label}</Text>
                    <Text style={[styles.said, layout.factValue]}>{value}</Text>
                  </View>
                ))}
              </View>
              {latest?.note ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.eyebrow}>Latest activity</Text>
                  <Text style={styles.said}>{latest.note}</Text>
                </View>
              ) : null}
              <View style={styles.line}>
                <Button label="Checklist" onPress={() => openSeries({ seriesId: series.id, date: day, memberId: series.familyMemberId })} />
                <Button label="History" onPress={() => openTaskHistory({ seriesId: series.id, taskId: task.id, title })} />
                <Button label={talk.label} onPress={talk.onPress} />
              </View>
            </View>
            <TaskUpdateCard shown={shown} onOpenFile={setPreviewing} />
          </View>
          <View style={[layout.column, isWide && layout.half]}>
            <TaskReferenceCard shown={shown} onOpenFile={setPreviewing} />
            <TaskHistoryCard shown={shown} onOpenFile={setPreviewing} />
          </View>
        </View>
      </ScrollView>
      <AttachmentPreviewModal attachment={previewing} visible={Boolean(previewing)} onClose={() => setPreviewing(null)} />
    </SubscreenScaffold>
  );
}

const layout = StyleSheet.create({
  columns: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  column: { gap: spacing.md },
  half: { flex: 1 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  fact: { flexBasis: '45%', flexGrow: 1, gap: 2 },
  factValue: { fontSize: 14, fontWeight: '700' },
});
