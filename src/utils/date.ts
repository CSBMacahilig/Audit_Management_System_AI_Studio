const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const FULL_TEXT_DATE_PATTERN = /^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/i;
const MONTHS = [
  'jan', 'feb', 'mar', 'apr', 'may', 'jun',
  'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
];

export function toDateInputValue(value?: string | null): string {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return '';

  const isoMatch = trimmed.match(ISO_DATE_PATTERN);
  if (isoMatch) {
    const [, year, month, day] = isoMatch;
    const date = new Date(Number(year), Number(month) - 1, Number(day));
    if (
      date.getFullYear() === Number(year) &&
      date.getMonth() === Number(month) - 1 &&
      date.getDate() === Number(day)
    ) {
      return trimmed;
    }
    return '';
  }

  const textMatch = trimmed.match(FULL_TEXT_DATE_PATTERN);
  if (!textMatch) return '';
  const [, dayText, monthText, yearText] = textMatch;
  const monthIndex = MONTHS.indexOf(monthText.slice(0, 3).toLowerCase());
  if (monthIndex < 0) return '';
  const dayNumber = Number(dayText);
  const yearNumber = Number(yearText);
  const date = new Date(yearNumber, monthIndex, dayNumber);
  if (
    date.getFullYear() !== yearNumber ||
    date.getMonth() !== monthIndex ||
    date.getDate() !== dayNumber
  ) {
    return '';
  }

  const year = String(yearNumber);
  const month = String(monthIndex + 1).padStart(2, '0');
  const day = String(dayNumber).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDateForDisplay(value?: string | null): string {
  const dateInputValue = toDateInputValue(value);
  if (!dateInputValue) return value?.trim() ?? '';
  const [year, month, day] = dateInputValue.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function parseFlexibleDateToIso(
  value?: string | null,
  fallbackYear = new Date().getFullYear()
): string {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return '';

  const isoPrefix = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoPrefix) {
    const valid = toDateInputValue(isoPrefix[1]);
    if (valid) return valid;
  }

  const direct = toDateInputValue(trimmed);
  if (direct) return direct;

  // Handle "23 Nov" / "15 Sept" / "4 Mar" without explicit year
  const shortDayMonth = trimmed.match(/^(\d{1,2})\s+([a-z]+)$/i);
  if (shortDayMonth) {
    const [, dStr, mStr] = shortDayMonth;
    const monthIndex = MONTHS.indexOf(mStr.slice(0, 3).toLowerCase());
    if (monthIndex >= 0) {
      const candidate = `${fallbackYear}-${String(monthIndex + 1).padStart(2, '0')}-${String(Number(dStr)).padStart(2, '0')}`;
      if (toDateInputValue(candidate)) return candidate;
    }
  }

  // Handle "Nov 23, 2026" or "Nov 23"
  const monthFirst = trimmed.match(/^([a-z]+)\s+(\d{1,2})(?:,?\s*(\d{4}))?$/i);
  if (monthFirst) {
    const [, mStr, dStr, yStr] = monthFirst;
    const monthIndex = MONTHS.indexOf(mStr.slice(0, 3).toLowerCase());
    if (monthIndex >= 0) {
      const yNum = yStr ? Number(yStr) : fallbackYear;
      const candidate = `${yNum}-${String(monthIndex + 1).padStart(2, '0')}-${String(Number(dStr)).padStart(2, '0')}`;
      if (toDateInputValue(candidate)) return candidate;
    }
  }

  // Handle YYYY/MM/DD or MM/DD/YYYY
  const slashMatch = trimmed.match(/^(\d{1,4})\/(\d{1,2})\/(\d{1,4})$/);
  if (slashMatch) {
    const [, a, b, c] = slashMatch;
    if (a.length === 4) {
      const candidate = `${a}-${b.padStart(2, '0')}-${c.padStart(2, '0')}`;
      if (toDateInputValue(candidate)) return candidate;
    } else if (c.length === 4) {
      const candidate = `${c}-${a.padStart(2, '0')}-${b.padStart(2, '0')}`;
      if (toDateInputValue(candidate)) return candidate;
    }
  }

  return '';
}

