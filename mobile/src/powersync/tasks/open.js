import { Alert, Linking } from 'react-native';
import { router } from 'expo-router';
import { openThread } from '../../lib/data';

// The ways from one task page to another.

export const openSeries = ({ seriesId, date, memberId }) => router.push({ pathname: '/sync/task-series/series', params: { seriesId, date, memberId: memberId || '' } });

/** `review` opens it from the tasks waiting for a parent. */
export const openTask = ({ taskId, seriesId, date, review = false }) =>
  router.push({ pathname: '/sync/task-series/task', params: { taskId, seriesId, date, review: review ? '1' : '' } });

/** What happened to a series, or to one of its tasks. */
export const openTaskHistory = ({ seriesId, taskId, title }) =>
  router.push({ pathname: '/sync/task-series/history', params: { seriesId, taskId: taskId || '', title: title || '' } });

/** The family's discussion of a series, made the first time it is opened. It is under Messages. */
export async function openDiscussion(series) {
  try {
    const threadId = await openThread({
      threadType: 'linked',
      linkedDomain: 'tasks',
      linkedEntityId: `task-series:${series.id}`,
      title: series.name ? `${series.name} Discussion` : 'Task Series Discussion',
    });
    router.navigate({ pathname: '/sync/messages', params: { threadId } });
  } catch (problem) {
    Alert.alert('Unable to open discussion', problem?.message || 'Please try again.');
  }
}

export async function openLink(url) {
  try {
    await Linking.openURL(url);
  } catch (problem) {
    Alert.alert('Unable to open link', problem?.message || 'Please try again.');
  }
}
