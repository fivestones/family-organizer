import { Alert } from 'react-native';

/** Asks the server for a change. What it says no to is told, and answers `false`. */
export async function attempt(failure, change) {
  try {
    await change();
    return true;
  } catch (problem) {
    Alert.alert(failure, problem?.message || 'Please try again.');
    return false;
  }
}
