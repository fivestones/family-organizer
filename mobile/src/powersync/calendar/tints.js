import { withAlpha } from '../../theme/tokens';

// The month view's colors. Two calendars are on it at once, and each colors the month being looked at. Where the two
// months overlap so do their colors, blue and rose making violet, so that a day shows which of them it is in, or neither.
// They are only just there: enough to tell the months apart, and not to color the page.

const parts = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
/** One color laid over another. */
export function over(base, color, strength) {
  const [below, above] = [parts(base), parts(color)];
  return `#${below.map((value, index) => Math.round(value + (above[index] - value) * strength).toString(16).padStart(2, '0')).join('')}`;
}
const isDark = (hex) => parts(hex).reduce((sum, value) => sum + value, 0) < 384;

/** For each calendar what is laid over the days of its month, with `base` under both, and the edge of its month's name. */
export function monthTints(colors) {
  const base = colors.panelElevated;
  const [blue, rose] = isDark(base) ? [['#4C8DFF', 0.085], ['#FF5C93', 0.08]] : [['#2F7BEA', 0.06], ['#D9336B', 0.052]];
  const tint = ([color, strength]) => ({ layer: withAlpha(color, strength), name: over(base, color, strength), edge: withAlpha(color, 0.35) });
  return { base, gregorian: tint(blue), nepali: tint(rose), both: over(over(base, ...blue), ...rose) };
}
