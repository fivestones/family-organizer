import React from 'react';
import { PlaceholderCard, ScreenScaffold } from '../components/ScreenScaffold';
import { SubscreenScaffold } from '../components/SubscreenScaffold';
import { useAppTheme } from '../theme/ThemeProvider';

/** A page that is still only in the app on InstantDB, under its own name. `accent` is its color in the theme. */
export function NotMovedYet({ title, accent, isTab = false }) {
  const { colors } = useAppTheme();
  const Scaffold = isTab ? ScreenScaffold : SubscreenScaffold;
  return (
    <Scaffold title={title} accent={colors[accent]} {...(isTab && { headerMode: 'compact' })}>
      <PlaceholderCard title={`${title} isn’t here yet`} body="It has not been moved to the new app. Everything already here keeps working." />
    </Scaffold>
  );
}
