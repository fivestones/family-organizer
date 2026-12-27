import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { formatBalances } from '../../../../../lib/money-format';
import { currencyName, defineUnit, saveSetting, useCurrencies, useSetting, useUnitDefinitions } from '../../../lib/data';
import { Chips, Field, Words } from '../../finance/fields';
import { FormSheet } from '../../finance/FormSheet';
import { useGoing } from '../../messages/going';
import { useSession } from '../../session';
import { Button, Pill } from '../../tasks/pieces';
import { Notice, Section, Toggle, useMoreStyles } from '../pieces';

/** The ones there is a switch for, as on the web. */
const SWITCHES = [
  { code: 'USD', name: 'United States Dollar (USD)' },
  { code: 'NPR', name: 'Nepali Rupee (NPR)' },
];

/** A phone does not know every currency's name. */
const asChoice = (code) => ({ value: code, label: code, meta: currencyName(code) === code ? undefined : currencyName(code) });

const saving = (save) => save.catch((problem) => Alert.alert('Could not save that', problem?.message || 'Please try again.'));

/** The currency every money form starts from, and the others the family uses beside it. */
export function Currencies() {
  const { styles } = useMoreStyles();
  const { frozen } = useSession();
  const currencies = useCurrencies();
  const enabled = useSetting('enabledCurrencies');
  const [lastOne, setLastOne] = useState(null);
  const error = currencies.error || enabled.error;
  if (error) return <Notice title="Could not load the currencies">{error.message}</Notice>;
  if (currencies.isLoading || enabled.isLoading) return null;
  const { main, money, isChosen } = currencies.data;

  function toggle(code) {
    const next = enabled.data.includes(code) ? enabled.data.filter((other) => other !== code) : [...enabled.data, code];
    setLastOne(next.length === 0 ? code : null);
    if (next.length > 0) void saving(saveSetting('enabledCurrencies', next));
  }

  return (
    <Section title="Currencies" about="Every money form starts in the main currency, and balances list it first." testID="settings-currencies">
      <Text style={styles.label}>Main currency</Text>
      <Chips testID="settings-main-currency" options={money.map(asChoice)} chosen={main} onChoose={(code) => { if (!frozen) void saving(saveSetting('mainCurrency', code)); }} />
      {isChosen ? null : <Text style={styles.meta}>Suggested for now. Choose one to keep it.</Text>}
      {SWITCHES.map(({ code, name }) => (
        <View key={code}>
          <Toggle testID={`settings-currency-${code}`} title={name} value={enabled.data.includes(code)} disabled={frozen} onChange={() => toggle(code)} />
          {lastOne === code ? <Text style={styles.error}>At least one has to stay on.</Text> : null}
        </View>
      ))}
    </Section>
  );
}

const example = (unit) => formatBalances({ [unit.code]: (unit.decimalPlaces ?? (unit.isMonetary ? 2 : 0)) > 0 ? 12.5 : 12 }, [unit]);

/** The currencies and points that have a symbol of their own, and making one. */
export function Units() {
  const { styles } = useMoreStyles();
  const { frozen } = useSession();
  const { data: units, isLoading, error } = useUnitDefinitions();
  const [isAdding, setAdding] = useState(false);
  return (
    <>
      <Section
        title="Units"
        about="Currencies and points, as they are written in balances and rewards."
        testID="settings-units"
        action={<Button label="Add Unit" disabled={frozen} onPress={() => setAdding(true)} />}
      >
        {error ? <Text style={styles.error}>{error.message}</Text> : null}
        {!isLoading && !error && units.length === 0 ? <Text style={styles.body}>None yet. Money is written with its usual symbol without one.</Text> : null}
        {units.map((unit) => (
          <View key={unit.id} testID={`settings-unit-${unit.code}`} style={styles.between}>
            <View style={styles.copy}>
              <Text style={styles.label}>{unit.name} ({unit.code})</Text>
              <Text style={styles.meta}>Written {example(unit)}</Text>
            </View>
            <Pill label={unit.isMonetary ? 'Money' : 'Points'} tone={unit.isMonetary ? 'success' : 'accent'} />
          </View>
        ))}
      </Section>
      {isAdding ? <UnitForm units={units} onClose={() => setAdding(false)} /> : null}
    </>
  );
}

const PLACEMENTS = [{ value: 'before', label: 'Before the amount' }, { value: 'after', label: 'After the amount' }];

function UnitForm({ units, onClose }) {
  const { styles } = useMoreStyles();
  const sheet = useGoing(onClose);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [isMonetary, setMonetary] = useState(true);
  const [decimals, setDecimals] = useState('2');
  const [placement, setPlacement] = useState('before');
  const [isSpaced, setSpaced] = useState(false);
  const places = Number(decimals);
  const unit = { code: code.trim().toUpperCase(), name: name.trim(), symbol: symbol.trim(), isMonetary, decimalPlaces: places, symbolPlacement: placement, symbolSpacing: isSpaced };
  const reason = unit.code.length < 2 ? 'Give it a short code, such as XP'
    : units.some((other) => other.code === unit.code) ? `There is a unit called ${unit.code} already`
    : !unit.name ? 'Give it a name'
    : !unit.symbol ? 'Give it a symbol'
    : !decimals.trim() || !Number.isInteger(places) || places < 0 || places > 6 ? 'Decimal places are from 0 to 6'
    : null;

  return (
    <FormSheet name="unit" sheet={sheet} title="New Unit" about={`Written ${reason ? '' : example(unit)}`} submitLabel="Create" reason={reason} onSubmit={() => defineUnit(unit)}>
      <Field label="Code">
        <Words testID="unit-code" accessibilityLabel="Code" autoCapitalize="characters" autoCorrect={false} maxLength={8} placeholder="XP" value={code} onChangeText={setCode} />
      </Field>
      <Field label="Name">
        <Words testID="unit-name" accessibilityLabel="Name" placeholder="Experience points" value={name} onChangeText={setName} />
      </Field>
      <Field label="Symbol">
        <Words testID="unit-symbol" accessibilityLabel="Symbol" autoCorrect={false} placeholder="★" value={symbol} onChangeText={setSymbol} />
      </Field>
      <View style={styles.card}>
        <Toggle
          title="It is money"
          about="Turn this off for points, stars, hours, and other rewards."
          value={isMonetary}
          onChange={(next) => {
            setMonetary(next);
            setDecimals(next ? '2' : '0');
            setPlacement(next ? 'before' : 'after');
          }}
        />
        <Toggle title="A space beside the symbol" value={isSpaced} onChange={setSpaced} />
      </View>
      <Field label="Symbol goes">
        <Chips testID="unit-placement" options={PLACEMENTS} chosen={placement} onChoose={setPlacement} />
      </Field>
      <Field label="Decimal places">
        <Words testID="unit-decimals" accessibilityLabel="Decimal places" keyboardType="number-pad" value={decimals} onChangeText={setDecimals} />
      </Field>
    </FormSheet>
  );
}
