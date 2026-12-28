import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { addressOf, isActionableTask, pointerToTask, taskStatusLabel } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { DiscussedCount } from '../things/Discuss';
import { Place } from '../things/arrival';
import { EmptyBox, Pill, STATE_TONES, useTaskStyles } from './pieces';

/**
 * Every task of a series in its order, whichever day it is for, to read and to open. `arrival` is from `useArrival`, for
 * a page that can be opened to see one of them.
 */
export function SeriesTasks({ tasks, arrival, onOpen }) {
  const { colors } = useAppTheme();
  const styles = useTaskStyles();
  if (tasks.length === 0) return <EmptyBox>No tasks yet.</EmptyBox>;
  return (
    <View style={{ gap: 6 }} testID="series-every-task">
      {tasks.map((task) => {
        if (task.isDayBreak) return <View key={task.id} style={[own.break, { backgroundColor: colors.line }]} />;
        const isHeading = !isActionableTask(task, tasks);
        const title = task.title || 'Untitled task';
        const row = (
          <View style={isHeading ? own.heading : [styles.row, own.task]}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Open ${title}`} style={({ pressed }) => [own.name, pressed && styles.faint]} onPress={() => onOpen(task)}>
              <Text style={isHeading ? styles.eyebrow : [styles.said, own.title, task.workflowState === 'done' && { color: colors.inkMuted, textDecorationLine: 'line-through' }]}>{title}</Text>
            </Pressable>
            {isHeading || task.workflowState === 'not_started' ? null : <Pill label={taskStatusLabel(task.workflowState)} tone={STATE_TONES[task.workflowState]} />}
            <DiscussedCount pointer={pointerToTask(task)} />
          </View>
        );
        const indent = { marginLeft: Math.min(task.indentationLevel, 4) * 14 };
        return arrival ? <Place key={task.id} arrival={arrival} address={addressOf('task', task.id)} testID={`series-task-${task.id}`} style={indent}>{row}</Place> : <View key={task.id} style={indent}>{row}</View>;
      })}
    </View>
  );
}

const own = StyleSheet.create({
  break: { height: 1, marginVertical: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8 },
  task: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4, minHeight: 44 },
  name: { flex: 1, minHeight: 32, justifyContent: 'center' },
  title: { fontSize: 14, lineHeight: 19, fontWeight: '600' },
});
