export type IdentifierPrefix =
  | 'AU'
  | 'AE'
  | 'IA'
  | 'AD'
  | 'IS'
  | 'WP'
  | 'FN'
  | 'AF'
  | 'AL'
  | 'PBC';

export function formatIdentifier(
  prefix: IdentifierPrefix,
  sequence: number,
  width = 4
): string {
  const safeSequence = Number.isInteger(sequence) && sequence > 0 ? sequence : 1;
  return `${prefix}-${String(safeSequence).padStart(width, '0')}`;
}

export function formatYearIdentifier(
  prefix: IdentifierPrefix,
  year: number,
  sequence: number
): string {
  const safeYear = Number.isInteger(year) ? year : new Date().getUTCFullYear();
  return `${prefix}-${safeYear}-${String(sequence).padStart(3, '0')}`;
}

export function nextIdentifierSequence(records: Array<{ id?: string; code?: string; ref?: string }>, prefix: IdentifierPrefix): number {
  const pattern = new RegExp(`^${prefix}-`, 'i');
  const numbers = records
    .flatMap((record) => [record.id, record.code, record.ref])
    .filter((value): value is string => Boolean(value))
    .filter((value) => pattern.test(value))
    .map((value) => {
      const matches = value.match(/(\d+)/g);
      return matches ? Number(matches[matches.length - 1]) : 0;
    });
  return Math.max(0, ...numbers) + 1;
}

export function normalizeLegacyIdentifier(
  value: string | undefined,
  prefix: IdentifierPrefix,
  fallbackSequence: number
): string {
  if (!value) return formatIdentifier(prefix, fallbackSequence);
  if (value.startsWith(`${prefix}-`)) return value;
  const lastNumber = value.match(/(\d+)/g)?.at(-1);
  return formatIdentifier(prefix, lastNumber ? Number(lastNumber) : fallbackSequence);
}

export function normalizeYearIdentifier(
  value: string | undefined,
  prefix: 'AE',
  year: number,
  fallbackSequence: number
): string {
  if (!value) return formatYearIdentifier(prefix, year, fallbackSequence);
  if (/^AE-\d{4}-\d{3}$/.test(value)) return value;
  const numbers = value.match(/(\d+)/g);
  if (!numbers) return formatYearIdentifier(prefix, year, fallbackSequence);
  const sequence = numbers.length > 1 ? Number(numbers[numbers.length - 1]) : fallbackSequence;
  return formatYearIdentifier(prefix, year, sequence);
}

export function nextUniqueYearIdentifier(
  records: Array<{ id?: string; ref?: string; year?: number }>,
  prefix: 'AE',
  year: number
): string {
  const safeYear = Number.isInteger(year) ? year : new Date().getUTCFullYear();
  const existingRefs = new Set<string>();
  let maxSeq = 0;

  for (const record of records) {
    for (const raw of [record.ref, record.id]) {
      if (!raw) continue;
      const trimmed = raw.trim();
      existingRefs.add(trimmed.toUpperCase());
      const match = trimmed.match(new RegExp(`^(?:${prefix}|AUD)-(${safeYear})-(\\d+)$`, 'i'));
      if (match) {
        existingRefs.add(formatYearIdentifier(prefix, safeYear, Number(match[2])).toUpperCase());
        existingRefs.add(`AUD-${safeYear}-${String(Number(match[2])).padStart(3, '0')}`.toUpperCase());
        if (Number(match[2]) > maxSeq) maxSeq = Number(match[2]);
      }
    }
  }

  let seq = maxSeq + 1;
  while (
    existingRefs.has(formatYearIdentifier(prefix, safeYear, seq).toUpperCase()) ||
    existingRefs.has(`AUD-${safeYear}-${String(seq).padStart(3, '0')}`.toUpperCase())
  ) {
    seq += 1;
  }
  return formatYearIdentifier(prefix, safeYear, seq);
}

export function createUniqueRecordId(prefix: string): string {
  const cleanPrefix = prefix.trim().toLowerCase() || 'rec';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${cleanPrefix}-${Date.now().toString(36)}-${rand}`;
}

export function createActivityLogId(): string {
  return createUniqueRecordId('act');
}

export interface NumberingSchemeRule {
  prefix: string;
  separator: string;
  includeYear: boolean;
  digits: number;
}

export interface NumberingConfig {
  audit: NumberingSchemeRule;
  workingNote: NumberingSchemeRule;
  finding: NumberingSchemeRule;
  issue: NumberingSchemeRule;
  report: NumberingSchemeRule;
}

export const DEFAULT_NUMBERING_CONFIG: NumberingConfig = {
  audit: { prefix: 'AE', separator: '-', includeYear: true, digits: 3 },
  workingNote: { prefix: 'WP', separator: '-', includeYear: false, digits: 4 },
  finding: { prefix: 'FN', separator: '-', includeYear: false, digits: 4 },
  issue: { prefix: 'IS', separator: '-', includeYear: false, digits: 4 },
  report: { prefix: 'IA', separator: '-', includeYear: true, digits: 3 },
};

let activeNumberingConfig: NumberingConfig = DEFAULT_NUMBERING_CONFIG;

export function getNumberingConfig(): NumberingConfig {
  try {
    const raw = localStorage.getItem('ams_master_numbering_config');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<NumberingConfig>;
      activeNumberingConfig = {
        audit: { ...DEFAULT_NUMBERING_CONFIG.audit, ...(parsed.audit ?? {}) },
        workingNote: { ...DEFAULT_NUMBERING_CONFIG.workingNote, ...(parsed.workingNote ?? {}) },
        finding: { ...DEFAULT_NUMBERING_CONFIG.finding, ...(parsed.finding ?? {}) },
        issue: { ...DEFAULT_NUMBERING_CONFIG.issue, ...(parsed.issue ?? {}) },
        report: { ...DEFAULT_NUMBERING_CONFIG.report, ...(parsed.report ?? {}) },
      };
    }
  } catch {
    // ignore storage failures
  }
  return activeNumberingConfig;
}

export function setNumberingConfig(config: NumberingConfig): void {
  activeNumberingConfig = {
    audit: { ...DEFAULT_NUMBERING_CONFIG.audit, ...(config.audit ?? {}) },
    workingNote: { ...DEFAULT_NUMBERING_CONFIG.workingNote, ...(config.workingNote ?? {}) },
    finding: { ...DEFAULT_NUMBERING_CONFIG.finding, ...(config.finding ?? {}) },
    issue: { ...DEFAULT_NUMBERING_CONFIG.issue, ...(config.issue ?? {}) },
    report: { ...DEFAULT_NUMBERING_CONFIG.report, ...(config.report ?? {}) },
  };
  try {
    localStorage.setItem('ams_master_numbering_config', JSON.stringify(activeNumberingConfig));
  } catch {
    // ignore storage failures
  }
}

export function formatConfiguredIdentifier(
  kind: keyof NumberingConfig,
  sequence: number,
  year = new Date().getUTCFullYear()
): string {
  const cfg = getNumberingConfig()[kind];
  const prefix = (cfg.prefix || DEFAULT_NUMBERING_CONFIG[kind].prefix).trim().toUpperCase();
  const sep = cfg.separator ?? '-';
  const digits = Math.max(2, Math.min(6, Number(cfg.digits) || 3));
  const safeSeq = Number.isFinite(sequence) && sequence > 0 ? Math.floor(sequence) : 1;
  const seqPart = String(safeSeq).padStart(digits, '0');
  const yearPart = cfg.includeYear ? `${sep}${year}` : '';
  return kind === 'report'
    ? `${prefix}${yearPart}${sep}${seqPart}-RPT`
    : `${prefix}${yearPart}${sep}${seqPart}`;
}
