import React, { useEffect, useRef, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { MESSAGE_MARKS, newId, pointerAt } from '../../lib/data';
import { captureCameraImage, captureCameraVideo, pickAttachmentDocuments, pickLibraryMedia } from '../../lib/attachments';
import { iconOf, ThingLabel } from '../things/ThingLabel';
import { MARK_ICONS, Quote } from './Bubble';
import { useLook } from './look';
import { Microphone, useVoice, VoiceBar } from './Voice';

const nothing = () => undefined;

const SOURCES = [
  { label: 'Photos', icon: 'images-outline', pick: pickLibraryMedia, failure: 'Unable to open your photos' },
  { label: 'Camera', icon: 'camera-outline', pick: captureCameraImage, failure: 'Unable to take a photo' },
  { label: 'Video', icon: 'videocam-outline', pick: captureCameraVideo, failure: 'Unable to record a video' },
  { label: 'File', icon: 'document-outline', pick: pickAttachmentDocuments, failure: 'Unable to add the file' },
];

/**
 * Where a message is written, and where one is changed: `editing` has its words in the field in place of what was being
 * written, which waits. Its owner keeps the `text`, which can be written in once it `isReady`.
 *
 * `pointing` is what the message is about: the `thing`, or those `offered` where there is none, and `onPoint`, `onOpen`
 * and `onPick`. `to` is drawn over the field for whoever it goes to, and nothing is sent until it `isToSomeone`.
 * `answering` is the message being answered. `onSaveEdit` answers whether it was saved, and `onSend` may, where the
 * message has to wait for something first.
 */
export function Composer({
  people,
  isParent,
  frozen,
  text: body,
  isReady,
  onText,
  pointing = null,
  to = null,
  isToSomeone = true,
  label = 'Message',
  answering = null,
  onStopAnswering = nothing,
  editing = null,
  onStopEditing = nothing,
  onSaveEdit,
  onSend,
  onComposing = nothing,
}) {
  const { c, isDark, styles } = useLook();
  const [reworded, setReworded] = useState('');
  const [isSaving, setSaving] = useState(false);
  const [files, setFiles] = useState([]);
  const [importance, setImportance] = useState('normal');
  // What is open under the field: where files come from, or what can be said of a message.
  const [open, setOpen] = useState(null);
  const [slide, setSlide] = useState(0);
  const field = useRef(null);

  const text = editing ? reworded : body;
  const mark = editing ? null : MESSAGE_MARKS.find((one) => one.importance === importance);
  const canSend = !frozen && (editing ? Boolean(reworded.trim()) && !isSaving : isReady && isToSomeone && !isSaving && (Boolean(body.trim()) || files.length > 0));

  useEffect(() => {
    if (!editing) return;
    setReworded(editing.body);
    setOpen(null);
  }, [editing]);
  useEffect(() => {
    if (editing || answering) field.current?.focus();
  }, [answering, editing]);

  async function send() {
    if (!canSend) return;
    onComposing(false);
    if (editing) {
      setSaving(true);
      const isSaved = reworded.trim() === editing.body || (await onSaveEdit(editing, reworded.trim()));
      setSaving(false);
      if (isSaved) onStopEditing();
      return;
    }
    void say(body.trim(), files);
  }

  async function say(words, carried) {
    const taking = onSend({ body: words, files: carried, importance });
    if (taking) {
      setSaving(true);
      const isTaken = await taking;
      setSaving(false);
      if (!isTaken) {
        // A voice message has nowhere else to wait.
        setFiles(carried);
        return;
      }
    }
    setFiles([]);
    setImportance('normal');
    setOpen(null);
  }

  const voice = useVoice((recorded, isToSend) => {
    const file = { ...recorded, id: newId() };
    if (isToSend && isToSomeone) void say('', [file]);
    else setFiles((current) => [...current, file]);
  });
  const canSpeak = !frozen && !editing && isReady && !body.trim() && files.length === 0;

  async function add({ pick, failure }) {
    try {
      const picked = await pick();
      if (picked.length === 0) return;
      setFiles((current) => [...current, ...picked.map((file) => ({ ...file, id: newId() }))]);
      setOpen(null);
    } catch (problem) {
      Alert.alert(failure, problem?.message || 'Please try again.');
    }
  }

  const beside = (name, icon, onPress, { isOn = false, size = 24 } = {}) => (
    <Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ expanded: isOn }} hitSlop={4} style={styles.beside} onPress={onPress}>
      <Ionicons name={icon} size={size} color={isOn ? c.blue : c.ink} />
    </Pressable>
  );

  return (
    <View style={styles.composer} testID="message-composer">
      {editing ? (
        <View style={styles.over}>
          <Ionicons name="pencil" size={17} color={c.soft} />
          <Text style={styles.overText}>Edit message</Text>
          <Pressable accessibilityRole="button" hitSlop={10} onPress={onStopEditing}>
            <Text style={styles.word}>Cancel</Text>
          </Pressable>
        </View>
      ) : answering ? (
        <View style={styles.over}>
          <View style={styles.fills}><Quote message={answering} people={people} look="field" /></View>
          <Pressable accessibilityRole="button" accessibilityLabel="Stop replying" hitSlop={12} onPress={onStopAnswering}>
            <Ionicons name="close" size={22} color={c.soft} />
          </Pressable>
        </View>
      ) : null}

      {editing ? null : to}
      {editing || !pointing ? null : pointing.thing ? (
        <View style={{ marginHorizontal: 8 }}>
          <ThingLabel thing={pointing.thing} look="field" onPress={() => pointing.onOpen(pointing.thing)} onTakeOff={() => pointing.onPoint(null)} />
        </View>
      ) : pointing.offered.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.offers} testID="offered">
          <Text style={styles.soft}>About</Text>
          {pointing.offered.map((thing) => (
            <Pressable key={thing.address} accessibilityRole="button" accessibilityLabel={`About ${thing.name}`} style={({ pressed }) => [styles.offer, pressed && styles.faint]} onPress={() => pointing.onPoint(pointerAt(thing))}>
              <Ionicons name={iconOf(thing)} size={14} color={c.blue} />
              <Text style={styles.offerText} numberOfLines={1}>{thing.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {mark ? (
        <View style={styles.marked}>
          <Ionicons name={MARK_ICONS[mark.importance]} size={18} color={c.blue} />
          <Text style={styles.markedText}><Text style={{ fontWeight: '700' }}>{`${mark.sent}. `}</Text>{mark.about}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Send it as a normal message" style={styles.beside} onPress={() => setImportance('normal')}>
            <Ionicons name="close" size={20} color={c.soft} />
          </Pressable>
        </View>
      ) : null}

      {!editing && files.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.picked}>
          {files.map((file) => (
            <View key={file.id}>
              {file.kind === 'image' ? (
                <Image source={{ uri: file.uri }} accessibilityLabel={file.name} style={styles.pickedPhoto} />
              ) : (
                <View style={styles.pickedFile}>
                  <Ionicons name={file.kind === 'video' ? 'videocam' : file.kind === 'audio' ? 'musical-notes' : 'document'} size={20} color={c.soft} />
                  <Text style={{ color: c.ink, fontSize: 13 }} numberOfLines={1}>{file.name}</Text>
                </View>
              )}
              <Pressable accessibilityRole="button" accessibilityLabel={`Leave out ${file.name}`} hitSlop={8} style={styles.leaveOut} onPress={() => setFiles((current) => current.filter(({ id }) => id !== file.id))}>
                <Ionicons name="close" size={14} color={c.back} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}

      {voice.hasHint ? <Text accessibilityLiveRegion="polite" style={[styles.soft, { textAlign: 'center' }]}>Hold to record, and let go to send.</Text> : null}
      <View style={styles.field}>
        {editing ? null : beside(open === 'files' ? 'Close' : pointing ? 'Add something' : 'Add photos and files', open === 'files' ? 'close' : 'add', () => setOpen(open === 'files' ? null : 'files'), { isOn: open === 'files', size: 28 })}
        <TextInput
          ref={field}
          accessibilityLabel={label}
          value={text}
          onChangeText={(value) => {
            if (editing) {
              setReworded(value);
              return;
            }
            onText(value);
            onComposing(Boolean(value));
          }}
          onFocus={() => setOpen(null)}
          onBlur={() => onComposing(false)}
          editable={isReady}
          placeholder="Message"
          placeholderTextColor={c.soft}
          keyboardAppearance={isDark ? 'dark' : 'light'}
          multiline
          style={styles.fieldText}
        />
        {isParent && !editing
          ? beside('Ask for an acknowledgment, or mark as urgent', mark ? 'flag' : 'flag-outline', () => setOpen(open === 'marks' ? null : 'marks'), { isOn: open === 'marks' || Boolean(mark), size: 22 })
          : null}
        {voice.phase ? <VoiceBar voice={voice} slide={slide} /> : null}
        {voice.phase === 'held' || (canSpeak && !voice.phase) ? (
          <Microphone voice={voice} onSlide={setSlide} />
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel={voice.phase ? 'Send voice message' : editing ? 'Save changes' : 'Send message'} accessibilityState={{ disabled: !voice.phase && !canSend }} disabled={!voice.phase && !canSend} hitSlop={6} style={styles.beside} onPress={() => void (voice.phase ? voice.send() : send())}>
            <View style={[styles.send, !voice.phase && !canSend && styles.sendOff]}>
              <Ionicons name={editing && !voice.phase ? 'checkmark' : 'arrow-up'} size={21} color={voice.phase || canSend ? c.onOwn : c.soft} />
            </View>
          </Pressable>
        )}
      </View>

      {open === 'files' && !editing ? (
        <View style={styles.sources}>
          {SOURCES.map((source) => (
            <Pressable key={source.label} accessibilityRole="button" style={({ pressed }) => [styles.source, pressed && styles.faint]} onPress={() => void add(source)}>
              <View style={styles.sourceIcon}><Ionicons name={source.icon} size={25} color={c.ink} /></View>
              <Text style={styles.sourceText}>{source.label}</Text>
            </Pressable>
          ))}
          {pointing ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Something in the app"
              style={({ pressed }) => [styles.source, pressed && styles.faint]}
              onPress={() => {
                setOpen(null);
                pointing.onPick();
              }}
            >
              <View style={styles.sourceIcon}><Ionicons name="link" size={25} color={c.ink} /></View>
              <Text style={styles.sourceText}>In the app</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {open === 'marks' && !editing ? (
        <View>
          {MESSAGE_MARKS.map(({ importance: key, name, about }) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={name}
              accessibilityState={{ selected: key === importance }}
              style={({ pressed }) => [styles.choice, key === importance && styles.choiceOn, pressed && styles.faint]}
              onPress={() => {
                setImportance(key === importance ? 'normal' : key);
                setOpen(null);
              }}
            >
              <Ionicons name={MARK_ICONS[key]} size={21} color={c.blue} />
              <View style={styles.fills}>
                <Text style={styles.choiceName}>{name}</Text>
                <Text style={styles.soft}>{about}</Text>
              </View>
              {key === importance ? <Ionicons name="checkmark" size={20} color={c.blue} /> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
