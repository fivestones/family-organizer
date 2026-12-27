import React, { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { buildMemberColorMap, findSimilarMemberColors, getReadableTextColor, MEMBER_COLOR_SWATCHES, pickRandomMemberColor } from '../../../../../lib/family-member-colors';
import { AvatarPhotoImage } from '../../../components/AvatarPhotoImage';
import { addFamilyMember, ensureFirstEnvelope, isLastParentOnLogin, isOnlyParent, setMemberPin, signOutEverywhere, updateFamilyMember } from '../../../lib/data';
import { spacing, withAlpha } from '../../../theme/tokens';
import { Chips, Field, Words } from '../../finance/fields';
import { FormSheet } from '../../finance/FormSheet';
import { useGoing } from '../../messages/going';
import { createInitials } from '../../names';
import { useSession } from '../../session';
import { Button } from '../../tasks/pieces';
import { Toggle, useMoreStyles } from '../pieces';
import { choosePhoto, forgetPhoto, uploadPhoto } from './photo';

const ROLES = [{ value: 'child', label: 'Kid' }, { value: 'parent', label: 'Parent' }];
const inWords = (names) => (names.length < 3 ? names.join(' and ') : `${names[0]}, ${names[1]}, and ${names.length - 2} more`);

/**
 * Someone new, or a change to someone. A photo and a PIN are kept by the server, so each needs a connection. When one
 * is refused, what was saved before it stays saved, and pressing the button again goes on from there.
 */
export function MemberForm({ member, onRemove, onClose }) {
  const { colors, styles } = useMoreStyles();
  const own = useMemo(() => createStyles(colors), [colors]);
  const sheet = useGoing(onClose);
  const { family, member: self, snapshot } = useSession();
  const { device } = snapshot;
  const memberColors = useMemo(() => buildMemberColorMap(family), [family]);
  const [name, setName] = useState(member?.name ?? '');
  const [email, setEmail] = useState(member?.email ?? '');
  const [role, setRole] = useState(member?.role ?? 'child');
  const [pin, setPin] = useState('');
  const [isOnLogin, setOnLogin] = useState(member?.showOnLogin ?? true);
  const [color, setColor] = useState(() => (member ? memberColors[member.id] : pickRandomMemberColor(Object.values(memberColors))));
  // The photo as it will be: one chosen from the phone, `null` for none, and otherwise as it is.
  const [photo, setPhoto] = useState(undefined);
  const [photoProblem, setPhotoProblem] = useState('');
  const [loggedOut, setLoggedOut] = useState('');
  // The web can choose any color at all, and one it chose stays among these.
  const [swatches] = useState(() => (MEMBER_COLOR_SWATCHES.some(({ value }) => value === color) ? MEMBER_COLOR_SWATCHES : [{ value: color, label: 'The color they have' }, ...MEMBER_COLOR_SWATCHES]));
  const added = useRef(null);
  const uploaded = useRef(null);

  const others = family.filter(({ id }) => id !== (member?.id ?? added.current)).map((other) => ({ id: other.id, name: other.name, color: memberColors[other.id] }));
  const alike = findSimilarMemberColors(color, others).map(({ memberName }) => memberName);
  const mustBeParent = Boolean(member) && isOnlyParent(member.id, family);
  const mustBeOnLogin = Boolean(member) && isLastParentOnLogin(member.id, family);
  const isSelf = Boolean(member) && member.id === self?.id;
  const reason = !name.trim() ? 'Give them a name' : pin && !/^\d{4,6}$/.test(pin) ? 'A PIN has 4 to 6 digits' : null;

  async function save() {
    const details = { name: name.trim(), email: email.trim() || null, role, color, showOnLogin: isOnLogin || mustBeOnLogin };
    let id = member?.id ?? added.current;
    if (id) await updateFamilyMember(id, details);
    else {
      const { showOnLogin, ...rest } = details;
      id = await addFamilyMember(rest);
      added.current = id;
      if (!showOnLogin) await updateFamilyMember(id, { showOnLogin });
    }
    if (photo !== undefined) {
      if (photo && uploaded.current?.uri !== photo.uri) uploaded.current = { uri: photo.uri, photoUrls: await uploadPhoto(device, id, photo) };
      await updateFamilyMember(id, { photoUrls: photo ? uploaded.current.photoUrls : null });
      if (member?.photoUrls) void forgetPhoto(device, member.photoUrls);
    }
    if (pin) await setMemberPin(id, pin);
    // Without a connection this is left for the Finance tab, which makes one for anyone who has none.
    if (!member) void ensureFirstEnvelope(id).catch(() => undefined);
  }

  async function pickPhoto() {
    setPhotoProblem('');
    try {
      const chosen = await choosePhoto();
      if (chosen) setPhoto(chosen);
    } catch (problem) {
      setPhotoProblem(problem?.message || 'That photo could not be opened.');
    }
  }

  async function logOutEverywhere() {
    setLoggedOut('Logging out…');
    try {
      await signOutEverywhere(member.id);
      setLoggedOut(isSelf ? 'You are logged out on every other device.' : `${member.name} is logged out on every device.`);
    } catch (problem) {
      setLoggedOut(problem?.message || 'That could not be done.');
    }
  }

  const initials = <View style={[own.photo, own.noPhoto, { backgroundColor: withAlpha(color, 0.18) }]}><Text style={own.initials}>{createInitials(name.trim() || '?')}</Text></View>;
  const hasPhoto = photo === undefined ? Boolean(member?.photoUrls) : Boolean(photo);

  return (
    <FormSheet name="member" sheet={sheet} title={member ? 'Edit Member' : 'New Member'} about={member ? member.name : 'They can log in once this is saved'} submitLabel={member ? 'Save' : 'Add'} reason={reason} onSubmit={save}>
      <View style={own.photoRow}>
        {photo ? <Image source={{ uri: photo.uri }} style={own.photo} contentFit="cover" /> : photo === null ? initials : <AvatarPhotoImage photoUrls={member?.photoUrls} preferredSize="320" style={own.photo} fallback={initials} />}
        <View style={styles.copy}>
          <View style={styles.line}>
            <Button label={hasPhoto ? 'Change Photo' : 'Add Photo'} onPress={() => void pickPhoto()} />
            {hasPhoto ? <Button label="Remove Photo" onPress={() => setPhoto(member?.photoUrls ? null : undefined)} /> : null}
          </View>
          {photoProblem ? <Text style={styles.error}>{photoProblem}</Text> : null}
        </View>
      </View>
      <Field label="Name">
        <Words testID="member-name" accessibilityLabel="Name" autoCapitalize="words" value={name} onChangeText={setName} />
      </Field>
      <Field label="Email" note="Optional">
        <Words testID="member-email" accessibilityLabel="Email" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" value={email} onChangeText={setEmail} />
      </Field>
      <Field label="Role">
        <Chips testID="member-role" options={mustBeParent ? ROLES.filter(({ value }) => value === 'parent') : ROLES} chosen={role} onChoose={setRole} />
        {mustBeParent ? <Text style={styles.meta}>A family needs a parent. Make someone else one first.</Text> : null}
      </Field>
      <Field label={member?.hasPin ? 'New PIN' : 'PIN'} note={member?.hasPin ? 'Leave it empty to keep the one they have' : '4 to 6 digits'}>
        <Words testID="member-pin" accessibilityLabel={member?.hasPin ? 'New PIN' : 'PIN'} secureTextEntry keyboardType="number-pad" textContentType="oneTimeCode" maxLength={6} value={pin} onChangeText={setPin} />
      </Field>
      <View style={styles.card}>
        <Toggle
          testID="member-on-login"
          title="Show on the login screen"
          about={mustBeOnLogin ? 'One parent always stays, so that someone can log in to change this.' : 'Turn this off for someone with no chores and no money, such as a baby. They also leave the names for checking off chores.'}
          value={isOnLogin || mustBeOnLogin}
          disabled={mustBeOnLogin}
          onChange={setOnLogin}
        />
      </View>
      <Field label="Calendar color">
        <View style={own.swatches}>
          {swatches.map((swatch) => {
            const isChosen = swatch.value === color;
            return (
              <Pressable
                key={swatch.value}
                testID={`member-color-${swatch.value.slice(1)}`}
                accessibilityRole="button"
                accessibilityLabel={swatch.label}
                accessibilityState={{ selected: isChosen }}
                onPress={() => setColor(swatch.value)}
                style={[own.swatch, { backgroundColor: swatch.value }, isChosen && own.swatchChosen]}
              >
                {isChosen ? <Ionicons name="checkmark" size={20} color={getReadableTextColor(swatch.value)} /> : null}
              </Pressable>
            );
          })}
        </View>
        {alike.length > 0 ? <Text style={[styles.meta, { color: colors.warning, fontWeight: '700' }]}>Very close to the color of {inWords(alike)}, so hard to tell apart on the calendar.</Text> : null}
      </Field>
      {member ? (
        <View style={styles.card}>
          <Text style={styles.label}>Lost a device?</Text>
          <Text style={styles.meta}>This logs {isSelf ? 'you out of every other device' : `${member.name} out of every device`}. A new PIN does too.</Text>
          <View style={styles.line}>
            <Button label={isSelf ? 'Log Out Everywhere Else' : 'Log Out Everywhere'} onPress={() => void logOutEverywhere()} />
          </View>
          {loggedOut ? <Text style={styles.body} accessibilityLiveRegion="polite">{loggedOut}</Text> : null}
        </View>
      ) : null}
      {member && !mustBeParent ? <Button kind="danger" label={`Delete ${member.name}`} onPress={() => sheet.go(() => void onRemove(member))} /> : null}
    </FormSheet>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    photoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    photo: { width: 84, height: 84, borderRadius: 42 },
    noPhoto: { alignItems: 'center', justifyContent: 'center' },
    initials: { color: colors.ink, fontSize: 28, fontWeight: '800' },
    swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    swatch: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    swatchChosen: { borderWidth: 3, borderColor: colors.ink },
  });
