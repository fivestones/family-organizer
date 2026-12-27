import React from 'react';
import { ScrollView } from 'react-native';
import { ParentAccessNotice } from '../../../components/SubscreenScaffold';
import { useAppTheme } from '../../../theme/ThemeProvider';
import { useCheckingOff } from '../../CheckingOff';
import { useSession } from '../../session';
import { MorePage, useMoreStyles } from '../pieces';
import { AppleCalendar } from './AppleCalendar';
import { GradeTypes } from './GradeTypes';
import { Currencies, Units } from './Money';
import { Server } from './Server';
import { Theme } from './Theme';

// What this device is set to, for anyone, and what the household has set up, for a parent.

export function Settings() {
  const { styles } = useMoreStyles();
  const { member } = useSession();
  const { openHousehold } = useCheckingOff();
  const { themeName, themeOptions } = useAppTheme();
  const theme = themeOptions.find(({ id }) => id === themeName);
  return (
    <MorePage title="Settings" subtitle="The theme and the server are this device’s own. The rest is the household’s." chips={theme ? [{ label: theme.label, tone: 'accent' }] : []}>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={styles.content}>
        <Server />
        <Theme />
        {member?.role === 'parent' ? (
          <>
            <Currencies />
            <Units />
            <GradeTypes />
            <AppleCalendar />
          </>
        ) : (
          <ParentAccessNotice body="Log in as a parent to change the household’s currencies, grades, and Apple calendars." onContinue={openHousehold} />
        )}
      </ScrollView>
    </MorePage>
  );
}
