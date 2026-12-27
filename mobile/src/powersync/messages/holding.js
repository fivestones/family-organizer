/** Pressed for this long, a message is held and not opened. */
export const HOLD_MS = 300;
/** For what a screen reader stops at in a message: the menu that holding it opens. */
export const heldBy = (onHold) => (onHold ? { accessibilityActions: [{ name: 'longpress', label: 'What can be done with this message' }], onAccessibilityAction: onHold } : {});
