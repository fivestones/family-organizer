import { format } from 'date-fns';
import { fromNepaliDay, toNepaliDay, type NepaliDay } from '@family-organizer/data/calendar/nepali';

export const NEPALI_MONTHS_COMMON_ROMAN = [
    'Baisakh',
    'Jeth',
    'Asar',
    'Saun',
    'Bhadau',
    'Asoj',
    'Kattik',
    'Mangsir',
    'Poush',
    'Magh',
    'Phagun',
    'Chait',
] as const;

export const NEPALI_MONTHS_COMMON_DEVANAGARI = [
    'वैशाख',
    'जेठ',
    'असार',
    'साउन',
    'भदौ',
    'असोज',
    'कात्तिक',
    'मंसिर',
    'पुष',
    'माघ',
    'फागुन',
    'चैत',
] as const;

const DEVANAGARI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'] as const;

export const toDevanagariDigits = (value: string | number) =>
    String(value).replace(/\d/g, (digit) => DEVANAGARI_DIGITS[Number(digit)] ?? digit);

export const formatCommonBsMonthLabel = (monthIndex: number) => {
    const devanagari = NEPALI_MONTHS_COMMON_DEVANAGARI[monthIndex] ?? '';
    const roman = NEPALI_MONTHS_COMMON_ROMAN[monthIndex] ?? '';
    return `${devanagari} (${roman})`.trim();
};

export const formatCommonBsMonthCompactLabel = (monthIndex: number) => {
    const devanagari = NEPALI_MONTHS_COMMON_DEVANAGARI[monthIndex] ?? '';
    const roman = NEPALI_MONTHS_COMMON_ROMAN[monthIndex] ?? '';
    return `${devanagari} ${roman}`.trim();
};

/** A date in Bikram Samvat. Throws for one outside the years there is a calendar for. */
export const bsDateOf = (value: Date): NepaliDay => {
    const found = toNepaliDay(format(value, 'yyyy-MM-dd'));
    if (!found) throw new RangeError('There is no Bikram Samvat calendar for this date');
    return found;
};

/** The midnight a Bikram Samvat date begins at. Throws like `bsDateOf`. */
export const dateOfBs = (value: NepaliDay): Date => {
    const day = fromNepaliDay(value);
    if (!day) throw new RangeError('There is no such Bikram Samvat date');
    return new Date(`${day}T00:00:00`);
};

export const getBsSpanMeta = (startInclusive: Date, endInclusive: Date) => {
    const start = bsDateOf(startInclusive);
    const end = bsDateOf(endInclusive);
    const startMonthLabel = formatCommonBsMonthCompactLabel(start.month);
    const endMonthLabel = formatCommonBsMonthCompactLabel(end.month);
    const startYearLabel = toDevanagariDigits(start.year);
    const endYearLabel = toDevanagariDigits(end.year);
    const sameMonth = start.year === end.year && start.month === end.month;

    return {
        monthLabel: sameMonth ? startMonthLabel : `${startMonthLabel} - ${endMonthLabel}`,
        yearLabel: startYearLabel === endYearLabel ? startYearLabel : `${startYearLabel} - ${endYearLabel}`,
    };
};

export const getGregorianSpanMeta = (startInclusive: Date, endInclusive: Date) => {
    const startMonthLabel = format(startInclusive, 'MMMM');
    const endMonthLabel = format(endInclusive, 'MMMM');
    const startYearLabel = format(startInclusive, 'yyyy');
    const endYearLabel = format(endInclusive, 'yyyy');
    const sameMonth = startMonthLabel === endMonthLabel && startYearLabel === endYearLabel;

    return {
        monthLabel: sameMonth ? startMonthLabel : `${startMonthLabel} - ${endMonthLabel}`,
        yearLabel: startYearLabel === endYearLabel ? startYearLabel : `${startYearLabel} - ${endYearLabel}`,
    };
};

export const getBsMonthMeta = (value: Date) => {
    const { year, month, date } = bsDateOf(value);
    return {
        year,
        monthIndex: month,
        day: date,
        dayDevanagari: toDevanagariDigits(date),
        monthLabel: formatCommonBsMonthLabel(month),
        yearDevanagari: toDevanagariDigits(year),
    };
};
