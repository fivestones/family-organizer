import React from 'react';
import { Redirect } from 'expo-router';

// Reached only on a device that is not activated (see _layout.js). An activated one opens on the family's pages.
export default function IndexScreen() {
  return <Redirect href="/activate" />;
}
