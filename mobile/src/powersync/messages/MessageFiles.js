import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { getAttachmentKind } from '@family-organizer/shared-core';
import { usePhotoUri } from '../../hooks/usePhotoUri';
import { fileSize, playingTime } from '../../lib/data';
import { heldBy, HOLD_MS } from './holding';
import { useLook } from './look';
import { Recording } from './Recording';

// What a message carries, in its bubble: photos and videos edge to edge, a recording to play where it is, and any other
// file to open.

/** A photo is as wide as its bubble may be, unless that makes it taller than this. */
const MOST_TALL = 340;
const LEAST_WIDE = 120;
/** One with words under it is wide enough for them to be read. */
const LEAST_WIDE_OVER_WORDS = 210;
const GAP = 2;

const isPhoto = (file) => getAttachmentKind(file) === 'image';
/** Whether a message is all pictures, with nothing under them for its time to stand on. */
export const isAllPictures = ({ body, attachments }) => !body && attachments.length > 0 && attachments.every((file) => ['image', 'video'].includes(getAttachmentKind(file)));

function sizeAlone({ width, height }, most, hasWords) {
  const least = Math.min(most, hasWords ? LEAST_WIDE_OVER_WORDS : LEAST_WIDE);
  if (!width || !height) return { width: most, height: most };
  const fits = Math.max(least, Math.min(most, Math.round((MOST_TALL * width) / height)));
  return { width: fits, height: Math.min(MOST_TALL, Math.round((fits * height) / width)) };
}

/** How wide a bubble with files in it is, of the `most` it may be: as its one photo, so that words under it stay under it. */
export function widthOf({ body, attachments: [first, ...more] }, most) {
  return first && more.length === 0 && isPhoto(first) ? sizeAlone(first, most, Boolean(body)).width : most;
}

function Picture({ url, blurhash, width, height }) {
  const uri = usePhotoUri(url);
  return <Image source={uri ? { uri } : null} placeholder={blurhash ? { blurhash } : undefined} contentFit="cover" transition={120} style={{ width, height, backgroundColor: 'rgba(0,0,0,0.06)' }} />;
}

/** One is shown whole, and more are squares, the first of three over the other two. Past four, the last says how many more. */
function Photos({ files, width, hasWords, onOpen, onHold }) {
  const { styles } = useLook();
  const shown = files.slice(0, 4);
  // A hair less than half, or rounding would put the second under the first.
  const half = Math.floor((width - GAP) / 2);
  const sizeOf = (file, index) => {
    if (files.length > 1) return shown.length === 3 && index === 0 ? { width, height: half } : { width: half, height: half };
    return sizeAlone(file, width, hasWords);
  };
  const more = files.length - shown.length;
  return (
    <View style={files.length > 1 ? { width, flexDirection: 'row', flexWrap: 'wrap', gap: GAP } : null}>
      {shown.map((file, index) => (
        <Pressable key={file.id} accessibilityRole="button" accessibilityLabel={`Open ${file.name}`} onPress={() => onOpen(files, index)} onLongPress={onHold} delayLongPress={HOLD_MS} {...heldBy(onHold)}>
          <Picture url={file.url} blurhash={file.blurhash} {...sizeOf(file, index)} />
          {more > 0 && index === shown.length - 1 ? (
            <View style={[styles.onMiddle, { backgroundColor: 'rgba(0,0,0,0.5)' }]}>
              <Text style={{ color: '#FFFFFF', fontSize: 24, fontWeight: '600' }}>{`+${more}`}</Text>
            </View>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

function Video({ file, width, onOpen, onHold }) {
  const { styles } = useLook();
  const height = Math.round((width * 9) / 16);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Play ${file.name}`} style={{ width, height, backgroundColor: '#1B1B1B' }} onPress={() => onOpen(file)} onLongPress={onHold} delayLongPress={HOLD_MS} {...heldBy(onHold)}>
      {file.thumbnailUrl ? <Picture url={file.thumbnailUrl} width={width} height={height} /> : null}
      <View style={styles.onMiddle}>
        <View style={styles.playOver}><Ionicons name="play" size={26} color="#FFFFFF" style={{ marginLeft: 4 }} /></View>
      </View>
      {file.durationSec ? <Text style={[styles.timeText, { position: 'absolute', left: 10, bottom: 9, color: '#FFFFFF' }]}>{playingTime(file.durationSec)}</Text> : null}
    </Pressable>
  );
}

/** Documents, and whatever else there is no way to show. */
function OtherFile({ file, isOwn, width, onOpen, onHold }) {
  const { c, styles } = useLook();
  const ending = file.name.includes('.') ? file.name.split('.').pop() : getAttachmentKind(file);
  const ink = isOwn ? c.onOwn : c.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${file.name}`} style={[styles.file, { width }]} onPress={() => onOpen(file)} onLongPress={onHold} delayLongPress={HOLD_MS} {...heldBy(onHold)}>
      <View style={[styles.paper, { backgroundColor: isOwn ? 'rgba(255,255,255,0.92)' : c.file }]}>
        <Text style={[styles.paperText, { color: isOwn ? c.own : c.soft }]}>{ending.slice(0, 4).toUpperCase()}</Text>
      </View>
      <View style={styles.fills}>
        <Text style={{ color: ink, fontSize: 15, fontWeight: '500' }} numberOfLines={1}>{file.name}</Text>
        {file.sizeBytes ? <Text style={{ color: ink, opacity: 0.75, fontSize: 13 }}>{fileSize(file.sizeBytes)}</Text> : null}
      </View>
    </Pressable>
  );
}

/** `width` is what a bubble has. `onOpenPhotos` is given the photos and which was pressed, and `onOpenFile` any other file. */
export function MessageFiles({ files, hasWords, isOwn, width, onOpenPhotos, onOpenFile, onHold }) {
  const photos = files.filter(isPhoto);
  return (
    <>
      {photos.length > 0 ? <Photos files={photos} width={width} hasWords={hasWords} onOpen={onOpenPhotos} onHold={onHold} /> : null}
      {files.map((file) => {
        const kind = getAttachmentKind(file);
        if (kind === 'image') return null;
        if (kind === 'audio') return <Recording key={file.id} file={file} isOwn={isOwn} width={width} onHold={onHold} />;
        const Shown = kind === 'video' ? Video : OtherFile;
        return <Shown key={file.id} file={file} isOwn={isOwn} width={width} onOpen={onOpenFile} onHold={onHold} />;
      })}
    </>
  );
}
