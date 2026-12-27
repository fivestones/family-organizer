import React from 'react';
import { Clipboard, Modal, Pressable, Text, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { QUICK_REACTIONS, reactionsOn } from '../../lib/data';
import { ANY_WAY_UP } from '../turning';
import { BubbleFace } from './Bubble';
import { useGoing } from './going';
import { useLook } from './look';

const BAR = { height: 54, width: QUICK_REACTIONS.length * 43 + 12 };
const MENU_WIDTH = 236;
const ITEM_HEIGHT = 46;
const APART = 8;
const EDGE = 10;

/**
 * What can be done with a message that is being held: it stays where it was, moved only as far as it takes to fit, with
 * the reactions over it and the rest under it. `held` is from the message itself, with the `place` it has on the screen.
 */
export function MessageMenu({ held, bubble, people, canWrite, canEdit, canDelete, frozen, actions, onClose }) {
  const { c, styles } = useLook();
  const { width, height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const { message, place, isFirst, isLast } = held;
  const isOwn = message.authorId === people.me;
  const isGone = Boolean(message.deletedAt);
  const canReact = canWrite && !isGone && !frozen;
  const mine = new Set(reactionsOn(message, people.me).filter(({ isMine }) => isMine).map(({ emoji }) => emoji));

  const { go, modal } = useGoing(onClose);
  const then = (action) => () => go(() => action(message));
  const items = [
    canWrite && !isGone && { label: 'Reply', icon: 'arrow-undo-outline', onPress: then(actions.reply) },
    message.body && !isGone && { label: 'Copy text', icon: 'copy-outline', onPress: then(({ body }) => Clipboard.setString(body)) },
    canEdit && !frozen && { label: 'Edit', icon: 'pencil-outline', onPress: then(actions.edit) },
    { label: 'Info', icon: 'information-circle-outline', onPress: then(actions.details) },
    canDelete && !frozen && { label: 'Delete', icon: 'trash-outline', color: c.danger, onPress: then(actions.remove) },
  ].filter(Boolean);

  const [first, last] = [top + EDGE, height - bottom - EDGE];
  const over = canReact ? BAR.height + APART : 0;
  const under = APART + items.length * ITEM_HEIGHT + 8;
  // One taller than what is left between the two is cut short.
  const shown = Math.min(place.height, Math.max(60, last - first - over - under));
  const y = Math.max(first + over, Math.min(place.y, last - under - shown));
  const beside = (wide) => Math.max(EDGE, Math.min(isOwn ? place.x + place.width - wide : place.x, width - wide - EDGE));

  return (
    <Modal {...modal} transparent animationType="none" supportedOrientations={ANY_WAY_UP}>
      <Animated.View entering={FadeIn.duration(120)} style={styles.fills} testID="message-menu">
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={styles.dim} onPress={() => go()} />
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: place.x, top: y, width: place.width, height: shown, overflow: 'hidden', borderRadius: 18 }}>
          <BubbleFace {...bubble} message={message} isFirst={isFirst} isLast={isLast} isPointedOut={false} actions={null} />
        </View>
        {canReact ? (
          <Animated.View entering={ZoomIn.duration(140)} style={[styles.reactBar, { left: beside(BAR.width), top: y - over, width: BAR.width }]}>
            {QUICK_REACTIONS.map((emoji) => (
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
