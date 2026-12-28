/** Pressed for this long, a message is held and not opened. */
export const HOLD_MS = 300;
/** For what a screen reader stops at in a message: what holding it does, which is to open its menu unless it says otherwise. */
export const heldBy = (onHold, label = 'What can be done with this message') => (onHold ? { accessibilityActions: [{ name: 'longpress', label }], onAccessibilityAction: onHold } : {});
