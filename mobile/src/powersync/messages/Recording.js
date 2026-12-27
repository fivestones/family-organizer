import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { usePresignedUrl } from '../../hooks/usePresignedUrl';
import { loudness, playingTime } from '../../lib/data';
import { useLook } from './look';
import { HOLD_MS } from './holding';

const BARS = 30;
const LOOK_AGAIN_MS = 100;
/** One that has not come by now is not going to, or is of a kind this phone cannot play. */
const GIVE_UP_MS = 15_000;

/** One recording at a time: starting one stops the other. */
let playing = null;
/** Quiets whichever is playing. */
export function stopPlaying() {
  try {
    playing?.pause();
  } catch {
    // Its message is no longer on the screen, and it went with it.
  }
  playing = null;
}

/** A recording, played where it is. Pressing its loudness goes to that place in it. Nothing is fetched until it is played. */
export function Recording({ file, isOwn, width, onHold }) {
  const { c, styles } = useLook();
  const [isWanted, setWanted] = useState(false);
  // Pressed before it had come: it plays as soon as it has.
  const isWaiting = useRef(false);
  const uri = usePresignedUrl(isWanted ? file.url : null);
  const source = useMemo(() => (uri ? { uri } : null), [uri]);
  const player = useAudioPlayer(source, { updateInterval: LOOK_AGAIN_MS });
  const status = useAudioPlayerStatus(player);
  const [barsWidth, setBarsWidth] = useState(0);
  const bars = useMemo(() => loudness(file.waveformPeaks, BARS), [file.waveformPeaks]);

  const length = status.duration > 0 ? status.duration : file.durationSec || 0;
  const at = Math.min(status.currentTime || 0, length);
  const isPlaying = Boolean(status.playing);
  const isLoading = isWanted && !isPlaying && !status.isLoaded;

  const play = async () => {
    if (playing !== player) stopPlaying();
    playing = player;
    // It was asked for, so it is heard with the phone on silent, as a video is.
    await setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
    player.play();
  };

  useEffect(() => {
    if (!source || !isWaiting.current) return;
    isWaiting.current = false;
    void play();
  }, [player, source]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!status.didJustFinish) return;
    player.pause();
    void player.seekTo(0);
  }, [player, status.didJustFinish]);

  useEffect(() => {
    if (!isLoading) return undefined;
    const timer = setTimeout(() => {
      setWanted(false);
      Alert.alert('Unable to play the recording', 'It could not be loaded, or this phone cannot play its kind of file.');
    }, GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [isLoading]);

  const toggle = () => {
    if (isPlaying) player.pause();
    else if (source) void play();
    else {
      isWaiting.current = true;
      setWanted(true);
    }
  };
  const goTo = ({ nativeEvent: { locationX } }) => {
    if (source && length > 0 && barsWidth > 0) void player.seekTo(Math.max(0, Math.min(1, locationX / barsWidth)) * length);
  };
  const ink = isOwn ? c.onOwn : c.ink;

  return (
    <View style={[styles.recording, { width }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${isPlaying ? 'Pause' : 'Play'} ${file.name}`} hitSlop={8} style={[styles.play, { backgroundColor: isOwn ? 'rgba(255,255,255,0.25)' : c.file }]} onPress={toggle} onLongPress={onHold} delayLongPress={HOLD_MS}>
        {isLoading ? <ActivityIndicator size="small" color={ink} /> : <Ionicons name={isPlaying ? 'pause' : 'play'} size={20} color={ink} style={isPlaying ? null : { marginLeft: 3 }} />}
      </Pressable>
      <View style={styles.fills}>
        <Pressable accessible={false} style={styles.bars} onLayout={({ nativeEvent }) => setBarsWidth(nativeEvent.layout.width)} onPress={goTo} onLongPress={onHold} delayLongPress={HOLD_MS}>
          {bars.map((loud, index) => (
            <View key={index} pointerEvents="none" style={[styles.bar, { height: `${Math.max(12, Math.round(loud * 100))}%`, backgroundColor: ink, opacity: length > 0 && (index + 0.5) / BARS <= at / length ? 1 : 0.35 }]} />
          ))}
        </Pressable>
        <Text style={[styles.timeText, { color: ink, opacity: 0.8, fontVariant: ['tabular-nums'] }]}>{playingTime(isPlaying || at > 0 ? at : length)}</Text>
      </View>
    </View>
  );
}
