import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';
import { memberName } from '../names';
import { PullSheet } from './PullSheet';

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
    <PullSheet
      visible={visible}
      title="Filters"
      onClose={onClose}
      testID="calendar-filters"
      actions={
        hasFilters ? (
          <Pressable onPress={clearAll} style={styles.clearButton} accessibilityRole="button">
            <Text style={styles.clearButtonText}>Clear All</Text>
          </Pressable>
        ) : null
      }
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
    </PullSheet>
  );
}

const createFilterStyles = (colors) =>
  StyleSheet.create({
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
