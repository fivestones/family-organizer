import { createContext, useContext, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, shadows, spacing, withAlpha } from '../../theme/tokens';

/** Which of the theme's colors the sheets and their fields are in. They are used on other pages too. */
export const AccentContext = createContext('accentFinance');

/** The Finance tab's colors and styles, those of the old one. */
export function useLook() {
  const { colors, themeName } = useAppTheme();
  const accent = colors[useContext(AccentContext)];
  const isDark = themeName === 'dark';
  return useMemo(() => ({ accent, colors, styles: createStyles(colors, isDark, accent) }), [accent, colors, isDark]);
}

function createStyles(colors, isDark, accent) {
  // On the darkest theme what is chosen is white, as it is on the rest of it.
  const chosen = isDark ? colors.canvasText : withAlpha(accent, 0.1);
  const onChosen = isDark ? colors.canvasStrong : accent;
  return StyleSheet.create({
    fills: { flex: 1 },
    scroll: { flex: 1 },
    scrollContent: { paddingBottom: spacing.xl, gap: spacing.md },

    hero: {
      backgroundColor: isDark ? colors.surfaceMuted : withAlpha(accent, 0.1),
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: withAlpha(accent, isDark ? 0.26 : 0.22),
      padding: spacing.lg,
      gap: spacing.md,
      ...(isDark ? {} : shadows.card),
    },
    heroEyebrow: { color: accent, fontWeight: '700', fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5 },
    heroTitle: { marginTop: 2, color: colors.ink, fontWeight: '800', fontSize: 24, lineHeight: 30 },
    heroSub: { color: colors.inkMuted, lineHeight: 18, marginTop: 4 },
    heroBalances: { color: colors.ink, fontSize: 15, fontWeight: '700', lineHeight: 21, marginTop: 8 },
    heroTotal: { color: colors.inkMuted, fontSize: 13, lineHeight: 18, marginTop: 2 },
    heroBadge: {
      alignSelf: 'flex-start',
      borderRadius: radii.pill,
      backgroundColor: isDark ? colors.canvasText : colors.panelElevated,
      borderWidth: 1,
      borderColor: isDark ? colors.canvasText : withAlpha(accent, 0.22),
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    heroBadgeText: { color: onChosen, fontWeight: '700', fontSize: 12 },

    panel: {
      backgroundColor: isDark ? colors.panel : colors.panelElevated,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.line,
      padding: spacing.lg,
      gap: spacing.md,
      ...(isDark ? {} : shadows.card),
    },
    panelTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
    panelTitle: { color: colors.ink, fontWeight: '800', fontSize: 18 },
    panelMeta: { flexShrink: 1, color: colors.inkMuted, fontSize: 12, lineHeight: 16, textAlign: 'right' },
    text: { color: colors.inkMuted, lineHeight: 20 },
    hint: { color: colors.inkMuted, lineHeight: 18, fontSize: 12 },
    warning: { color: colors.warning, lineHeight: 18, fontSize: 13, fontWeight: '600' },
    error: { color: colors.danger, lineHeight: 20, fontWeight: '600' },

    chips: { flexDirection: 'row', gap: spacing.sm, paddingRight: spacing.md },
    chipsWrapped: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    chip: {
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panel,
      borderRadius: radii.pill,
      paddingHorizontal: 12,
      paddingVertical: 8,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    chipChosen: { borderColor: isDark ? colors.canvasText : withAlpha(accent, 0.3), backgroundColor: chosen },
    chipText: { color: colors.ink, fontWeight: '700' },
    chipMeta: { color: colors.inkMuted, fontSize: 11, fontWeight: '700' },
    chipTextChosen: { color: onChosen },

    card: { borderWidth: 1, borderColor: colors.line, borderRadius: radii.md, backgroundColor: colors.panel, padding: spacing.md, gap: 6 },
    cards: { gap: spacing.sm },
    cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    cardAmount: { color: colors.ink, fontWeight: '800', fontSize: 16 },
    cardTitle: { flex: 1, color: colors.ink, fontWeight: '800', fontSize: 16 },
    scopeTitle: { color: colors.ink, fontWeight: '800', fontSize: 15 },
    scopeMeta: { color: colors.inkMuted, lineHeight: 18, fontSize: 12, fontWeight: '600' },

    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    action: {
      flexGrow: 1,
      minWidth: 136,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radii.md,
      backgroundColor: colors.panel,
      paddingHorizontal: 12,
      paddingVertical: 11,
      alignItems: 'center',
      justifyContent: 'center',
    },
    actionPrimary: { backgroundColor: isDark ? colors.canvasText : withAlpha(accent, 0.18), borderColor: isDark ? colors.canvasText : withAlpha(accent, 0.34) },
    actionLocked: { backgroundColor: withAlpha(colors.locked, 0.18), borderColor: withAlpha(colors.locked, 0.34) },
    actionText: { color: accent, fontWeight: '800', fontSize: 13 },
    actionTextPrimary: { color: onChosen },
    actionTextLocked: { color: colors.inkMuted },

    pill: { borderRadius: radii.pill, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 4 },
    pillText: { fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },
    allowanceAmount: { color: colors.ink, fontWeight: '700', fontSize: 15 },
    allowanceTotal: { color: accent, fontWeight: '700', lineHeight: 18, fontSize: 12 },

    sections: { gap: spacing.md },
    sectionTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
    sectionMeta: { color: colors.inkMuted, fontSize: 12, fontWeight: '700' },
    empty: { color: colors.inkMuted, fontStyle: 'italic' },
    envelope: { borderWidth: 1, borderColor: colors.line, borderRadius: radii.md, backgroundColor: colors.panelElevated, padding: spacing.md, gap: 6 },
    envelopeTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    envelopeText: { color: colors.inkMuted, lineHeight: 17, marginTop: 2 },
    envelopeHeld: { color: colors.ink, fontWeight: '700', lineHeight: 18 },
    envelopeGoal: { color: colors.inkMuted, fontSize: 12, fontWeight: '700' },
    goalTrack: { height: 6, borderRadius: radii.pill, overflow: 'hidden', backgroundColor: withAlpha(colors.locked, 0.28) },
    goalReached: { height: 6, borderRadius: radii.pill, backgroundColor: accent },
    waiting: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    waitingText: { color: colors.warning, fontWeight: '700' },
    answers: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.xs },
    answer: { minWidth: 92, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panelElevated, paddingHorizontal: 18 },
    answerStrong: { backgroundColor: accent, borderColor: accent },
    answerDanger: { backgroundColor: colors.danger, borderColor: colors.danger },
    answerText: { color: colors.ink, fontWeight: '800', fontSize: 14 },
    answerTextStrong: { color: colors.onAccent },

    entry: { borderWidth: 1, borderColor: colors.line, borderRadius: radii.md, backgroundColor: colors.panel, padding: spacing.md, gap: 4 },
    entryTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
    entryTitle: { flex: 1, color: colors.ink, fontWeight: '800', fontSize: 14 },
    entryAfter: { fontVariant: ['tabular-nums'] },
    entryAmount: { color: colors.ink, fontWeight: '800', fontSize: 14 },
    positive: { color: colors.success },
    negative: { color: colors.danger },
    older: { alignSelf: 'center', paddingHorizontal: 18, paddingVertical: 10 },
    olderText: { color: accent, fontWeight: '800', fontSize: 14 },

    // The sheets.
    sheetTop: { gap: 4 },
    sheetRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    sheetSide: { minWidth: 84, minHeight: 40, justifyContent: 'center' },
    sheetEnd: { alignItems: 'flex-end' },
    sheetTitle: { flex: 1, textAlign: 'center', color: colors.ink, fontWeight: '800', fontSize: 18 },
    sheetStatus: { textAlign: 'center', color: colors.inkMuted, fontSize: 13, lineHeight: 18 },
    cancel: { color: colors.inkMuted, fontSize: 16, fontWeight: '700' },
    submit: { minHeight: 38, justifyContent: 'center', borderRadius: radii.pill, backgroundColor: accent, paddingHorizontal: 18 },
    submitDanger: { backgroundColor: colors.danger },
    submitText: { color: colors.onAccent, fontWeight: '800', fontSize: 15 },
    faint: { opacity: 0.45 },
    field: { gap: 6 },
    label: { color: colors.inkMuted, fontWeight: '800', fontSize: 12, letterSpacing: 0.35, textTransform: 'uppercase' },
    labelRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
    whose: { color: colors.ink, fontWeight: '700', fontSize: 13, marginTop: 4 },
    input: {
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 11,
      color: colors.ink,
      fontSize: 15,
      minHeight: 46,
    },
    inputAmount: { fontSize: 22, fontWeight: '700' },
    inputLong: { minHeight: 76, paddingTop: 10 },
    switchRow: {
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radii.md,
      backgroundColor: colors.panel,
      padding: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    switchTitle: { color: colors.ink, fontWeight: '800', fontSize: 14 },
    option: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panelElevated, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, gap: 2 },
    optionText: { color: colors.ink, fontWeight: '700', fontSize: 14 },
    optionMeta: { color: colors.inkMuted, fontSize: 12, lineHeight: 16 },
  });
}
