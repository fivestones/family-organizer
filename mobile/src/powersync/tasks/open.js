import { Alert, Linking } from 'react-native';
import { router } from 'expo-router';

// The ways from one task page to another.

/**
 * A series, on `date` or today. `at` is the task on it to show, and `from` what its way back is called. `inPlace` puts it
 * where the page is that it is opened from, for Back to pass over that.
 */
export const openSeries = ({ seriesId, date, memberId, at, from, inPlace = false }) =>
  router[inPlace ? 'replace' : 'push']({ pathname: '/task-series/series', params: { seriesId, date, memberId: memberId || '', ...(at && { at }), ...(from && { from }) } });

/** `review` opens it from the tasks waiting for a parent. */
export const openTask = ({ taskId, seriesId, date, review = false }) =>
  router.push({ pathname: '/task-series/task', params: { taskId, seriesId, date, review: review ? '1' : '' } });

/** What happened to a series, or to one of its tasks. */
export const openTaskHistory = ({ seriesId, taskId, title }) =>
  router.push({ pathname: '/task-series/history', params: { seriesId, taskId: taskId || '', title: title || '' } });

export async function openLink(url) {
  try {
    await Linking.openURL(url);
  } catch (problem) {
    Alert.alert('Unable to open link', problem?.message || 'Please try again.');
  }
}
