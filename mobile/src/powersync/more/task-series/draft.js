import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { newId, saveTaskSeries } from '../../../lib/data';

// A series being written. It saves itself, a moment after each change and when the page or the app is left. With nothing
// unsaved it is what the database has, so what someone changes on another device shows up here and is not written over.

const SAVE_AFTER_MS = 1000;
/** The family's history has one entry a minute at most, however often this saves. */
const HISTORY_EVERY_MS = 60_000;

export const newLine = (isDayBreak = false) => ({ id: newId(), title: '', indentationLevel: 0, isDayBreak });

const draftOf = ({ series, tasks }) => ({
  details: {
    name: series.name || '',
    description: series.description || '',
    familyMemberId: series.familyMemberId,
    choreId: series.choreId,
    startDate: series.startDate,
    targetEndDate: series.targetEndDate,
    workAheadAllowed: series.workAheadAllowed === true,
  },
  lines: [...tasks]
    .sort((left, right) => left.sortOrder - right.sortOrder)
    .map(({ id, title, indentationLevel, isDayBreak }) => ({ id, title: title || '', indentationLevel: indentationLevel || 0, isDayBreak: Boolean(isDayBreak) })),
});

const blankDraft = (today) => ({
  details: { name: '', description: '', familyMemberId: null, choreId: null, startDate: today, targetEndDate: null, workAheadAllowed: false },
  lines: [newLine()],
});

const isBlank = ({ details, lines }, today) =>
  !details.name.trim() && !details.description.trim() && !details.familyMemberId && !details.choreId && !details.targetEndDate && details.startDate === today && !lines.some((line) => line.title.trim());

/**
 * `entry` is the series as the database has it, and there is none while a new one has not been saved. Answers with the
 * `draft`, or `null` until it has been read; `change(draft => draft)`; `save()`, which answers whether the database now
 * has it; and how saving stands. A new series with nothing in it is not saved, unless `save` is told to.
 */
export function useSeriesDraft({ seriesId, entry, isReady, today }) {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState({ isSaving: false, problem: '' });
  const held = useRef({ draft: null, isChanged: false, isStored: false, entry: null, wasThere: false, saving: null, timer: null, recordedAt: 0, today }).current;
  held.today = today;

  const show = useCallback((next) => {
    held.draft = next;
    setDraft(next);
  }, [held]);

  useEffect(() => {
    if (!isReady) return;
    held.entry = entry || null;
    if (entry) {
      held.isStored = true;
      held.wasThere = true;
    }
    if (held.isChanged || held.saving) return;
    if (entry) show(draftOf(entry));
    else if (!held.draft) show(blankDraft(today));
  }, [entry, held, isReady, show, today]);

  const save = useCallback(async ({ evenBlank = false } = {}) => {
    clearTimeout(held.timer);
    while (held.saving) await held.saving.catch(() => undefined);
    // One deleted on another device is not brought back.
    if (!held.draft || (held.wasThere && !held.entry)) return false;
    if (held.isStored && !held.isChanged) return true;
    if (!held.isStored && !evenBlank && isBlank(held.draft, held.today)) return false;

    held.isChanged = false;
    setSaving({ isSaving: true, problem: '' });
    held.saving = saveTaskSeries(seriesId, held.draft.details, held.draft.lines, { recordHistory: Date.now() - held.recordedAt > HISTORY_EVERY_MS });
    try {
      const { historyRecorded } = await held.saving;
      if (historyRecorded) held.recordedAt = Date.now();
      held.isStored = true;
      setSaving({ isSaving: false, problem: '' });
      return true;
    } catch (problem) {
      held.isChanged = true;
      setSaving({ isSaving: false, problem: problem?.message || 'Please try again.' });
      return false;
    } finally {
      held.saving = null;
    }
  }, [held, seriesId]);

  const change = useCallback((next) => {
    const changed = next(held.draft);
    if (changed === held.draft) return;
    held.isChanged = true;
    show(changed);
    clearTimeout(held.timer);
    held.timer = setTimeout(() => void save(), SAVE_AFTER_MS);
  }, [held, save, show]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void save();
    });
    return () => {
      subscription.remove();
      void save();
    };
  }, [save]);

  return { draft, change, save, ...saving };
}
