import React, { useMemo } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { memberName } from '../names';

// Which events the calendar shows: those matching some words, and whose and which tags are left out.

export function FilterSheet({
  visible,
  onClose,
  familyMembers = [],
  tags = [],
  excludedMemberIds = [],
  onExcludedMemberIdsChange,
  excludedTagIds = [],
  onExcludedTagIdsChange,
  textQuery = '',
  onTextQueryChange,
}) {
  const { colors } = useAppTheme();
  const { bottom } = useSafeAreaInsets();
  const styles = useMemo(() => createFilterStyles(colors), [colors]);
  const excludedMemberSet = useMemo(() => new Set(excludedMemberIds), [excludedMemberIds]);
  const excludedTagSet = useMemo(() => new Set(excludedTagIds), [excludedTagIds]);

  const hasFilters = excludedMemberIds.length > 0 || excludedTagIds.length > 0 || textQuery.length > 0;

  function toggleMember(memberId) {
    const next = excludedMemberSet.has(memberId)
      ? excludedMemberIds.filter((id) => id !== memberId)
      : [...excludedMemberIds, memberId];
    onExcludedMemberIdsChange(next);
  }

  function toggleTag(tagId) {
    const next = excludedTagSet.has(tagId)
      ? excludedTagIds.filter((id) => id !== tagId)
      : [...excludedTagIds, tagId];
    onExcludedTagIdsChange(next);
  }

  function clearAll() {
    onExcludedMemberIdsChange([]);
    onExcludedTagIdsChange([]);
    onTextQueryChange('');
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
      presentationStyle="overFullScreen"
    >
      {/* The search is typed with the sheet above the keyboard. */}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: Math.max(spacing.lg, bottom) }]}>
          <View style={styles.handle} />

          <View style={styles.header}>
            <Text style={styles.title}>Filters</Text>
            <View style={styles.headerActions}>
              {hasFilters ? (
                <Pressable onPress={clearAll} style={styles.clearButton} accessibilityRole="button">
                  <Text style={styles.clearButtonText}>Clear All</Text>
                </Pressable>
              ) : null}
              <Pressable style={styles.closeButton} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
                <Ionicons name="close" size={20} color={colors.inkMuted} />
              </Pressable>
            </View>
          </View>

          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Text search */}
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Search</Text>
              <TextInput
                accessibilityLabel="Search events"
                style={styles.searchInput}
                value={textQuery}
                onChangeText={onTextQueryChange}
                placeholder="Search events..."
                placeholderTextColor={colors.inkMuted}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
              />
            </View>

            {/* Family members */}
            {familyMembers.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>Family Members</Text>
                <Text style={styles.sectionHint}>Unchecked members are hidden from the calendar.</Text>
                <View style={styles.chipGrid}>
                  {familyMembers.map((member) => {
                    const excluded = excludedMemberSet.has(member.id);
                    const name = memberName(familyMembers, member.id);
                    return (
                      <Pressable
                        key={member.id}
                        style={[styles.chip, excluded && styles.chipExcluded]}
                        onPress={() => toggleMember(member.id)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: !excluded }}
                        accessibilityLabel={`${excluded ? 'Show' : 'Hide'} ${name}`}
                      >
                        <Ionicons
                          name={excluded ? 'eye-off-outline' : 'checkmark-circle'}
                          size={16}
                          color={excluded ? colors.inkMuted : colors.accentCalendar}
                        />
                        <Text style={[styles.chipText, excluded && styles.chipTextExcluded]}>
                          {name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* Tags */}
            {tags.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>Tags</Text>
                <Text style={styles.sectionHint}>Unchecked tags are hidden from the calendar.</Text>
                <View style={styles.chipGrid}>
                  {tags.map((tag) => {
                    const tagId = tag.id;
                    const excluded = excludedTagSet.has(tagId);
                    return (
                      <Pressable
                        key={tagId}
                        style={[styles.chip, excluded && styles.chipExcluded]}
                        onPress={() => toggleTag(tagId)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: !excluded }}
                        accessibilityLabel={`${excluded ? 'Show' : 'Hide'} tag ${tag.name}`}
                      >
                        <Ionicons
                          name={excluded ? 'eye-off-outline' : 'checkmark-circle'}
                          size={16}
                          color={excluded ? colors.inkMuted : colors.accentCalendar}
                        />
                        <Text style={[styles.chipText, excluded && styles.chipTextExcluded]}>
                          {tag.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createFilterStyles = (colors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: withAlpha(colors.ink, 0.35),
      justifyContent: 'flex-end',
    },
    scrim: { flex: 1 },
    sheet: {
      maxHeight: '80%',
      backgroundColor: colors.panel,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderColor: colors.line,
      paddingTop: spacing.sm,
      paddingBottom: spacing.lg,
    },
    handle: {
      alignSelf: 'center',
      width: 46,
      height: 5,
      borderRadius: 999,
      backgroundColor: withAlpha(colors.locked, 0.76),
      marginBottom: spacing.sm,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      marginBottom: spacing.sm,
    },
    title: {
      color: colors.ink,
      fontWeight: '800',
      fontSize: 20,
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    clearButton: {
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: withAlpha(colors.danger, 0.24),
      backgroundColor: withAlpha(colors.danger, 0.08),
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    clearButtonText: {
      color: colors.danger,
      fontWeight: '700',
      fontSize: 12,
    },
    closeButton: {
      padding: 6,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
    },
    body: {
      paddingHorizontal: spacing.lg,
    },
    bodyContent: {
      gap: spacing.lg,
      paddingBottom: spacing.lg,
    },
    section: {
      gap: spacing.xs,
    },
    sectionLabel: {
      color: colors.ink,
      fontWeight: '700',
      fontSize: 12,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    sectionHint: {
      color: colors.inkMuted,
      fontSize: 12,
    },
    searchInput: {
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panelElevated,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: colors.ink,
      fontSize: 15,
    },
    chipGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginTop: 4,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: withAlpha(colors.accentCalendar, 0.24),
      backgroundColor: withAlpha(colors.accentCalendar, 0.08),
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    chipExcluded: {
      borderColor: colors.line,
      backgroundColor: withAlpha(colors.locked, 0.1),
    },
    chipText: {
      color: colors.accentCalendar,
      fontWeight: '700',
      fontSize: 13,
    },
    chipTextExcluded: {
      color: colors.inkMuted,
    },
  });
