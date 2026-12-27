import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeProvider';

// How Messages looks: as Signal does, light or dark by the theme.

const LIGHT = {
  back: '#FFFFFF',
  ink: '#1B1B1B',
  soft: '#5E5E5E',
  line: '#E9E9E9',
  theirs: '#E9E9E9',
  own: '#2C6BED',
  onOwn: '#FFFFFF',
  field: '#F0F0F0',
  pressed: '#F0F0F0',
  blue: '#2C6BED',
  tint: '#E3ECFD',
  off: '#DCDCDC',
  danger: '#C13215',
  file: '#FFFFFF',
  mine: '#C5D8FA',
  // For a name on a gray bubble, given out in the family's order so that each keeps theirs.
  names: ['#336BA3', '#C13215', '#067906', '#8F2AF4', '#067589', '#B814B8', '#866118', '#D00B4D', '#5151F6', '#3B7845'],
};

const DARK = {
  back: '#000000',
  ink: '#F6F6F6',
  soft: '#B9B9B9',
  line: '#2E2E2E',
  theirs: '#2E2E2E',
  own: '#2C6BED',
  onOwn: '#FFFFFF',
  field: '#232323',
  pressed: '#1B1B1B',
  blue: '#6191F3',
  tint: '#1B2B4D',
  off: '#3B3B3B',
  danger: '#FF7A66',
  file: '#4A4A4A',
  mine: '#2F4A7F',
  names: ['#8DB7E3', '#FF8D73', '#6CC36C', '#C6A0FF', '#5EC4D6', '#F08DF0', '#D9AE57', '#FF85AB', '#A3A3FF', '#85C692'],
};

/** What a face without a photo is colored with, under white, whichever the theme. */
export const FACE_COLORS = LIGHT.names;

/** The colors as `c`, whether it `isDark`, and the styles. */
export function useLook() {
  const { themeName } = useAppTheme();
  const isDark = themeName === 'dark';
  const c = isDark ? DARK : LIGHT;
  const styles = useMemo(() => createStyles(c), [c]);
  return { c, isDark, styles };
}

const createStyles = (c) =>
  StyleSheet.create({
    fills: { flex: 1 },
    page: { flex: 1, backgroundColor: c.back },
    columns: { flex: 1, flexDirection: 'row' },
    listColumn: { width: 340, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: c.line },
    row: { flexDirection: 'row', alignItems: 'center' },
    faint: { opacity: 0.45 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
    said: { color: c.ink, fontSize: 16, lineHeight: 21 },
    soft: { color: c.soft, fontSize: 14, lineHeight: 19 },
    note: { color: c.soft, fontSize: 14, lineHeight: 20, textAlign: 'center' },
    word: { color: c.blue, fontSize: 16, fontWeight: '600' },

    top: { minHeight: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 2 },
    topLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
    title: { flex: 1, color: c.ink, fontSize: 26, fontWeight: '700', paddingHorizontal: 8 },
    smallTitle: { flex: 1, color: c.ink, fontSize: 17, fontWeight: '600', paddingHorizontal: 4 },
    iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
    who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
    whoName: { color: c.ink, fontSize: 16, lineHeight: 20, fontWeight: '600' },
    whoLine: { color: c.soft, fontSize: 12, lineHeight: 16 },

    search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, borderRadius: 10, backgroundColor: c.field, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 10 },
    searchField: { flex: 1, color: c.ink, fontSize: 16, padding: 0 },

    section: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 },
    sectionText: { flex: 1, color: c.ink, fontSize: 15, fontWeight: '600' },
    thread: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 9 },
    threadOn: { backgroundColor: c.pressed },
    threadTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    threadName: { flexShrink: 1, color: c.ink, fontSize: 16, lineHeight: 21, fontWeight: '600' },
    threadUnread: { fontWeight: '800' },
    threadTime: { marginLeft: 'auto', color: c.soft, fontSize: 13 },
    threadBottom: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    threadSaid: { flex: 1, color: c.soft, fontSize: 14, lineHeight: 19 },
    badge: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: c.own, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
    badgeText: { color: c.onOwn, fontSize: 12, fontWeight: '700' },

    person: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16 },
    personName: { flex: 1, color: c.ink, fontSize: 16 },
    check: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: c.off, alignItems: 'center', justifyContent: 'center' },
    checkOn: { borderColor: c.own, backgroundColor: c.own },
    foot: { gap: 12, padding: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
    nameField: { minHeight: 44, borderRadius: 10, backgroundColor: c.field, color: c.ink, fontSize: 16, paddingHorizontal: 14 },
    main: { minHeight: 48, borderRadius: 24, backgroundColor: c.own, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
    mainOff: { backgroundColor: c.off },
    mainText: { color: c.onOwn, fontSize: 16, fontWeight: '600' },
    mainTextOff: { color: c.soft },

    // ---- A conversation ----
    messages: { paddingTop: 10, paddingBottom: 16 },
    day: { alignSelf: 'center', marginTop: 18, marginBottom: 6, color: c.soft, fontSize: 13, fontWeight: '600' },
    beginning: { alignItems: 'center', gap: 4, paddingHorizontal: 32, paddingTop: 32, paddingBottom: 12 },
    beginningName: { color: c.ink, fontSize: 22, fontWeight: '700', marginTop: 10, textAlign: 'center' },
    line: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12 },
    lineOwn: { flexDirection: 'row-reverse' },
    bubble: { borderRadius: 18, overflow: 'hidden', minWidth: 44 },
    bubbleOwn: { backgroundColor: c.own },
    bubbleTheirs: { backgroundColor: c.theirs },
    bubbleGone: { borderWidth: 1, borderColor: c.off, backgroundColor: 'transparent' },
    bubbleHead: { paddingHorizontal: 12, paddingTop: 7, paddingBottom: 1 },
    author: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
    mark: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    markText: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
    words: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 8 },
    link: { textDecorationLine: 'underline' },
    // The time is under the last line's end, and this much of that line is kept for it.
    timeRoom: { fontSize: 11, color: 'transparent' },
    time: { position: 'absolute', right: 12, bottom: 7, flexDirection: 'row', alignItems: 'center', gap: 3 },
    timeOnPhoto: { right: 8, bottom: 8, borderRadius: 9, backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 7, paddingVertical: 2 },
    timeText: { fontSize: 11, lineHeight: 14 },
    under: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 5 },
    acknowledge: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, borderRadius: 18, backgroundColor: c.own, paddingHorizontal: 16 },
    acknowledgeText: { color: c.onOwn, fontSize: 14, fontWeight: '600' },
    underText: { color: c.soft, fontSize: 13 },
    failedText: { color: c.danger, fontSize: 13, fontWeight: '600' },
    reactions: { position: 'absolute', bottom: -17, flexDirection: 'row', gap: 2 },
    reactionsStill: { position: 'relative', bottom: 0, marginTop: 5, alignSelf: 'flex-start' },
    reaction: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c.back, backgroundColor: c.theirs, paddingHorizontal: 6 },
    reactionMine: { backgroundColor: c.mine },
    reactionEmoji: { fontSize: 13 },
    reactionCount: { color: c.ink, fontSize: 12, fontWeight: '600' },
    replyHint: { position: 'absolute', left: -40, top: 0, bottom: 0, width: 32, alignItems: 'center', justifyContent: 'center' },

    quote: { flexDirection: 'row', alignItems: 'center', borderRadius: 10, overflow: 'hidden' },
    quoteBar: { width: 4, alignSelf: 'stretch' },
    quoteWords: { flexShrink: 1, flexGrow: 1, paddingHorizontal: 10, paddingVertical: 6 },
    quoteName: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
    quoteText: { fontSize: 14, lineHeight: 18 },
    quotePhoto: { width: 52, height: 52 },

    dots: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, borderRadius: 18, backgroundColor: c.theirs, paddingHorizontal: 14 },
    dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.soft },
    toNewest: {
      position: 'absolute',
      right: 14,
      bottom: 12,
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.back,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.off,
      shadowColor: '#000',
      shadowOpacity: 0.16,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 2 },
      elevation: 4,
    },
    lookingIn: { gap: 12, padding: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },

    // ---- Files ----
    recording: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9 },
    play: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    bars: { height: 30, flexDirection: 'row', alignItems: 'center', gap: 2 },
    bar: { flex: 1, borderRadius: 2, minHeight: 3 },
    file: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 9 },
    paper: { width: 36, height: 44, borderRadius: 6, borderTopRightRadius: 12, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 6 },
    paperText: { fontSize: 9, fontWeight: '800' },
    onMiddle: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
    playOver: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)' },

    // ---- Writing ----
    composer: { paddingHorizontal: 8, paddingTop: 6, paddingBottom: 8, gap: 8, backgroundColor: c.back },
    field: { flexDirection: 'row', alignItems: 'flex-end' },
    fieldText: { flex: 1, minHeight: 38, maxHeight: 132, borderRadius: 19, backgroundColor: c.field, color: c.ink, fontSize: 16, lineHeight: 21, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 9, marginHorizontal: 2, textAlignVertical: 'top' },
    beside: { width: 40, height: 38, alignItems: 'center', justifyContent: 'center' },
    send: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: c.own },
    sendOff: { backgroundColor: c.off },
    over: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8 },
    overText: { flex: 1, color: c.ink, fontSize: 15, fontWeight: '600' },
    marked: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, backgroundColor: c.tint, paddingLeft: 12, marginHorizontal: 8 },
    markedText: { flex: 1, color: c.ink, fontSize: 13, lineHeight: 18, paddingVertical: 8 },
    picked: { gap: 10, paddingHorizontal: 8, paddingTop: 6 },
    pickedPhoto: { width: 76, height: 76, borderRadius: 14 },
    pickedFile: { width: 128, height: 76, borderRadius: 14, backgroundColor: c.field, padding: 10, justifyContent: 'space-between' },
    leaveOut: { position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: c.back, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' },
    sources: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 8 },
    source: { alignItems: 'center', gap: 6, minWidth: 72 },
    sourceIcon: { width: 54, height: 54, borderRadius: 27, backgroundColor: c.field, alignItems: 'center', justifyContent: 'center' },
    sourceText: { color: c.ink, fontSize: 13 },
    choice: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
    choiceOn: { backgroundColor: c.tint },
    choiceName: { color: c.ink, fontSize: 16, lineHeight: 21, fontWeight: '500' },

    // ---- Over the page ----
    sheetTitle: { color: c.ink, fontSize: 18, fontWeight: '700' },
    action: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50 },
    actionText: { flex: 1, color: c.ink, fontSize: 16 },
    dim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.45)' },
    reactBar: { position: 'absolute', flexDirection: 'row', height: 54, borderRadius: 27, paddingHorizontal: 6, alignItems: 'center', backgroundColor: c.back, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 8 },
    react: { width: 43, height: 43, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    reactText: { fontSize: 27 },
    menu: { position: 'absolute', width: 236, borderRadius: 14, backgroundColor: c.back, paddingVertical: 4, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 8 },
    menuItem: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 46, paddingHorizontal: 16 },
    chip: { minHeight: 38, borderRadius: 19, backgroundColor: c.field, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
    chipOn: { backgroundColor: c.tint },
    chipText: { color: c.ink, fontSize: 15, fontWeight: '500' },
    chipTextOn: { color: c.blue, fontWeight: '700' },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  });
