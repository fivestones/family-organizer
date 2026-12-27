import { useEffect } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { useNavigation } from 'expo-router';

// The Calendar is the one page to turn a phone on its side for. Every other stays upright, as they were made for. An
// iPad turns on all of them, as it always has.

/** Which way up a page is, for the navigator's `orientation`. */
export const UPRIGHT = Platform.OS === 'ios' && Platform.isPad ? undefined : 'portrait_up';

/** For a sheet that may be turned with what is under it: one that does not say so is upright. */
export const ANY_WAY_UP = ['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right'];

/** Lets the page this is in be turned while `turns`. */
export function useTurning(turns) {
  const navigation = useNavigation();
  useEffect(() => {
    if (UPRIGHT) navigation.setOptions({ orientation: turns ? 'all' : UPRIGHT });
  }, [navigation, turns]);
}

/** `isWide` is on its side, and `isLow` on its side with a phone's height, which is not much. */
export function useWayUp() {
  const { width, height } = useWindowDimensions();
  const isWide = width > height;
  return { isWide, isLow: isWide && height < 500 };
}
