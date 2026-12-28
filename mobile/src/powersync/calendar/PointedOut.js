import React, { createContext, useContext } from 'react';
import { Light } from '../things/arrival';

const PointedOutContext = createContext(null);

/** Around the calendar's views, with the event that someone came to see, for as long as it is lit. */
export const PointedOutProvider = PointedOutContext.Provider;

/** Inside whatever a view draws an event in. */
export function PointedOut({ event }) {
  const lit = useContext(PointedOutContext);
  return lit && lit.id === event.id && lit.startDate === event.startDate ? <Light /> : null;
}
