import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  dedupeCalendarTagRecords,
  normalizeCalendarTagKey,
  normalizeCalendarTagName,
  sortCalendarTagRecords,
  splitCalendarTagDraft,
  toCalendarTagRecord,
} from '../../../../lib/calendar-tags';
import { addDays, isDay, scopesOf, wallClock } from '../../lib/data';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { Face } from '../CheckingOff';
import { memberName } from '../names';
import { isImported, localTimeZone, startOf } from './calendar-data';
import { addEvent, deleteEvent, saveEvent } from './changes';
import { ScopeChooser } from './ScopeChooser';

const twoDigits = (value) => String(value).padStart(2, '0');

function formFor(event, day) {
  const blank = { title: '', description: '', isAllDay: true, startDate: day, endDate: day, startTime: '10:00', endTime: '11:00', memberIds: [], tags: [], tagDraft: '' };
  if (!event) return blank;
  const said = { ...blank, title: event.title, description: event.description || '', isAllDay: event.isAllDay, memberIds: event.pertainsTo.map((member) => member.id), tags: sortCalendarTagRecords(event.tags.map(toCalendarTagRecord)) };
  if (event.isAllDay) return { ...said, startDate: event.startDate, endDate: event.endDate > event.startDate ? addDays(event.endDate, -1) : event.startDate };
  const [start, end] = [event.startDate, event.endDate].map((moment) => wallClock(new Date(moment)));
  const time = ({ minute }) => `${twoDigits(Math.floor(minute / 60))}:${twoDigits(minute % 60)}`;
  return { ...said, startDate: start.day, endDate: end.day, startTime: time(start), endTime: time(end) };
}

/** When a form says the event is, or what is wrong with it: `[heading, words]`. */
function readDates(form) {
  const [first, last] = [form.startDate.trim(), form.endDate.trim()];
  if (form.isAllDay) {
    if (!isDay(first) || !isDay(last)) return { problem: ['Invalid date', 'Use YYYY-MM-DD for start and end dates.'] };
    if (last < first) return { problem: ['Invalid range', 'End date must be on or after the start date.'] };
    return { dates: { isAllDay: true, startDate: first, endDate: addDays(last, 1) } };
  }
  const moment = (day, written) => {
    const time = /^(\d{1,2}):(\d{2})$/.exec(written.trim());
    if (!isDay(day) || !time || Number(time[1]) > 23 || Number(time[2]) > 59) return null;
    const date = startOf(day);
    date.setHours(Number(time[1]), Number(time[2]), 0, 0);
    return date;
  };
  const [start, end] = [moment(first, form.startTime), moment(last, form.endTime)];
  if (!start || !end) return { problem: ['Invalid date/time', 'Use YYYY-MM-DD dates and HH:mm times.'] };
  if (end <= start) return { problem: ['Invalid range', 'End time must be after the start time.'] };
  return { dates: { isAllDay: false, startDate: start.toISOString(), endDate: end.toISOString() } };
}

/**
 * The old Calendar tab's form for an event: a new one on `day`, or `event`, which may be one date of a repeating one.
 * `items` is every event there is, `knownTags` every tag and `family` everyone. `onSaved` is given the day the event is now on.
 */
export function EventForm({ event, day, items, knownTags, family, isPaused, onSaved, onClose }) {
  const { colors } = useAppTheme();
  const { bottom } = useSafeAreaInsets();
  const styles = useMemo(() => createEditSheetStyles(colors), [colors]);

  const [opened] = useState(() => formFor(event, day));
  const [form, setForm] = useState(opened);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const isLocked = saving || isPaused;

  useEffect(() => {
    const [shows, hides] = Platform.OS === 'ios' ? ['keyboardWillShow', 'keyboardWillHide'] : ['keyboardDidShow', 'keyboardDidHide'];
    const subscriptions = [Keyboard.addListener(shows, () => setKeyboardVisible(true)), Keyboard.addListener(hides, () => setKeyboardVisible(false))];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);

  const tagsByKey = useMemo(() => new Map(knownTags.map((tag) => [normalizeCalendarTagKey(tag.name), toCalendarTagRecord(tag)])), [knownTags]);
  const tagSuggestions = useMemo(() => {
    const draftKey = normalizeCalendarTagKey(form.tagDraft);
    const chosen = new Set(form.tags.map((tag) => tag.normalizedName));
    return Array.from(tagsByKey.values())
      .filter((tag) => !chosen.has(tag.normalizedName) && (!draftKey || tag.normalizedName.includes(draftKey)))
      .slice(0, 8);
  }, [form.tagDraft, form.tags, tagsByKey]);

  const handleChange = (name, value) => setForm((previous) => ({ ...previous, [name]: value }));
  const withTags = (tags, added) => sortCalendarTagRecords(dedupeCalendarTagRecords([...tags, ...added], tagsByKey));
  const addTagsToForm = (added, tagDraft = '') => setForm((previous) => ({ ...previous, tags: withTags(previous.tags, added), tagDraft }));

  function handleTagDraftChange(value) {
    const { committed, remaining } = splitCalendarTagDraft(value);
    if (committed.length > 0) addTagsToForm(committed, remaining);
    else handleChange('tagDraft', value);
  }

  function handleAddTagDraft() {
    const name = normalizeCalendarTagName(form.tagDraft);
    addTagsToForm(name ? [name] : []);
  }

  const togglePerson = (id) =>
    setForm((previous) => ({ ...previous, memberIds: previous.memberIds.includes(id) ? previous.memberIds.filter((held) => held !== id) : [...previous.memberIds, id] }));
  const handleRemoveTag = (key) => setForm((previous) => ({ ...previous, tags: previous.tags.filter((tag) => tag.normalizedName !== key) }));

  // A change to one date of a repeating event asks which dates it is for.
  const scopes = event ? scopesOf(event, items) : [];
  function askScope(action, go) {
    if (scopes.length === 0) return go(null);
    Keyboard.dismiss();
    setAsking({ action, go });
  }

  async function make(change, failure, shownDay) {
    setSaving(true);
    try {
      await change();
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
    const { dates, problem } = readDates(form);
    if (problem) return Alert.alert(...problem);
    // A tag still being typed counts.
    const draft = normalizeCalendarTagName(form.tagDraft);
    const tags = withTags(form.tags, draft ? [draft] : []);
    // Dates nobody touched are left as they are, to the second.
    const isMoved = !event || ['isAllDay', 'startDate', 'endDate', ...(form.isAllDay ? [] : ['startTime', 'endTime'])].some((name) => form[name] !== opened[name]);
    const fields = { title, description: form.description.trim(), timeZone: event?.timeZone || localTimeZone(), ...(isMoved && dates) };
    const save = (change) => void make(change, 'Unable to save event', form.startDate.trim());
    if (!event) return save(() => addEvent({ fields: { ...fields, transparency: form.isAllDay ? 'transparent' : 'opaque' }, memberIds: form.memberIds, tags }));
    return askScope('Edit', (scope) => save(() => saveEvent({ event, items, scope, fields, memberIds: form.memberIds, tags })));
  }

  function handleDelete() {
    const remove = (scope) => void make(() => deleteEvent({ event, items, scope }), 'Unable to delete event');
    if (scopes.length > 0) return askScope('Delete', remove);
    return Alert.alert('Delete event?', 'This will permanently remove the selected calendar item.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove(null) },
    ]);
  }

  return (
    <View style={styles.modalBackdrop}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 16 : 0}
        style={styles.modalKeyboardLayer}
      >
        <Pressable style={styles.modalScrim} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.modalSheet, { paddingBottom: Math.max(spacing.lg, bottom) }]}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>{event ? 'Edit Event' : 'Add Event'}</Text>
              <Text style={styles.modalSubtitle}>
                {event && isImported(event)
                  ? 'Apple-synced events are fully editable here. Changes stay local until a future Apple sync.'
                  : 'An all-day event ends on the last day it is on.'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close event editor"
              onPress={onClose}
              style={styles.modalCloseButton}
            >
              <Text style={styles.modalCloseText}>Close</Text>
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.modalForm,
              keyboardVisible ? styles.modalFormKeyboardOpen : null,
            ]}
          >
            {/* Title */}
            <View style={styles.fieldBlock}>
              <Text style={styles.fieldLabel}>Title</Text>
              <TextInput
                accessibilityLabel="Calendar event title"
                value={form.title}
                editable={!saving}
                onChangeText={(value) => handleChange('title', value)}
                placeholder="Family dinner"
                placeholderTextColor={colors.inkMuted}
                style={[styles.textInput, saving && styles.inputDisabled]}
              />
            </View>

            {/* Description */}
            <View style={styles.fieldBlock}>
              <Text style={styles.fieldLabel}>Description</Text>
              <TextInput
                accessibilityLabel="Calendar event description"
                value={form.description}
                editable={!saving}
                onChangeText={(value) => handleChange('description', value)}
                placeholder="Optional details"
                placeholderTextColor={colors.inkMuted}
                style={[styles.textInput, styles.textArea, saving && styles.inputDisabled]}
                multiline
                textAlignVertical="top"
              />
            </View>

            {/* People */}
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

            {/* Tags */}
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

            {/* All-day toggle */}
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: form.isAllDay, disabled: saving }}
              disabled={saving}
              onPress={() => handleChange('isAllDay', !form.isAllDay)}
              style={[styles.switchRow, saving && styles.switchRowDisabled]}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.switchTitle}>All-day event</Text>
                <Text style={styles.switchMeta}>
                  {form.isAllDay ? 'Date-only event' : 'Timed event with local timezone'}
                </Text>
              </View>
              <Switch
                value={form.isAllDay}
                onValueChange={(value) => handleChange('isAllDay', value)}
                disabled={saving}
                trackColor={{ false: withAlpha(colors.locked, 0.72), true: withAlpha(colors.accentCalendar, 0.42) }}
                thumbColor={form.isAllDay ? colors.accentCalendar : colors.panelElevated}
              />
            </Pressable>

            {/* Dates */}
            <View style={styles.inlineFields}>
              <View style={[styles.fieldBlock, styles.inlineField]}>
                <Text style={styles.fieldLabel}>Start Date</Text>
                <TextInput
                  accessibilityLabel="Event start date"
                  value={form.startDate}
                  editable={!saving}
                  onChangeText={(value) => handleChange('startDate', value)}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.inkMuted}
                  style={[styles.textInput, saving && styles.inputDisabled]}
                  keyboardType="numbers-and-punctuation"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
              <View style={[styles.fieldBlock, styles.inlineField]}>
                <Text style={styles.fieldLabel}>{form.isAllDay ? 'End Date (inclusive)' : 'End Date'}</Text>
                <TextInput
                  accessibilityLabel="Event end date"
                  value={form.endDate}
                  editable={!saving}
                  onChangeText={(value) => handleChange('endDate', value)}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.inkMuted}
                  style={[styles.textInput, saving && styles.inputDisabled]}
                  keyboardType="numbers-and-punctuation"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
            </View>

            {/* Times (timed events only) */}
            {!form.isAllDay ? (
              <View style={styles.inlineFields}>
                <View style={[styles.fieldBlock, styles.inlineField]}>
                  <Text style={styles.fieldLabel}>Start Time</Text>
                  <TextInput
                    accessibilityLabel="Event start time"
                    value={form.startTime}
                    editable={!saving}
                    onChangeText={(value) => handleChange('startTime', value)}
                    placeholder="HH:mm"
                    placeholderTextColor={colors.inkMuted}
                    style={[styles.textInput, saving && styles.inputDisabled]}
                    keyboardType="numbers-and-punctuation"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
                <View style={[styles.fieldBlock, styles.inlineField]}>
                  <Text style={styles.fieldLabel}>End Time</Text>
                  <TextInput
                    accessibilityLabel="Event end time"
                    value={form.endTime}
                    editable={!saving}
                    onChangeText={(value) => handleChange('endTime', value)}
                    placeholder="HH:mm"
                    placeholderTextColor={colors.inkMuted}
                    style={[styles.textInput, saving && styles.inputDisabled]}
                    keyboardType="numbers-and-punctuation"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
              </View>
            ) : null}

            {/* Actions */}
            <View style={styles.modalActions}>
              {event ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Delete calendar event"
                  disabled={isLocked}
                  onPress={handleDelete}
                  style={[styles.secondaryDangerButton, isLocked && styles.actionButtonDisabled]}
                >
                  <Text style={[styles.secondaryDangerText, isLocked && styles.actionTextDisabled]}>Delete</Text>
                </Pressable>
              ) : (
                <View />
              )}

              <View style={styles.modalActionRight}>
                <Pressable accessibilityRole="button" accessibilityLabel="Cancel event editing" onPress={onClose} style={styles.secondaryButton}>
                  <Text style={styles.secondaryButtonText}>Cancel</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Save calendar event"
                  disabled={isLocked}
                  onPress={handleSave}
                  style={[styles.primaryButton, isLocked && styles.actionButtonDisabled]}
                >
                  <Text style={[styles.primaryButtonText, isLocked && styles.actionTextDisabled]}>{saving ? 'Saving...' : event ? 'Save' : 'Create'}</Text>
                </Pressable>
              </View>
            </View>
            {isPaused ? <Text style={styles.fieldHint}>Changes are paused on the family server.</Text> : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
      {asking ? (
        <ScopeChooser
          action={asking.action}
          scopes={scopes}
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
    modalBackdrop: {
      flex: 1,
      backgroundColor: withAlpha(colors.ink, 0.35),
      justifyContent: 'flex-end',
    },
    modalKeyboardLayer: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    modalScrim: {
      flex: 1,
    },
    modalSheet: {
      maxHeight: '88%',
      backgroundColor: colors.panel,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderColor: colors.line,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      gap: spacing.sm,
    },
    modalHandle: {
      alignSelf: 'center',
      width: 46,
      height: 5,
      borderRadius: 999,
      backgroundColor: withAlpha(colors.locked, 0.76),
      marginBottom: 4,
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    modalTitle: {
      color: colors.ink,
      fontWeight: '800',
      fontSize: 21,
    },
    modalSubtitle: {
      color: colors.inkMuted,
      lineHeight: 18,
      marginTop: 4,
    },
    modalCloseButton: {
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    modalCloseText: {
      fontWeight: '700',
      color: colors.inkMuted,
    },
    modalForm: {
      gap: spacing.md,
      paddingBottom: spacing.lg,
    },
    modalFormKeyboardOpen: {
      paddingBottom: spacing.xxl,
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
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radii.md,
      backgroundColor: colors.panel,
      padding: spacing.md,
    },
    switchRowDisabled: {
      backgroundColor: withAlpha(colors.locked, 0.16),
    },
    switchTitle: {
      color: colors.ink,
      fontWeight: '800',
      fontSize: 15,
    },
    switchMeta: {
      marginTop: 2,
      color: colors.inkMuted,
      lineHeight: 17,
      fontSize: 12,
    },
    inlineFields: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    inlineField: {
      flex: 1,
    },
    modalActions: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    modalActionRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    secondaryButton: {
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    secondaryButtonText: {
      color: colors.inkMuted,
      fontWeight: '700',
    },
    primaryButton: {
      borderRadius: 12,
      borderWidth: 1,
      borderColor: withAlpha(colors.accentCalendar, 0.36),
      backgroundColor: colors.accentCalendar,
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    primaryButtonText: {
      color: colors.onAccent,
      fontWeight: '800',
    },
    secondaryDangerButton: {
      borderRadius: 12,
      borderWidth: 1,
      borderColor: withAlpha(colors.danger, 0.24),
      backgroundColor: withAlpha(colors.danger, 0.1),
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    secondaryDangerText: {
      color: colors.danger,
      fontWeight: '800',
    },
    actionButtonDisabled: {
      opacity: 0.55,
    },
    actionTextDisabled: {
      color: colors.inkMuted,
    },
  });
