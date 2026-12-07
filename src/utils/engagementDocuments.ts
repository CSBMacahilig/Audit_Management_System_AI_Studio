/**
 * Pre-fieldwork document templates for the engagement cockpit
 * (NL, TA, TL, DRL) plus Word export helpers.
 */
import type { AuditEngagement, PreFieldworkDocKey } from '../data/auditData';
import { toDateInputValue } from './date';
import { ensureIsoEngagementDates } from './engagementWorkflow';

export interface Letterhead {
  orgName: string;
  iaUnit: string;
}

export const DEFAULT_LETTERHEAD: Letterhead = {
  orgName: 'City Savings Bank',
  iaUnit: 'Internal Audit Division',
};

export interface CockpitDocDef {
  key: PreFieldworkDocKey;
  title: string;
  recipient: string;
  templateName: string;
}

export const COCKPIT_DOCS: CockpitDocDef[] = [
  { key: 'NL', title: 'Notification letter to management', recipient: 'Auditee management', templateName: 'Standard notification letter' },
  { key: 'TA', title: 'Audit team assignment memo', recipient: 'Audit team', templateName: 'Standard team assignment memo' },
  { key: 'TL', title: 'Audit timeline & work schedule', recipient: 'Auditee and audit team', templateName: 'Standard timeline & work schedule' },
  { key: 'DRL', title: 'Document request list', recipient: 'Auditee management', templateName: 'Standard document request list' },
];

export function getDocDef(key: PreFieldworkDocKey): CockpitDocDef {
  return COCKPIT_DOCS.find((d) => d.key === key) ?? COCKPIT_DOCS[0];
}

/** e.g. AE-2026-001 + NL -> IA-2026-001-NL */
export function docCode(eng: AuditEngagement, key: PreFieldworkDocKey): string {
  return `${eng.ref.replace(/^(AE|AUD)-/i, 'IA-')}-${key}`;
}

export function defaultSubject(eng: AuditEngagement, key: PreFieldworkDocKey): string {
  switch (key) {
    case 'NL':
      return `Notice of internal audit – ${eng.title}`;
    case 'TA':
      return `Audit team assignment – ${eng.title}`;
    case 'TL':
      return `Audit timeline and work schedule – ${eng.title}`;
    case 'DRL':
      return `Request for documents – ${eng.title}`;
  }
}

/** Number of Monday–Friday days between two ISO dates, inclusive. */
export function countWorkDays(startIso: string, endIso: string): number {
  const start = toDateInputValue(startIso);
  const end = toDateInputValue(endIso);
  if (!start || !end) return 0;
  const cursor = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  if (last < cursor) return 0;
  let days = 0;
  while (cursor <= last) {
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) days += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export function longDate(value?: string): string {
  const iso = toDateInputValue(value);
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

const MISSING = (label: string) => `[${label}]`;

export function buildDocumentText(
  eng: AuditEngagement,
  key: PreFieldworkDocKey,
  letterhead: Letterhead
): string {
  const doc = eng.preFieldworkDocs?.[key];
  const issued = longDate(doc?.issueDate || today());
  const subject = doc?.subject?.trim() || defaultSubject(eng, key);
  const { startIso, endIso } = ensureIsoEngagementDates(eng);
  const period = `${longDate(startIso)} to ${longDate(endIso)}`;
  const team = eng.teamMembers ?? [];
  const milestones = eng.workflowMilestones ?? [];
  const signer = doc?.signer?.trim() || MISSING('Signatory');
  const notedBy = doc?.notedBy?.trim();
  const entrance = milestones.find((m) => m.key === 'entrance');
  const drlDue = doc?.drlDue || eng.preFieldworkDocs?.DRL?.drlDue;
  const teamLines = team.length
    ? team.map((m) => `  • ${m.name} – ${m.role}`).join('\n')
    : `  ${MISSING('No team assigned yet')}`;

  if (key === 'NL') {
    const addressee = eng.addresseeName?.trim() || MISSING('Addressee – set in Details');
    return [
      issued,
      '',
      addressee,
      eng.addresseeTitle?.trim() || '',
      letterhead.orgName,
      '',
      `Subject: ${subject}`,
      '',
      `Dear ${eng.addresseeName?.trim() || 'Sir/Madam'}:`,
      '',
      `In line with the approved annual audit plan, the ${letterhead.iaUnit} will conduct the ${eng.title} (${eng.ref}) covering ${eng.entityName} for the period ${period}.`,
      '',
      'Objectives',
      eng.objectives?.trim() || MISSING('Objectives – set in Details'),
      '',
      'Scope',
      eng.scope?.trim() || MISSING('Scope – set in Details'),
      '',
      'Audit team',
      teamLines,
      '',
      entrance?.startDate
        ? `An entrance meeting is scheduled on ${longDate(entrance.startDate)}.`
        : 'The date of the entrance meeting will be communicated separately.',
      drlDue
        ? `Please make the documents in the attached request list available on or before ${longDate(drlDue)} and designate a contact person for the engagement.`
        : 'Please make the documents in the attached request list available and designate a contact person for the engagement.',
      '',
      'Thank you for your cooperation.',
      '',
      'Respectfully,',
      '',
      signer,
      ...(notedBy ? ['', `Noted by: ${notedBy}`] : []),
      ...(eng.copyFurnished?.trim() ? ['', `cc: ${eng.copyFurnished.trim()}`] : []),
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === '' && idx > 0) )
      .join('\n');
  }

  if (key === 'TA') {
    const totalHours = team.reduce((sum, m) => sum + (Number(m.hours) || 0), 0);
    return [
      issued,
      '',
      'MEMORANDUM',
      '',
      `TO:        ${team.length ? team.map((m) => m.name).join(', ') : MISSING('Audit team')}`,
      `FROM:      ${signer}`,
      `SUBJECT:   ${subject}`,
      '',
      `You are assigned to the ${eng.title} (${eng.ref}) covering ${eng.entityName}, scheduled ${period}.`,
      '',
      'Assignments',
      team.length
        ? team.map((m) => `  • ${m.name} – ${m.role} – ${m.hours || 0} hours`).join('\n')
        : `  ${MISSING('No team assigned yet')}`,
      `  Total assigned hours: ${totalHours}`,
      '',
      'Each team member must declare independence before fieldwork begins and must report any conflict of interest to the Audit-in-charge immediately.',
      '',
      signer,
      ...(notedBy ? ['', `Noted by: ${notedBy}`] : []),
    ].join('\n');
  }

  if (key === 'TL') {
    return [
      issued,
      '',
      `Subject: ${subject}`,
      '',
      `Engagement: ${eng.title} (${eng.ref})`,
      `Auditable entity: ${eng.entityName}`,
      `Audit period: ${period}`,
      '',
      'Schedule',
      milestones.length
        ? milestones
            .map((m, i) => {
              const s = toDateInputValue(m.startDate);
              const e = toDateInputValue(m.endDate);
              const dates = s === e ? longDate(s) : `${longDate(s)} – ${longDate(e)}`;
              return `  ${i + 1}. ${m.label} | ${dates} | ${m.owner}`;
            })
            .join('\n')
        : `  ${MISSING('Timeline not built yet')}`,
      '',
      'Dates may move if the engagement is rescheduled; any change will be communicated in writing.',
      '',
      signer,
      ...(notedBy ? ['', `Noted by: ${notedBy}`] : []),
    ].join('\n');
  }

  const items = doc?.drlItems ?? [];
  return [
    issued,
    '',
    `Subject: ${subject}`,
    '',
    `For the ${eng.title} (${eng.ref}), please provide the documents below${drlDue ? ` on or before ${longDate(drlDue)}` : ''}.`,
    '',
    items.length ? items.map((item, i) => `  ${i + 1}. ${item}`).join('\n') : `  ${MISSING('No items listed yet')}`,
    '',
    'Please submit the documents through the auditee portal or to the Audit-in-charge.',
    '',
    signer,
    ...(notedBy ? ['', `Noted by: ${notedBy}`] : []),
  ].join('\n');
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function documentToWordHtml(
  eng: AuditEngagement,
  key: PreFieldworkDocKey,
  text: string,
  letterhead: Letterhead,
  status: string
): string {
  const body = text
    .split('\n')
    .map((line) => `<p style="margin:0 0 4pt 0;white-space:pre-wrap">${escapeHtml(line) || '&nbsp;'}</p>`)
    .join('');
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${escapeHtml(docCode(eng, key))}</title></head><body style="font-family:Georgia,'Times New Roman',serif;font-size:11pt">
<h2 style="text-align:center;margin:0">${escapeHtml(letterhead.orgName)}</h2>
<p style="text-align:center;margin:0 0 6pt 0">${escapeHtml(letterhead.iaUnit)}</p>
<hr/>
<p style="text-align:right;margin:0 0 8pt 0">${escapeHtml(docCode(eng, key))}${status === 'Draft' ? ' (DRAFT)' : ''}</p>
${body}
</body></html>`;
}

export function documentFileName(eng: AuditEngagement, key: PreFieldworkDocKey, extension = 'doc'): string {
  return `${docCode(eng, key)}.${extension}`;
}
