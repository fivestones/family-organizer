import React, { useEffect, useLayoutEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigationContainerRef } from 'expo-router';
import { Loading } from './Loading';

// Logging in mounts every page afresh over the database of whoever it is. On the web the address stays, and so does the
// page. The phone's pages have no address that outlives them, so where someone was is kept here and gone back to.

const SETTLES_MS = 300;

/** A place without what belongs to the pages that were there: only which page each navigator is on, over `mounted`. */
function onto(mounted, place) {
  return {
    index: place.index,
    routes: place.routes.map(({ name, params, state }, index) => {
      const there = mounted?.routes[index];
      const isThere = there?.name === name;
      // A page that is there already stays, rather than being put in again over itself.
      const route = { name, ...(isThere && { key: there.key }) };
      if (!state) return { ...route, ...(params && { params }) };
      // What it was last told to open is in its params, and would be opened again in place of what was open.
      const { screen, params: _params, initial, path, pop, merge, state: _state, ...own } = params ?? {};
      // A page with params, even none in them, is taken for one already told where to go: its next pages could not start.
      return { ...route, ...(Object.keys(own).length > 0 && { params: own }), state: onto(isThere ? there.state : undefined, state) };
    }),
  };
}

/**
 * Around the pages. `place` is a ref that outlives them: they leave there where they were, and when `stays`, the next
 * ones open there. Logging out starts from the first page.
 */
export function StayPut({ place, stays, children }) {
  const navigation = useNavigationContainerRef();
  const [isGoing, setGoing] = useState(() => stays && place.current !== null);

  // A layout effect, since the navigators clear where they are in the effects that come after.
  useLayoutEffect(() => () => {
    place.current = navigation.getRootState() ?? null;
  }, [navigation, place]);

  // The pages under this one are mounted by now, on the first page.
  useEffect(() => {
    const was = place.current;
    place.current = null;
    if (!isGoing) return undefined;
    navigation.resetRoot(onto(navigation.getRootState(), was));
    const settled = setTimeout(() => setGoing(false), SETTLES_MS);
    return () => clearTimeout(settled);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {children}
      {isGoing ? (
        <View style={StyleSheet.absoluteFill}>
          <Loading message="Loading your profile…" />
        </View>
      ) : null}
    </>
  );
}
