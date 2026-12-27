import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { GRADE_KIND_LABELS, GRADE_KIND_PRESETS, US_LETTER_GRADE_STEPS } from '../../../../../lib/grade-utils';
import { addGradeType, removeGradeType, setDefaultGradeType, updateGradeType, useGradeTypes } from '../../../lib/data';
import { confirm } from '../../checkoff';
import { Chips, Field, Words } from '../../finance/fields';
import { FormSheet } from '../../finance/FormSheet';
import { useGoing } from '../../messages/going';
import { useSession } from '../../session';
import { Button, Chip, Pill } from '../../tasks/pieces';
import { Section, useMoreStyles } from '../pieces';

const tell = (problem) => Alert.alert('Could not save that', problem?.message || 'Please try again.');

/** The ways a task is graded: a percentage, letters, stars, or in words. */
export function GradeTypes() {
  const { styles } = useMoreStyles();
  const { frozen } = useSession();
  const { data: types, isLoading, error } = useGradeTypes();
  const [open, setOpen] = useState(null);

  async function remove(type) {
    if (!(await confirm(`Delete ${type.name}?`, 'Grades already given with it keep their values.', 'Delete'))) return;
    await removeGradeType(type.id).catch(tell);
  }

  return (
    <>
      <Section
        title="Grade Types"
        about="How tasks are graded. The default is offered first."
        testID="settings-grade-types"
        action={<Button label="Add Type" disabled={frozen} onPress={() => setOpen({ type: null })} />}
      >
        {error ? <Text style={styles.error}>{error.message}</Text> : null}
        {!isLoading && !error && types.length === 0 ? <Text style={styles.body}>None yet. One is made the first time a task asks for a response.</Text> : null}
        {types.map((type) => (
          <View key={type.id} testID={`grade-type-${type.id}`} style={{ gap: 8 }}>
            <View style={styles.between}>
              <View style={styles.copy}>
                <Text style={styles.label}>{type.name}</Text>
                <Text style={styles.meta}>
                  {GRADE_KIND_LABELS[type.kind] ?? type.kind}
                  {type.kind === 'freeform' ? '' : ` • ${type.lowLabel} to ${type.highLabel}`}
                  {type.kind === 'letter' && type.steps ? ` • ${type.steps.length} steps` : ''}
                </Text>
              </View>
              {type.isDefault ? <Pill label="Default" tone="accent" /> : null}
            </View>
            <View style={styles.line}>
              <Chip label="Edit" accessibilityLabel={`Edit ${type.name}`} disabled={frozen} onPress={() => setOpen({ type })} />
              {type.isDefault ? null : <Chip label="Make Default" accessibilityLabel={`Make ${type.name} the default`} disabled={frozen} onPress={() => void setDefaultGradeType(type.id).catch(tell)} />}
              <Chip label="Delete" tone="danger" accessibilityLabel={`Delete ${type.name}`} disabled={frozen} onPress={() => void remove(type)} />
            </View>
          </View>
        ))}
      </Section>
      {open ? <GradeTypeForm type={open.type} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

const KINDS = Object.entries(GRADE_KIND_LABELS).map(([value, label]) => ({ value, label }));
const isNumber = (typed) => typed.trim() !== '' && Number.isFinite(Number(typed));
const asTyped = (steps) => (steps ?? []).map((step) => ({ label: step.label, value: String(step.value) }));

function GradeTypeForm({ type, onClose }) {
  const { styles } = useMoreStyles();
  const sheet = useGoing(onClose);
  const [kind, setKind] = useState(type?.kind ?? 'number');
  const preset = GRADE_KIND_PRESETS[kind];
  const [name, setName] = useState(type?.name ?? preset.name);
  const [high, setHigh] = useState({ value: String(type?.highValue ?? preset.highValue), label: type?.highLabel || preset.highLabel });
  const [low, setLow] = useState({ value: String(type?.lowValue ?? preset.lowValue), label: type?.lowLabel || preset.lowLabel });
  const [steps, setSteps] = useState(() => asTyped(type?.steps ?? (kind === 'letter' ? US_LETTER_GRADE_STEPS : null)));

  function choose(next) {
    setKind(next);
    if (next === 'letter' && steps.length === 0) setSteps(asTyped(US_LETTER_GRADE_STEPS));
    if (type) return;
    const start = GRADE_KIND_PRESETS[next];
    setName(start.name);
    setHigh({ value: String(start.highValue), label: start.highLabel });
    setLow({ value: String(start.lowValue), label: start.lowLabel });
  }

  const isScale = kind !== 'freeform';
  const reason = !name.trim() ? 'Give it a name'
    : isScale && !(isNumber(high.value) && isNumber(low.value)) ? 'The highest and lowest are numbers'
    : isScale && Number(high.value) <= Number(low.value) ? 'The highest has to be more than the lowest'
    : kind === 'letter' && steps.length === 0 ? 'Give it at least one letter'
    : kind === 'letter' && steps.some((step) => !step.label.trim() || !isNumber(step.value)) ? 'Each letter needs a name and the least it is given for'
    : null;

  const save = () => {
    const details = {
      name: name.trim(),
      kind,
      highValue: isScale ? Number(high.value) : 0,
      lowValue: isScale ? Number(low.value) : 0,
      highLabel: high.label.trim() || (isScale ? high.value : ''),
      lowLabel: low.label.trim() || (isScale ? low.value : ''),
      steps: kind === 'letter' ? steps.map((step) => ({ label: step.label.trim(), value: Number(step.value) })) : null,
    };
    return type ? updateGradeType(type.id, details) : addGradeType(details);
  };
  const changeStep = (index, change) => setSteps((all) => all.map((step, each) => (each === index ? { ...step, ...change } : step)));

  return (
    <FormSheet name="grade" sheet={sheet} title={type ? 'Edit Grade Type' : 'New Grade Type'} about={type ? 'Grades already given keep their values' : 'For grading what is handed in'} submitLabel={type ? 'Save' : 'Create'} reason={reason} onSubmit={save}>
      <Field label="Kind">
        <Chips testID="grade-kind" options={KINDS} chosen={kind} onChoose={choose} />
      </Field>
      <Field label="Name">
        <Words testID="grade-name" accessibilityLabel="Name" value={name} onChangeText={setName} />
      </Field>
      {isScale ? [['Highest', high, setHigh], ['Lowest', low, setLow]].map(([label, end, setEnd]) => (
        <Field key={label} label={label} note="Its value, and what it is called">
          <View style={styles.between}>
            <Words accessibilityLabel={`${label} value`} testID={`grade-${label.toLowerCase()}-value`} keyboardType="numbers-and-punctuation" value={end.value} onChangeText={(value) => setEnd({ ...end, value })} style={{ width: 96 }} />
            <Words accessibilityLabel={`${label} name`} testID={`grade-${label.toLowerCase()}-label`} value={end.label} onChangeText={(text) => setEnd({ ...end, label: text })} style={{ flex: 1 }} />
          </View>
        </Field>
      )) : null}
      {kind === 'letter' ? (
        <Field label="Letters" note="Each with the least it is given for">
          {steps.map((step, index) => (
            <View key={index} style={styles.between}>
              <Words accessibilityLabel={`Letter ${index + 1}`} value={step.label} onChangeText={(label) => changeStep(index, { label })} style={{ width: 96 }} />
              <Words accessibilityLabel={`Least for letter ${index + 1}`} keyboardType="numbers-and-punctuation" value={step.value} onChangeText={(value) => changeStep(index, { value })} style={{ flex: 1 }} />
              <Chip label="Remove" accessibilityLabel={`Remove letter ${step.label || index + 1}`} onPress={() => setSteps((all) => all.filter((_, each) => each !== index))} />
            </View>
          ))}
          <View style={styles.line}>
            <Chip label="Add a letter" onPress={() => setSteps((all) => [...all, { label: '', value: '' }])} />
          </View>
        </Field>
      ) : null}
    </FormSheet>
  );
}
