import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { getRecordingPermissionsAsync, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { LONGEST_VOICE_MS, loudness, playingTime, SHORTEST_VOICE_MS, slidTo, VOICE_NAME, VOICE_STEPS } from '../../lib/data';
import { createRecordedAudioAttachment } from '../../lib/attachments';
import { useLook } from './look';
import { stopPlaying } from './Recording';

/** One voice needs no more than this, and it is heard as it comes in. */
const VOICE = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64_000, isMeteringEnabled: true };
const LISTEN_MS = 100;
const HINT_MS = 3000;
/** Decibels under full loudness, as a share of it. */
const shareOf = (decibels) => Number((10 ** (Math.min(0, decibels ?? -160) / 20)).toFixed(4));

const feel = (style) => void Haptics.impactAsync(style).catch(() => undefined);
const goQuiet = () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);

/**
 * Records a voice message. `onRecorded` is given it, and whether it is to go now: one that ended by itself, when the app
 * was left or it was as long as it may be, is for its speaker to send.
 */
export function useVoice(onRecorded) {
  const recorder = useAudioRecorder(VOICE);
  // `held` while a finger is on the microphone, and `locked` once it goes on without one.
  const [phase, setPhase] = useState(null);
  const [seconds, setSeconds] = useState(0);
  const [hasHint, setHint] = useState(false);
  /** The one being recorded: since when, and how loud it has been. */
  const run = useRef(null);
  const settled = useRef(Promise.resolve());

  async function begin(how) {
    if (run.current) return;
    const mine = { since: null, levels: [] };
    run.current = mine;
    setSeconds(0);
    setHint(false);
    setPhase(how);
    feel(Haptics.ImpactFeedbackStyle.Light);
    try {
      await settled.current;
      if (!(await getRecordingPermissionsAsync()).granted) {
        const { granted } = await requestRecordingPermissionsAsync();
        // The finger is on the phone's question by now, and not on the microphone.
        if (run.current === mine) drop();
        if (granted) setHint(true);
        else Alert.alert('The microphone is off', 'To record voice messages, allow this app the microphone in the phone’s Settings.');
        return;
      }
      stopPlaying();
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      // It was let go before it could begin.
      if (run.current !== mine) return void goQuiet();
      recorder.record();
      mine.since = Date.now();
    } catch (problem) {
      if (run.current === mine) drop();
      Alert.alert('Unable to record', problem?.message || 'Please try again.');
    }
  }

  /** Ends it, and answers with what was recorded, if it was long enough to be anything. */
  async function end() {
    const mine = run.current;
    run.current = null;
    setPhase(null);
    if (!mine?.since) return null;
    const durationMillis = Date.now() - mine.since;
    const stopping = recorder.stop().then(goQuiet, goQuiet);
    settled.current = stopping;
    await stopping;
    if (durationMillis < SHORTEST_VOICE_MS || !recorder.uri) return null;
    return { ...createRecordedAudioAttachment({ uri: recorder.uri, durationMillis, name: `${VOICE_NAME}.m4a` }), waveformPeaks: loudness(mine.levels, VOICE_STEPS) };
  }
  const drop = () => void end();
  async function finish(isToSend) {
    if (!run.current) return;
    const recording = await end();
    if (recording) onRecorded(recording, isToSend);
    else setHint(true);
  }

  const latest = useRef(null);
  latest.current = { finish, drop };
  useEffect(() => {
    if (!phase) return undefined;
    const timer = setInterval(() => {
      const mine = run.current;
      if (!mine?.since) return;
      mine.levels.push(shareOf(recorder.getStatus().metering));
      const lasted = Date.now() - mine.since;
      setSeconds(Math.floor(lasted / 1000));
      if (lasted >= LONGEST_VOICE_MS) void latest.current.finish(false);
    }, LISTEN_MS);
    const front = AppState.addEventListener('change', (state) => {
      if (state === 'background') void latest.current.finish(false);
    });
    return () => {
      clearInterval(timer);
      front.remove();
    };
  }, [phase, recorder]);
  useEffect(() => {
    if (!hasHint) return undefined;
    const timer = setTimeout(() => setHint(false), HINT_MS);
    return () => clearTimeout(timer);
  }, [hasHint]);
  // The page was left.
  useEffect(() => () => {
    if (run.current) void goQuiet();
    run.current = null;
  }, []);

  return {
    phase,
    seconds,
    hasHint,
    begin,
    lock: () => {
      feel(Haptics.ImpactFeedbackStyle.Medium);
      setPhase('locked');
    },
    cancel: () => {
      feel(Haptics.ImpactFeedbackStyle.Medium);
      drop();
    },
    send: () => finish(true),
  };
}

/** The microphone. Held, it records; let go, it sends; slid left, it throws away; slid up, it goes on by itself. */
export function Microphone({ voice, onSlide }) {
  const { c, styles } = useLook();
  const from = useRef(null);
  const isHeld = voice.phase === 'held';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Record a voice message"
      accessibilityHint="Hold to record, and let go to send"
      // Nothing can be held with a screen reader on: it records until it is sent.
      onAccessibilityTap={() => void voice.begin('locked')}
      hitSlop={6}
      pressRetentionOffset={2000}
      style={styles.beside}
      onPressIn={({ nativeEvent }) => {
        from.current = nativeEvent;
        void voice.begin('held');
      }}
      onTouchMove={({ nativeEvent }) => {
        if (!from.current) return;
        const across = nativeEvent.pageX - from.current.pageX;
        const to = slidTo(across, nativeEvent.pageY - from.current.pageY);
        onSlide(to ? 0 : Math.min(0, across));
        if (!to) return;
        from.current = null;
        if (to === 'lock') voice.lock();
        else voice.cancel();
      }}
      onPressOut={() => {
        if (!from.current) return;
        from.current = null;
        onSlide(0);
        void voice.send();
      }}
    >
      {isHeld ? (
        <View pointerEvents="none" style={styles.lockHint}>
          <Ionicons name="lock-closed" size={16} color={c.soft} />
          <Ionicons name="chevron-up" size={16} color={c.soft} />
        </View>
      ) : null}
      <View style={[styles.send, isHeld ? styles.micHeld : styles.mic]}>
        <Ionicons name={isHeld ? 'mic' : 'mic-outline'} size={isHeld ? 26 : 23} color={isHeld ? c.onOwn : c.ink} />
      </View>
    </Pressable>
  );
}

/** Lies over the field while something is recorded. */
export function VoiceBar({ voice, slide }) {
  const { c, styles } = useLook();
  return (
    <View style={styles.voice} testID="voice-bar">
      <View style={styles.voiceDot} />
      <Text accessibilityLabel={`Recording, ${playingTime(voice.seconds)}`} style={styles.voiceTime}>{playingTime(voice.seconds)}</Text>
      {voice.phase === 'held' ? (
        <View style={[styles.row, styles.fills, { justifyContent: 'center', gap: 4, opacity: Math.max(0.2, 1 + slide / 90), transform: [{ translateX: slide }] }]}>
          <Ionicons name="chevron-back" size={16} color={c.soft} />
          <Text style={styles.soft}>Slide to cancel</Text>
        </View>
      ) : (
        <View style={[styles.fills, { alignItems: 'flex-end' }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel the recording" hitSlop={12} style={{ paddingHorizontal: 12 }} onPress={voice.cancel}>
            <Text style={[styles.word, { color: c.danger }]}>Cancel</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
