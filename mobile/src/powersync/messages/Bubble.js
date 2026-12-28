import React, { memo, useMemo, useRef } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { getAttachmentKind } from '@family-organizer/shared-core';
import { usePhotoUri } from '../../hooks/usePhotoUri';
import { answeredInWords, deletedInWords, MESSAGE_MARKS, messageTime, reactionsOn, receivedBy, textParts } from '../../lib/data';
import { ThingLabel } from '../things/ThingLabel';
import { heldBy, HOLD_MS } from './holding';
import { useLook } from './look';
import { isAllPictures, MessageFiles, widthOf } from './MessageFiles';
import { Face } from './people';

export const MARK_ICONS = { needs_ack: 'checkbox-outline', urgent: 'warning-outline', announcement: 'megaphone-outline' };

/** Pulled this far to the right, a message is answered, and it goes a little further. */
const REPLY_AT = 56;
const FURTHEST = 76;

/** The message another answers, over that one and over the field while it is being answered. */
export function Quote({ message, people, look, onPress, onHold }) {
  const { c, styles } = useLook();
  const photo = message.deletedAt ? null : message.attachments.find((file) => getAttachmentKind(file) === 'image');
  const uri = usePhotoUri(photo?.url ?? null);
  const color = look === 'own' ? c.onOwn : c.names[people.place(message.authorId)];
  const back = look === 'own' ? 'rgba(255,255,255,0.2)' : look === 'field' ? c.field : c.file;
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `Go to what ${people.called(message.authorId)} said` : undefined}
      disabled={!onPress}
      style={[styles.quote, { backgroundColor: back }]}
      onPress={onPress}
      onLongPress={onHold}
      delayLongPress={HOLD_MS}
    >
      <View style={[styles.quoteBar, { backgroundColor: color }]} />
      <View style={styles.quoteWords}>
        <Text style={[styles.quoteName, { color }]} numberOfLines={1}>{people.called(message.authorId)}</Text>
        <Text style={[styles.quoteText, { color: look === 'own' ? c.onOwn : c.ink }, message.deletedAt && { fontStyle: 'italic' }]} numberOfLines={2}>{answeredInWords(message)}</Text>
      </View>
      {photo ? <Image source={uri ? { uri } : null} contentFit="cover" style={styles.quotePhoto} /> : null}
    </Pressable>
  );
}

/** What stands under the last line's end: when it was sent, and on one's own whether it has been read. */
function Time({ time, status, color, isOnPhoto }) {
  const { styles } = useLook();
  return (
    <View pointerEvents="none" style={[styles.time, isOnPhoto && styles.timeOnPhoto]}>
      <Text style={[styles.timeText, { color }]}>{time}</Text>
      {status ? <Ionicons name={status.icon} accessibilityLabel={status.label} size={status.icon === 'time-outline' ? 12 : 15} color={color} /> : null}
    </View>
  );
}

/**
 * The bubble itself, as it stands in the conversation and over it while its menu is open. `width` is the most it may
 * have, and `about` the thing it is about, where it says so.
 */
export function BubbleFace({ message, isFirst, isLast, thread, people, isGroup, now, width, about = null, isElsewhere = false, isPointedOut, actions, onHold }) {
  const { c, styles } = useLook();
  const { me } = people;
  const isOwn = message.authorId === me;
  const isGone = Boolean(message.deletedAt);
  const mark = isGone ? null : MESSAGE_MARKS.find(({ importance }) => importance === message.importance);
  const isPictures = !isGone && isAllPictures(message);
  const { read } = receivedBy(message, thread);

  const time = `${message.editedAt && !isGone ? 'Edited · ' : ''}${messageTime(message.createdAt, now)}`;
  const hasTime = isLast || Boolean(message.sending) || Boolean(message.editedAt && !isGone);
  const status = !isOwn || message.sending === 'failed' ? null
    : message.sending ? { icon: 'time-outline', label: message.sending === 'later' ? 'Not sent yet' : 'Sending' }
    : read.length > 0 ? { icon: 'checkmark-done', label: thread.threadType === 'direct' ? 'Read' : `Read by ${read.map(people.called).join(', ')}` }
    : { icon: 'checkmark', label: 'Sent' };
  const ink = isOwn && !isGone ? c.onOwn : c.ink;
  const quiet = isPictures ? '#FFFFFF' : isGone ? c.soft : isOwn ? 'rgba(255,255,255,0.85)' : c.soft;
  const inner = 4;
  const hasFiles = !isGone && message.attachments.length > 0;
  const ownWidth = hasFiles ? widthOf(message, width) : null;

  return (
    <View
      style={[
        styles.bubble,
        hasFiles && { width: ownWidth },
        isGone ? styles.bubbleGone : isOwn ? styles.bubbleOwn : styles.bubbleTheirs,
        isOwn ? [!isFirst && { borderTopRightRadius: inner }, !isLast && { borderBottomRightRadius: inner }] : [!isFirst && { borderTopLeftRadius: inner }, !isLast && { borderBottomLeftRadius: inner }],
        message.sending === 'failed' && { opacity: 0.7 },
        isPointedOut && { borderWidth: 3, borderColor: '#F5C343' },
      ]}
    >
      {(isGroup && !isOwn && isFirst) || mark ? (
        <View style={styles.bubbleHead}>
          {isGroup && !isOwn && isFirst ? <Text style={[styles.author, { color: c.names[people.place(message.authorId)] }]} numberOfLines={1}>{people.called(message.authorId)}</Text> : null}
          {mark ? (
            <View style={styles.mark}>
              <Ionicons name={MARK_ICONS[mark.importance]} size={14} color={isOwn ? c.onOwn : mark.importance === 'urgent' ? c.danger : c.soft} />
              <Text style={[styles.markText, { color: isOwn ? c.onOwn : mark.importance === 'urgent' ? c.danger : c.soft }]}>{mark.sent}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      {about && !isGone ? (
        <View style={{ paddingHorizontal: 7, paddingTop: 7, paddingBottom: 1 }}>
          <ThingLabel thing={about} look={isOwn ? 'own' : 'other'} onPress={actions && (() => actions.openThing(message))} onHold={actions && !isElsewhere ? () => actions.filter(message) : onHold} />
        </View>
      ) : null}
      {message.replyTo && !isGone ? (
        <View style={{ paddingHorizontal: 7, paddingTop: 7, paddingBottom: 1 }}>
          <Quote message={message.replyTo} people={people} look={isOwn ? 'own' : 'other'} onPress={actions && !isElsewhere ? () => actions.goTo(message.replyTo.id) : undefined} onHold={onHold} />
        </View>
      ) : null}
      {hasFiles ? (
        <MessageFiles files={message.attachments} hasWords={Boolean(message.body)} isOwn={isOwn} width={ownWidth} onOpenPhotos={actions?.openPhotos} onOpenFile={actions?.openFile} onHold={onHold} />
      ) : null}
      {isGone || message.body ? (
        <View style={styles.words}>
          <Text {...heldBy(onHold)} style={[styles.said, { color: isGone ? c.soft : ink }, isGone && { fontStyle: 'italic' }]}>
            {isGone
              ? deletedInWords(message, people.names, me)
              : textParts(message.body).map(({ text, href }, index) =>
                  href ? (
                    <Text key={index} accessibilityRole="link" style={styles.link} onPress={() => void Linking.openURL(href).catch(() => undefined)} onLongPress={onHold}>{text}</Text>
                  ) : (
                    text
                  )
                )}
            {hasTime ? <Text style={styles.timeRoom}>{`\u00a0\u00a0${time.replace(/ /g, '\u00a0')}${status ? '\u00a0\u00a0\u00a0\u00a0\u00a0' : ''}`}</Text> : null}
          </Text>
        </View>
      ) : hasTime && !isPictures ? (
        <View style={{ height: 18 }} />
      ) : null}
      {hasTime ? <Time time={time} status={status} color={quiet} isOnPhoto={isPictures} /> : null}
    </View>
  );
}

/** What a message has been given, on its lower edge. */
export function Reactions({ message, people, isStill, onPress }) {
  const { styles } = useLook();
  const reactions = reactionsOn(message, people.me);
  if (reactions.length === 0) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Reactions: ${reactions.map(({ emoji, by }) => `${emoji} ${by.map(people.called).join(', ')}`).join('; ')}`}
      hitSlop={6}
      style={[styles.reactions, message.authorId === people.me ? { right: 10 } : { left: 10 }, isStill && styles.reactionsStill]}
      onPress={onPress}
    >
      {reactions.map(({ emoji, by, isMine }) => (
        <View key={emoji} style={[styles.reaction, isMine && styles.reactionMine]}>
          <Text style={styles.reactionEmoji}>{emoji}</Text>
          {by.length > 1 ? <Text style={styles.reactionCount}>{by.length}</Text> : null}
        </View>
      ))}
    </Pressable>
  );
}

/** Pulls a message to the right to answer it, as far as it is `can` be answered. */
function useReplyPull(can, onReply) {
  const across = useSharedValue(0);
  const latest = useRef(onReply);
  latest.current = onReply;
  const gesture = useMemo(() => {
    let hasTold = false;
    return Gesture.Pan()
      .runOnJS(true)
      .enabled(can)
      // Up and down is the conversation's, and so is the smallest move across.
      .activeOffsetX(14)
      .failOffsetY([-12, 12])
      .onStart(() => {
        hasTold = false;
      })
      .onUpdate(({ translationX }) => {
        across.value = Math.max(0, Math.min(FURTHEST, translationX));
        if (hasTold || translationX < REPLY_AT) return;
        hasTold = true;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      })
      .onEnd(({ translationX }) => {
        across.value = withTiming(0, { duration: 160 });
        if (translationX >= REPLY_AT) latest.current();
      });
  }, [across, can]);
  const place = useAnimatedStyle(() => ({ transform: [{ translateX: across.value }] }));
  const hint = useAnimatedStyle(() => ({ opacity: Math.min(1, across.value / REPLY_AT) }));
  return { gesture, place, hint };
}

/**
 * One message with everything around its bubble. Held, it opens what can be done with it; pulled to the right, it is
 * answered. `canWrite` is `false` for a parent only looking in. One that `isElsewhere` is not in its conversation, and
 * does nothing but lead there.
 */
export const Bubble = memo(function Bubble(props) {
  const { message, isFirst, isLast, thread, people, isGroup, width, canWrite, frozen, isElsewhere = false, actions } = props;
  const { c, styles } = useLook();
  const { me } = people;
  const place = useRef(null);
  const isOwn = message.authorId === me;
  const isSettled = !message.sending;
  const { acknowledged, awaited } = receivedBy(message, thread);
  const asked = isSettled ? acknowledged.length + awaited.length : 0;
  const hasReactions = !message.deletedAt && message.reactions.length > 0;
  const { gesture, place: pulled, hint } = useReplyPull(canWrite && isSettled && !message.deletedAt, () => actions.reply(message));

  const hold = () => {
    if (!isSettled) return;
    if (isElsewhere) {
      actions.show(message);
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    place.current?.measureInWindow((x, y, wide, high) => actions.openMenu({ message, isFirst, isLast, place: { x, y, width: wide, height: high } }));
  };

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View testID={`message-${message.id}`} style={[styles.line, isOwn && styles.lineOwn, { marginTop: isFirst ? 12 : 3, marginBottom: hasReactions && asked === 0 ? 17 : 0 }, pulled]}>
        <Animated.View pointerEvents="none" style={[styles.replyHint, hint]}>
          <Ionicons name="arrow-undo" size={20} color={c.soft} />
        </Animated.View>
        {isGroup && !isOwn ? <View style={{ width: 28 }}>{isLast ? <Face id={message.authorId} people={people} size={28} /> : null}</View> : null}
        <View style={{ maxWidth: width, alignItems: isOwn ? 'flex-end' : 'flex-start' }}>
          {/* It is not one thing to a screen reader: what is in it is read, and has the same menu. */}
          <Pressable ref={place} accessible={false} testID={`bubble-${message.id}`} delayLongPress={HOLD_MS} onPress={isElsewhere && isSettled ? () => actions.show(message) : undefined} onLongPress={hold}>
            <BubbleFace {...props} onHold={hold} />
          </Pressable>

          {asked > 0 ? (
            <View style={[styles.under, isOwn && { justifyContent: 'flex-end' }]}>
              {awaited.includes(me) && canWrite ? (
                <Pressable accessibilityRole="button" accessibilityState={{ disabled: frozen }} disabled={frozen} style={[styles.acknowledge, frozen && styles.faint]} onPress={() => actions.acknowledge(message)}>
                  <Ionicons name="checkmark" size={16} color={c.onOwn} />
                  <Text style={styles.acknowledgeText}>Acknowledge</Text>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" hitSlop={8} onPress={() => actions.details(message)}>
                <Text style={styles.underText}>{`${acknowledged.includes(me) ? 'You acknowledged · ' : ''}${acknowledged.length} of ${asked} acknowledged`}</Text>
              </Pressable>
            </View>
          ) : null}

          {message.sending === 'failed' ? (
            <View style={[styles.under, { justifyContent: 'flex-end' }]}>
              <View style={styles.mark}>
                <Ionicons name="alert-circle" size={15} color={c.danger} />
                <Text style={styles.failedText}>Not sent</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityState={{ disabled: frozen }} disabled={frozen} hitSlop={10} onPress={() => actions.tryAgain(message)}>
                <Text style={[styles.failedText, styles.link]}>Try again</Text>
              </Pressable>
              <Pressable accessibilityRole="button" hitSlop={10} onPress={() => actions.discard(message)}>
                <Text style={[styles.failedText, styles.link]}>Delete</Text>
              </Pressable>
            </View>
          ) : message.sending === 'later' ? (
            <View style={[styles.under, { justifyContent: 'flex-end' }]}>
              <Ionicons name="cloud-offline-outline" size={15} color={c.soft} />
              <Text style={[styles.underText, { flexShrink: 1 }]}>Not sent yet. It sends when you’re back online.</Text>
              <Pressable accessibilityRole="button" hitSlop={10} onPress={() => actions.discard(message)}>
                <Text style={[styles.underText, styles.link, { color: c.ink }]}>Delete</Text>
              </Pressable>
            </View>
          ) : null}

          {hasReactions ? <Reactions message={message} people={people} isStill={asked > 0} onPress={() => actions.details(message)} /> : null}
        </View>
      </Animated.View>
    </GestureDetector>
  );
});
