import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  dedupeCalendarTagRecords,
  normalizeCalendarTagKey,
  normalizeCalendarTagName,
  sortCalendarTagRecords,
  splitCalendarTagDraft,
  toCalendarTagRecord,
} from '../../../../lib/calendar-tags';
import { eventAdded, eventDeleted, eventSaved, keepingNepali, keepsOtherwise, makeEdit, nepaliStartAs, nextExample, scopesOf, typedExample, wallClock } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { Face } from '../CheckingOff';
import { memberName } from '../names';
import { useWayUp } from '../turning';
import { isImported, localTimeZone } from './calendar-data';
import { datesOf, formFor, heardIn, ruleOn } from './event-form';
import { ModalSheet } from './ModalSheet';
import { ScopeChooser } from './ScopeChooser';
import { TypedField } from './TypedField';
import { WhenFields } from './WhenFields';

/**
 * What words can fill in again after it was changed by hand, and the parts of what they say that do so once they are
 * other than they were. Another day is kept to in the calendar it was written in. A title someone wrote stays.
 */
const HEARD_AGAIN = { when: ['when'], repeat: ['repeat'], keeps: ['when', 'keeps'], memberIds: ['memberIds'], tags: ['tags'] };
const isSame = (left, right) => JSON.stringify(left) === JSON.stringify(right);

/**
 * The form for an event: a new one on `day`, or `event`, which may be one date of a repeating one. A new one can be said
 * in words, which fill in the fields under them; what is changed by hand holds until the words say otherwise.
 * `items` is every event there is, `knownTags` every tag, `family` everyone and `memberId` whoever this is. `onSaved` is
 * given the day the event is now on. `leaving` is given what leaves the form as pulling it down does.
 */
export function EventForm({ event, day, today, calendars, items, knownTags, family, memberId, isPaused, leaving, onSaved, onClose }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createEditSheetStyles(colors), [colors]);
  const { isLow } = useWayUp();

  const tagsByKey = useMemo(() => new Map(knownTags.map((tag) => [normalizeCalendarTagKey(tag.name), toCalendarTagRecord(tag)])), [knownTags]);
  const withTags = (tags, added) => sortCalendarTagRecords(dedupeCalendarTagRecords([...tags, ...added], tagsByKey));

  const [opened] = useState(() => formFor(event, day, items, event ? sortCalendarTagRecords(event.tags.map(toCalendarTagRecord)) : [], calendars));
  const [said, setSaid] = useState({ words: '', leftOut: [], heard: { parts: [] }, byHand: {} });
  const { parts, ...heard } = said.heard;
  const form = { ...opened, ...heard, ...said.byHand };
  const [exampleTurn] = useState(nextExample);
  const example = useMemo(() => typedExample(exampleTurn, family.filter((person) => person.id !== memberId), { showsNepali: calendars.includes('nepali') }), [exampleTurn, family, memberId, calendars]);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(null);
  const isLocked = saving || isPaused;

  const change = (changed) => setSaid((previous) => ({ ...previous, byHand: { ...previous.byHand, ...changed } }));
  /** Reads the words again. */
  function hear({ words = said.words, leftOut = said.leftOut }) {
    const found = heardIn(words, { today, minute: wallClock(new Date()).minute, day, people: family, me: memberId, tags: knownTags.map((tag) => tag.name), leaveOut: leftOut });
    const now = found.tags ? { ...found, tags: withTags([], found.tags) } : found;
    setSaid((previous) => ({
      words,
      leftOut: words.trim() ? leftOut : [],
      heard: now,
      byHand: Object.fromEntries(Object.entries(previous.byHand).filter(([name]) => !HEARD_AGAIN[name]?.some((part) => !isSame(now[part], previous.heard[part])))),
    }));
  }

  const tagSuggestions = useMemo(() => {
    const draftKey = normalizeCalendarTagKey(form.tagDraft);
    const chosen = new Set(form.tags.map((tag) => tag.normalizedName));
    return Array.from(tagsByKey.values())
      .filter((tag) => !chosen.has(tag.normalizedName) && (!draftKey || tag.normalizedName.includes(draftKey)))
      .slice(0, 8);
  }, [form.tagDraft, form.tags, tagsByKey]);
  const addTagsToForm = (added, tagDraft = '') => change({ tags: withTags(form.tags, added), tagDraft });
  function handleTagDraftChange(value) {
    const { committed, remaining } = splitCalendarTagDraft(value);
    if (committed.length > 0) addTagsToForm(committed, remaining);
    else change({ tagDraft: value });
  }
  function handleAddTagDraft() {
    const name = normalizeCalendarTagName(form.tagDraft);
    addTagsToForm(name ? [name] : []);
  }
  const togglePerson = (id) => change({ memberIds: form.memberIds.includes(id) ? form.memberIds.filter((held) => held !== id) : [...form.memberIds, id] });
  const handleRemoveTag = (key) => change({ tags: form.tags.filter((tag) => tag.normalizedName !== key) });

  // One date that was changed alone does not repeat, and its event is changed on its other dates.
  const isOneDate = Boolean(event?.recurringEventId);
  const chosenRule = ruleOn(form.repeat, form.when);
  const isOnItsDay = form.when.startDate === opened.when.startDate;
  const nepali = keepingNepali(chosenRule, form.when.startDate, isOnItsDay ? event?.nepaliStart : null);
  const nepaliStart = nepaliStartAs(form.keeps, nepali);
  const rrule = nepaliStart ? nepali.rrule : chosenRule;
  // Keeping to another kind of date, a repeating event is on other days.
  const changesKeeping = Boolean(event) && keepsOtherwise(event.nepaliStart, nepaliStart, !isOnItsDay);
  const changesRepeats = form.repeat.rrule !== opened.repeat.rrule || (changesKeeping && opened.repeat.rrule !== null && !isOneDate);

  /** A change to one date of a repeating event asks which dates it is for, unless there is only one answer. */
  function askScope(action, go, options) {
    const scopes = event ? scopesOf(event, items, options) : [];
    if (scopes.length < 2) return go(scopes[0] ?? null);
    Keyboard.dismiss();
    return setAsking({ action, scopes, go });
  }

  async function make(edit, failure, shownDay) {
    setSaving(true);
    try {
      await makeEdit(edit());
      if (shownDay) onSaved(shownDay);
      onClose();
    } catch (error) {
      setSaving(false);
      Alert.alert(failure, error?.message || 'Please try again.');
    }
  }

  function handleSave() {
    const title = form.title.trim();
    if (!title) return Alert.alert('Missing title', 'Please add an event title.');
    const dates = datesOf(form.when);
    if (!dates) return Alert.alert('Invalid range', 'The event ends before it starts.');
    // A tag still being typed counts.
    const draft = normalizeCalendarTagName(form.tagDraft);
    const tags = withTags(form.tags, draft ? [draft] : []);
    // Dates nobody touched are left as they are, to the second.
    const isMoved = !event || !isSame(form.when, opened.when);
    const fields = { title, description: form.description.trim(), timeZone: event?.timeZone || localTimeZone(), nepaliStart, ...(isMoved && dates) };
    const { except } = form.repeat;
    const repeats = changesRepeats ? { rrule, ...(rrule && except && { takenOut: except.map((out) => ({ mode: 'date', first: out, last: out })) }) } : undefined;
    const written = { fields, repeats, memberIds: form.memberIds, tags };
    const save = (edit) => void make(edit, 'Unable to save event', form.when.startDate);
    if (!event) return save(() => eventAdded({ ...written, fields: { ...fields, transparency: form.when.isAllDay ? 'transparent' : 'opaque' } }));
    return askScope('Edit', (scope) => save(() => eventSaved({ event, items, scope, ...written })), { changesRepeats });
  }

  function handleDelete() {
    const remove = (scope) => void make(() => eventDeleted({ event, items, scope }), 'Unable to delete event');
    if (scopesOf(event, items).length > 0) return askScope('Delete', remove);
    return Alert.alert('Delete event?', 'This will permanently remove the selected calendar item.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove(null) },
    ]);
  }

  /** Leaves the form, once someone who has filled in any of it says so. `false` while it asks. */
  function leave() {
    const isUntouched = !said.words.trim() && isSame({ ...form, tagDraft: form.tagDraft.trim() }, opened);
    if (isUntouched || isPaused) return onClose();
    Alert.alert(event ? 'Discard your changes?' : 'Discard this event?', undefined, [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onClose },
    ]);
    return false;
  }
  useEffect(() => {
    leaving.current = leave;
    return () => {
      leaving.current = null;
    };
  });

  const scroller = useRef(null);
  const whenAt = useRef(0);

  const header = (
    <View style={styles.header}>
      <Pressable style={styles.headerSide} onPress={leave} hitSlop={8} accessibilityRole="button" accessibilityLabel="Cancel event editing">
        <Text style={styles.cancelText}>Cancel</Text>
      </Pressable>
      <Text style={styles.title} accessibilityRole="header">{event ? 'Edit Event' : 'Add Event'}</Text>
      <View style={[styles.headerSide, styles.headerEnd]}>
        <Pressable style={[styles.primaryButton, isLocked && styles.actionButtonDisabled]} disabled={isLocked} onPress={handleSave} hitSlop={6} accessibilityRole="button" accessibilityLabel="Save calendar event" accessibilityState={{ disabled: isLocked }}>
          <Text style={styles.primaryButtonText}>{saving ? 'Saving...' : event ? 'Save' : 'Create'}</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={styles.whole}>
      <ModalSheet header={header} onClose={leave} isTall testID="calendar-event-form" scrollRef={scroller}>
        {isPaused ? <Text style={styles.fieldHint}>Changes are paused on the family server.</Text> : null}
        {event && isImported(event) ? <Text style={styles.fieldHint}>Apple-synced events are fully editable here. Changes stay local until a future Apple sync.</Text> : null}

        {event ? null : <TypedField words={said.words} parts={parts} example={example} disabled={saving} autoFocus={!isLow} onChange={(words) => hear({ words })} onLeaveOut={(text) => hear({ leftOut: [...said.leftOut, text] })} />}

        <View style={styles.fieldBlock}>
          <Text style={styles.fieldLabel}>Title</Text>
          <TextInput
            accessibilityLabel="Calendar event title"
            value={form.title}
            editable={!saving}
            onChangeText={(title) => change({ title })}
            placeholder="Family dinner"
            placeholderTextColor={colors.inkMuted}
            returnKeyType="done"
            style={[styles.textInput, saving && styles.inputDisabled]}
          />
        </View>

        <View onLayout={({ nativeEvent }) => (whenAt.current = nativeEvent.layout.y)}>
          <WhenFields
            when={form.when}
            rrule={rrule}
            except={form.repeat.except}
            keeping={calendars.includes('nepali') || nepaliStart ? nepali : null}
            nepaliStart={nepaliStart}
            today={today}
            calendars={calendars}
            disabled={saving}
            onWhen={(when, keeps) => change({ when, ...(keeps && { keeps }) })}
            onKeep={(keeps) => change({ keeps })}
            onRepeat={isOneDate ? null : (rule) => change({ repeat: { ...(rule && form.repeat), rrule: rule, on: form.when.startDate, at: form.when.startTime } })}
            onReveal={(down) => scroller.current?.scrollTo({ y: Math.max(0, whenAt.current + down - spacing.sm), animated: true })}
          />
        </View>
        {isOneDate ? <Text style={styles.fieldHint}>This is one date of a repeating event, changed by itself.</Text> : null}

        <View style={styles.fieldBlock}>
          <Text style={styles.fieldLabel}>Pertains To</Text>
          <Text style={styles.fieldHint}>{form.memberIds.length === 0 ? 'Everyone. Tap names to choose who it is for.' : 'Only who is chosen. With nobody chosen it is for everyone.'}</Text>
          <View style={styles.peopleRow}>
            {family.map((person) => {
              const name = memberName(family, person.id);
              const isChosen = form.memberIds.includes(person.id);
              return (
                <Pressable
                  key={person.id}
                  testID={`calendar-event-for-${person.id}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: isChosen, disabled: saving }}
                  accessibilityLabel={name}
                  disabled={saving}
                  onPress={() => togglePerson(person.id)}
                  style={[styles.person, isChosen && styles.personChosen, saving && styles.editorTagChipDisabled]}
                >
                  <Face person={person} name={name} size={28} />
                  <Text style={[styles.personName, isChosen && styles.personNameChosen]}>{name}</Text>
                  {isChosen ? <Ionicons name="checkmark-circle" size={17} color={colors.accentCalendar} /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.fieldBlock}>
          <View style={styles.fieldLabelRow}>
            <Text style={styles.fieldLabel}>Tags</Text>
            <Text style={styles.fieldMeta}>Reusable labels to filter by</Text>
          </View>
          {form.tags.length ? (
            <View style={styles.editorTagRow}>
              {form.tags.map((tag) => (
                <Pressable
                  key={tag.normalizedName}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove tag ${tag.name}`}
                  disabled={saving}
                  onPress={() => handleRemoveTag(tag.normalizedName)}
                  style={[styles.editorTagChip, saving && styles.editorTagChipDisabled]}
                >
                  <Text style={styles.editorTagChipText}>{tag.name}</Text>
                  <Text style={styles.editorTagChipDismiss}>Remove</Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <Text style={styles.fieldHint}>No tags yet. Add labels to keep related events easy to find.</Text>
          )}
          <View style={styles.tagComposerRow}>
            <TextInput
              accessibilityLabel="Calendar event tags"
              value={form.tagDraft}
              editable={!saving}
              onChangeText={handleTagDraftChange}
              onSubmitEditing={handleAddTagDraft}
              placeholder="School, travel, birthday"
              placeholderTextColor={colors.inkMuted}
              style={[styles.textInput, styles.tagComposerInput, saving && styles.inputDisabled]}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="done"
              blurOnSubmit={false}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add tag"
              disabled={saving}
              onPress={handleAddTagDraft}
              style={[styles.tagAddButton, saving && styles.tagAddButtonDisabled]}
            >
              <Text style={[styles.tagAddButtonText, saving && styles.actionTextDisabled]}>Add</Text>
            </Pressable>
          </View>
          {tagSuggestions.length ? (
            <View style={styles.tagSuggestionRow}>
              {tagSuggestions.map((tag) => (
                <Pressable
                  key={`tag-suggestion-${tag.normalizedName}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Use tag ${tag.name}`}
                  disabled={saving}
                  onPress={() => addTagsToForm([tag])}
                  style={[styles.tagSuggestionChip, saving && styles.editorTagChipDisabled]}
                >
                  <Text style={styles.tagSuggestionText}>{tag.name}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Text style={styles.fieldHint}>
            Type a label and tap Add, or separate tags with commas.
          </Text>
        </View>

        <View style={styles.fieldBlock}>
          <Text style={styles.fieldLabel}>Description</Text>
          <TextInput
            accessibilityLabel="Calendar event description"
            value={form.description}
            editable={!saving}
            onChangeText={(description) => change({ description })}
            placeholder="Optional details"
            placeholderTextColor={colors.inkMuted}
            style={[styles.textInput, styles.textArea, saving && styles.inputDisabled]}
            multiline
            textAlignVertical="top"
          />
        </View>

        {event ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete calendar event"
            disabled={isLocked}
            onPress={handleDelete}
            style={[styles.secondaryDangerButton, isLocked && styles.actionButtonDisabled]}
          >
            <Text style={styles.secondaryDangerText}>Delete event</Text>
          </Pressable>
        ) : null}
      </ModalSheet>
      {asking ? (
        <ScopeChooser
          action={asking.action}
          scopes={asking.scopes}
          onChoose={(scope) => {
            setAsking(null);
            asking.go(scope);
          }}
          onClose={() => setAsking(null)}
        />
      ) : null}
    </View>
  );
}

const createEditSheetStyles = (colors) =>
  StyleSheet.create({
    whole: { flex: 1 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    headerSide: {
      minWidth: 84,
      minHeight: 40,
      justifyContent: 'center',
    },
    headerEnd: { alignItems: 'flex-end' },
    title: {
      flex: 1,
      textAlign: 'center',
      color: colors.ink,
      fontWeight: '800',
      fontSize: 18,
    },
    cancelText: { color: colors.inkMuted, fontSize: 16, fontWeight: '700' },
    primaryButton: {
      minHeight: 38,
      justifyContent: 'center',
      borderRadius: radii.pill,
      backgroundColor: colors.accentCalendar,
      paddingHorizontal: 18,
    },
    secondaryDangerButton: {
      minHeight: 46,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 12,
      borderWidth: 1,
      borderColor: withAlpha(colors.danger, 0.24),
      backgroundColor: withAlpha(colors.danger, 0.1),
    },
    fieldBlock: {
      gap: 6,
    },
    fieldLabel: {
      color: colors.ink,
      fontSize: 12,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    fieldLabelRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    fieldMeta: {
      color: colors.inkMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    fieldHint: {
      color: colors.inkMuted,
      fontSize: 12,
      lineHeight: 18,
    },
    textInput: {
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 11,
      color: colors.ink,
      fontSize: 15,
    },
    textArea: {
      minHeight: 88,
      paddingTop: 10,
    },
    inputDisabled: {
      backgroundColor: withAlpha(colors.locked, 0.16),
      color: colors.inkMuted,
    },
    editorTagRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    editorTagChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: withAlpha(colors.accentCalendar, 0.24),
      backgroundColor: withAlpha(colors.accentCalendar, 0.1),
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    editorTagChipDisabled: {
      opacity: 0.6,
    },
    editorTagChipText: {
      color: colors.accentCalendar,
      fontSize: 12,
      fontWeight: '700',
    },
    editorTagChipDismiss: {
      color: colors.inkMuted,
      fontSize: 11,
      fontWeight: '700',
    },
    tagComposerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    tagComposerInput: {
      flex: 1,
    },
    tagAddButton: {
      borderRadius: 12,
      borderWidth: 1,
      borderColor: withAlpha(colors.accentCalendar, 0.28),
      backgroundColor: withAlpha(colors.accentCalendar, 0.12),
      paddingHorizontal: 14,
      paddingVertical: 11,
    },
    tagAddButtonDisabled: {
      opacity: 0.6,
    },
    tagAddButtonText: {
      color: colors.accentCalendar,
      fontWeight: '800',
    },
    peopleRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    person: {
      minHeight: 40,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
      paddingLeft: 6,
      paddingRight: 12,
    },
    personChosen: {
      borderColor: withAlpha(colors.accentCalendar, 0.5),
      backgroundColor: withAlpha(colors.accentCalendar, 0.12),
    },
    personName: {
      color: colors.ink,
      fontSize: 14,
      fontWeight: '700',
    },
    personNameChosen: {
      color: colors.accentCalendar,
    },
    tagSuggestionRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    tagSuggestionChip: {
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    tagSuggestionText: {
      color: colors.inkMuted,
      fontSize: 12,
      fontWeight: '700',
    },
    primaryButtonText: {
      color: colors.onAccent,
      fontSize: 16,
      fontWeight: '800',
    },
    secondaryDangerText: {
      color: colors.danger,
      fontSize: 15,
      fontWeight: '800',
    },
    actionButtonDisabled: {
      opacity: 0.55,
    },
    actionTextDisabled: {
      color: colors.inkMuted,
    },
  });
