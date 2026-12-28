import React, { useState } from 'react';
import { Clipboard, Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MORE_REACTIONS, QUICK_REACTIONS, reactionsOn } from '../../lib/data';
import { ANY_WAY_UP } from '../turning';
import { BubbleFace } from './Bubble';
import { useGoing } from './going';
import { useLook } from './look';

const EACH = 41;
/** With one more place at its end, for the rest of them. */
const BAR = { height: 54, width: (QUICK_REACTIONS.length + 1) * EACH + 12 };
/** The rest are under the bar, this many rows of them at once, and the last cut in half to say that there are more. */
const MORE_ROWS = 4.5;
const MENU_WIDTH = 236;
const ITEM_HEIGHT = 46;
const APART = 8;
const EDGE = 10;

/** The bar's one row of reactions, or all of them to scroll through. */
function ReactionRoom({ showsMore, children }) {
  const { styles } = useLook();
  if (!showsMore) return children;
  return (
    <ScrollView style={styles.fills} showsVerticalScrollIndicator={false}>
      <View style={styles.reactGrid}>{children}</View>
    </ScrollView>
  );
}

/**
 * What can be done with a message that is being held: it stays where it was, moved only as far as it takes to fit, with
 * the reactions over it and the rest under it. `held` is from the message itself, with the `place` it has on the screen.
 */
export function MessageMenu({ held, bubble, people, canWrite, canEdit, canDelete, canPoint, frozen, actions, onClose }) {
  const { c, styles } = useLook();
  const { width, height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const { message, place, isFirst, isLast } = held;
  const isOwn = message.authorId === people.me;
  const isGone = Boolean(message.deletedAt);
  const canReact = canWrite && !isGone && !frozen;
  const mine = new Set(reactionsOn(message, people.me).filter(({ isMine }) => isMine).map(({ emoji }) => emoji));

  const { go, modal } = useGoing(onClose);
  const [showsMore, setShowsMore] = useState(false);
  const then = (action) => () => go(() => action(message));
  const items = [
    canWrite && !isGone && { label: 'Reply', icon: 'arrow-undo-outline', onPress: then(actions.reply) },
    message.body && !isGone && { label: 'Copy text', icon: 'copy-outline', onPress: then(({ body }) => Clipboard.setString(body)) },
    canEdit && !frozen && { label: 'Edit', icon: 'pencil-outline', onPress: then(actions.edit) },
    canPoint && !frozen && { label: 'This is about…', icon: 'link-outline', onPress: then(actions.point) },
    message.about && !isGone && { label: 'Messages about the same', icon: 'filter-outline', onPress: then(actions.filter) },
    { label: 'Info', icon: 'information-circle-outline', onPress: then(actions.details) },
    canDelete && !frozen && { label: 'Delete', icon: 'trash-outline', color: c.danger, onPress: then(actions.remove) },
  ].filter(Boolean);

  const [first, last] = [top + EDGE, height - bottom - EDGE];
  const over = canReact ? BAR.height + APART : 0;
  const under = APART + items.length * ITEM_HEIGHT + 8;
  // One taller than what is left between the two is cut short.
  const shown = Math.min(place.height, Math.max(60, last - first - over - under));
  const y = Math.max(first + over, Math.min(place.y, last - under - shown));
  const reactHeight = showsMore ? MORE_ROWS * 43 + 12 : BAR.height;
  // Opened, it reaches down over the message, or up where that is all the room there is.
  const reactTop = Math.max(first, Math.min(y - over, last - reactHeight));
  const beside = (wide) => Math.max(EDGE, Math.min(isOwn ? place.x + place.width - wide : place.x, width - wide - EDGE));

  return (
    <Modal {...modal} transparent animationType="none" supportedOrientations={ANY_WAY_UP}>
      <Animated.View entering={FadeIn.duration(120)} style={styles.fills} testID="message-menu">
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={styles.dim} onPress={() => go()} />
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: place.x, top: y, width: place.width, height: shown, overflow: 'hidden', borderRadius: 18 }}>
          <BubbleFace {...bubble} message={message} isFirst={isFirst} isLast={isLast} isPointedOut={false} actions={null} about={held.about} />
        </View>
        {canReact ? (
          <Animated.View entering={ZoomIn.duration(140)} style={[styles.reactBar, { left: beside(BAR.width), top: reactTop, width: BAR.width, height: reactHeight, zIndex: 1 }, showsMore && { alignItems: 'flex-start', paddingVertical: 6 }]}>
            <ReactionRoom showsMore={showsMore}>
              {(showsMore ? [...QUICK_REACTIONS, ...MORE_REACTIONS] : QUICK_REACTIONS).map((emoji) => (
                <Pressable
                  key={emoji}
                  accessibilityRole="button"
                  accessibilityLabel={`React with ${emoji}`}
                  accessibilityState={{ selected: mine.has(emoji) }}
                  style={({ pressed }) => [styles.react, mine.has(emoji) && { backgroundColor: c.off }, pressed && { transform: [{ scale: 1.2 }] }]}
                  onPress={then((said) => actions.react(said, emoji))}
                >
                  <Text allowFontScaling={false} style={styles.reactText}>{emoji}</Text>
                </Pressable>
              ))}
              {showsMore ? null : (
                <Pressable accessibilityRole="button" accessibilityLabel="More reactions" style={({ pressed }) => [styles.react, pressed && { backgroundColor: c.pressed }]} onPress={() => setShowsMore(true)}>
                  <Ionicons name="ellipsis-horizontal" size={22} color={c.soft} />
                </Pressable>
              )}
            </ReactionRoom>
          </Animated.View>
        ) : null}
        <Animated.View entering={ZoomIn.duration(140)} style={[styles.menu, { left: beside(MENU_WIDTH), top: y + shown + APART }]}>
          {items.map(({ label, icon, color = c.ink, onPress }) => (
            <Pressable key={label} accessibilityRole="button" style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: c.pressed }]} onPress={onPress}>
              <Ionicons name={icon} size={20} color={color} />
              <Text style={[styles.actionText, { color }]}>{label}</Text>
            </Pressable>
          ))}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}
