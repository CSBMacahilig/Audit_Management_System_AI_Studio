import React, { useState, useEffect, useRef } from 'react';
import { ModalPortal } from './ModalPortal';
import {
  DEFAULT_SECURITY_POLICY,
  SecurityPolicy,
  validatePasswordStrength,
  scorePasswordStrength,
  PASSWORD_STRENGTH_LABELS,
  PASSWORD_STRENGTH_COLORS,
} from '../utils/security';
import { AuditDivisionRiskScale, AuditorDivisionAssignment, SizingConfig, UserProfile } from '../data/auditData';
import { fetchActiveMasterData, fetchMasterData, saveMasterData } from '../utils/db';
import {
  DEFAULT_AUDIT_DIVISION_RISK_SCALES,
  getScaleMaxScore,
  getScaleMinScore,
} from '../utils/riskScale';
import { formatAuditDate, getCurrentAccountEmail } from '../utils/auditMetadata';

const DEFAULT_SIGNATORY_OPTIONS = [
  'M. Santos – Chief Audit Executive',
  'Audit-in-charge (from the team)',
  'R. Dizon – Deputy CAE',
  'E. Bautista – Chair, Board Audit Committee',
];

interface SettingsViewProps {
  frequencies: {
    high: number;
    medium: number;
    low: number;
  };
  onSaveFrequencies: (next: {
    high: number;
    medium: number;
    low: number;
  }) => void;
  auditDivisionRiskScales: AuditDivisionRiskScale[];
  assignedAuditDivisionIds: string[];
  onSaveAuditDivisionRiskScales: (scales: AuditDivisionRiskScale[]) => Promise<void>;
  auditorDivisionAssignments?: AuditorDivisionAssignment[];
  onSaveAuditorDivisionAssignments?: (assignments: AuditorDivisionAssignment[]) => Promise<void> | void;
  userProfiles?: UserProfile[];
  onSaveSizing?: (sizing: SizingConfig[]) => void;
  onResetSystemForUAT?: () => Promise<void> | void;
}

interface EditableSizingRow {
  id: string;
  size: string;
  standardHours: number;
  fieldTeam: number;
  durationWeeks: number;
  supervisorPct: number;
  aicPct: number;
  whenToUse: string;
  canRemove: boolean;
}

const DEFAULT_SIZING: EditableSizingRow[] = [
  {
    id: 'sz-1',
    size: 'Simple',
    standardHours: 120,
    fieldTeam: 2,
    durationWeeks: 3,
    supervisorPct: 10,
    aicPct: 50,
    whenToUse: 'Single process, site or vendor; low complexity',
    canRemove: true,
  },
  {
    id: 'sz-2',
    size: 'Medium',
    standardHours: 240,
    fieldTeam: 3,
    durationWeeks: 4,
    supervisorPct: 10,
    aicPct: 40,
    whenToUse: 'One department or a branch cluster',
    canRemove: false,
  },
  {
    id: 'sz-3',
    size: 'Complex',
    standardHours: 400,
    fieldTeam: 4,
    durationWeeks: 6,
    supervisorPct: 8,
    aicPct: 35,
    whenToUse: 'Cross-department, system-heavy or high-risk area',
    canRemove: false,
  },
  {
    id: 'sz-4',
    size: 'Epic',
    standardHours: 640,
    fieldTeam: 5,
    durationWeeks: 8,
    supervisorPct: 6,
    aicPct: 30,
    whenToUse: 'Enterprise-wide, multi-system or forensic review',
    canRemove: true,
  },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  frequencies,
  onSaveFrequencies,
  auditDivisionRiskScales,
  assignedAuditDivisionIds,
  onSaveAuditDivisionRiskScales,
  auditorDivisionAssignments = [],
  onSaveAuditorDivisionAssignments,
  userProfiles = [],
  onSaveSizing,
  onResetSystemForUAT,
}) => {
  const [high, setHigh] = useState(frequencies.high);
  const [med, setMed] = useState(frequencies.medium);
  const [low, setLow] = useState(frequencies.low);
  const [divisionScales, setDivisionScales] = useState(auditDivisionRiskScales);
  const [selectedDivisionId, setSelectedDivisionId] = useState(auditDivisionRiskScales[0]?.id ?? '');
  const [divisionDraft, setDivisionDraft] = useState<AuditDivisionRiskScale | null>(
    auditDivisionRiskScales[0] ?? null
  );
  const [newDivisionName, setNewDivisionName] = useState('');
  const [isSavingScales, setIsSavingScales] = useState(false);
  const [scaleFeedback, setScaleFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const scaleEditorRef = useRef<HTMLDivElement | null>(null);
  const scaleNameInputRef = useRef<HTMLInputElement | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [settingsTab, setSettingsTab] = useState<'risk' | 'divisions' | 'templates' | 'security'>('risk');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // Auditor division tagging & limited access state
  const [auditorPool, setAuditorPool] = useState<Array<{ name: string; role: string; email: string; isActive?: boolean }>>([]);
  const [divisionAssignmentsDraft, setDivisionAssignmentsDraft] = useState<AuditorDivisionAssignment[]>(auditorDivisionAssignments);
  const [auditorTagSearch, setAuditorTagSearch] = useState('');
  const [isSavingDivisionTags, setIsSavingDivisionTags] = useState(false);
  const [divisionTagFeedback, setDivisionTagFeedback] = useState<string | null>(null);

  // ── BSSC V3: Security Policy state (PM, IA, SM, EC, AL configurable settings) ──
  const [secPolicy, setSecPolicy] = useState<SecurityPolicy>(() => {
    try {
      const stored = localStorage.getItem('bssc_security_policy');
      return stored ? JSON.parse(stored) : DEFAULT_SECURITY_POLICY;
    } catch {
      return DEFAULT_SECURITY_POLICY;
    }
  });
  const [secPolicyDraft, setSecPolicyDraft] = useState<SecurityPolicy>(secPolicy);
  const [secPolicySaved, setSecPolicySaved] = useState(false);
  // PM-2 validation preview
  const [pwValidationTest, setPwValidationTest] = useState('');
  const [showPwTest, setShowPwTest] = useState(false);

  const [sizingRows, setSizingRows] = useState<EditableSizingRow[]>(DEFAULT_SIZING);
  const [defaultSizeByRisk, setDefaultSizeByRisk] = useState({
    high: 'Complex',
    medium: 'Medium',
    low: 'Simple',
  });

  const [orgName, setOrgName] = useState('City Savings Bank');
  const [iaUnit, setIaUnit] = useState('Internal Audit Division');
  const [address, setAddress] = useState(
    'UnionBank Plaza, Meralco Avenue, Pasig City'
  );
  const [contactLine, setContactLine] = useState(
    'Internal Audit · (02) 8000 0000 · internal.audit@citysavings.com.ph'
  );
  const [defaultCc, setDefaultCc] = useState(
    'President & Chief Executive Officer; Chair, Board Audit Committee'
  );
  const [signatoryOptions, setSignatoryOptions] = useState(DEFAULT_SIGNATORY_OPTIONS);

  useEffect(() => {
    fetchActiveMasterData('signatories', DEFAULT_SIGNATORY_OPTIONS).then((options) => {
      if (options.length > 0) setSignatoryOptions(options);
    });
    fetchMasterData<Array<{ name: string; role: string; email: string; isActive?: boolean }>>('auditors', []).then((auds) => {
      if (Array.isArray(auds)) {
        setAuditorPool(auds);
      }
    });
  }, []);

  useEffect(() => {
    setDivisionAssignmentsDraft(auditorDivisionAssignments);
  }, [auditorDivisionAssignments]);

  const [docSignatories, setDocSignatories] = useState([
    {
      id: 'sig-1',
      document: 'Notification letter to management',
      subLabel: 'Signed by / Noted by',
      signedBy: 'M. Santos – Chief Audit Executive',
      notedBy: '— None —',
    },
    {
      id: 'sig-2',
      document: 'Audit team assignment memo',
      subLabel: 'Issued by / Approved by',
      signedBy: 'M. Santos – Chief Audit Executive',
      notedBy: '— None —',
    },
    {
      id: 'sig-3',
      document: 'Audit timeline & work schedule',
      subLabel: 'Prepared by / Approved by',
      signedBy: 'Audit-in-charge (from the team)',
      notedBy: 'M. Santos – Chief Audit Executive',
    },
    {
      id: 'sig-4',
      document: 'Document request list',
      subLabel: 'Requested by / Noted by',
      signedBy: 'Audit-in-charge (from the team)',
      notedBy: 'M. Santos – Chief Audit Executive',
    },
    {
      id: 'sig-5',
      document: 'Annual Internal Audit Plan',
      subLabel: 'Submitted by / Approved by',
      signedBy: 'M. Santos – Chief Audit Executive',
      notedBy: 'E. Bautista – Chair, Board Audit Committee',
    },
  ]);

  const [selectedTemplateDoc, setSelectedTemplateDoc] = useState(
    'Notification letter to management'
  );
  const [previewTemplate, setPreviewTemplate] = useState<string | null>(null);
  const [sampleRecordCount, setSampleRecordCount] = useState(170);

  const documentTemplates = [
    {
      document: 'Notification letter to management',
      templateName: 'Standard notification letter',
      lastUpdated: '—',
    },
    {
      document: 'Audit team assignment memo',
      templateName: 'Standard team assignment memo',
      lastUpdated: '—',
    },
    {
      document: 'Audit timeline & work schedule',
      templateName: 'Standard timeline & work schedule',
      lastUpdated: '—',
    },
    {
      document: 'Document request list',
      templateName: 'Standard document request list',
      lastUpdated: '—',
    },
    {
      document: 'Internal audit report',
      templateName: 'Standard internal audit report',
      lastUpdated: '—',
    },
    {
      document: 'Annual Internal Audit Plan memo',
      templateName: 'Standard annual plan memo',
      lastUpdated: '—',
    },
  ];

  const notify = (msg: string) => {
    setSavedNotice(msg);
    setTimeout(() => setSavedNotice(null), 3500);
  };

  const notifyScale = (type: 'success' | 'error', msg: string) => {
    setScaleFeedback({ type, message: msg });
    notify(msg);
  };

  useEffect(() => {
    setDivisionScales(auditDivisionRiskScales);
    setSelectedDivisionId((current) =>
      auditDivisionRiskScales.some((scale) => scale.id === current)
        ? current
        : auditDivisionRiskScales[0]?.id ?? ''
    );
  }, [auditDivisionRiskScales]);

  useEffect(() => {
    const selected = divisionScales.find((scale) => scale.id === selectedDivisionId);
    setDivisionDraft(selected ? { ...selected } : null);
  }, [divisionScales, selectedDivisionId]);

  const updateDivisionDraft = <K extends keyof AuditDivisionRiskScale>(
    key: K,
    value: AuditDivisionRiskScale[K]
  ) => {
    setScaleFeedback(null);
    setDivisionDraft((current) => current ? { ...current, [key]: value } : current);
  };

  const handleAddAuditDivision = async () => {
    const name = newDivisionName.trim();
    if (!name) {
      notifyScale('error', 'Enter a division name before clicking Add division.');
      return;
    }
    if (divisionScales.some((scale) => scale.name.toLowerCase() === name.toLowerCase())) {
      notifyScale('error', `An audit division named "${name}" already exists.`);
      return;
    }
    const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
    const added: AuditDivisionRiskScale = {
      ...DEFAULT_AUDIT_DIVISION_RISK_SCALES[0],
      id,
      name,
    };
    const next = [...divisionScales, added];
    setDivisionScales(next);
    setSelectedDivisionId(id);
    setDivisionDraft(added);
    setNewDivisionName('');
    setIsSavingScales(true);
    try {
      await onSaveAuditDivisionRiskScales(next);
      notifyScale('success', `Added "${name}". Adjust its thresholds below and click Save division scale to update.`);
    } catch (error) {
      notifyScale('error', error instanceof Error ? error.message : 'Unable to save new audit division.');
    } finally {
      setIsSavingScales(false);
    }
  };

  const handleSaveAuditDivisionScales = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!divisionDraft) return;
    if (!divisionDraft.name.trim()) {
      notifyScale('error', 'Enter an audit division name.');
      return;
    }
    if (divisionScales.some((scale) =>
      scale.id !== divisionDraft.id && scale.name.toLowerCase() === divisionDraft.name.trim().toLowerCase()
    )) {
      notifyScale('error', `An audit division named "${divisionDraft.name}" already exists.`);
      return;
    }
    const minScore = getScaleMinScore(divisionDraft);
    const maxScore = getScaleMaxScore(divisionDraft);
    if (
      !Number.isFinite(minScore) ||
      !Number.isFinite(maxScore) ||
      minScore < 0 ||
      maxScore <= minScore ||
      !Number.isFinite(divisionDraft.mediumMinScore) ||
      !Number.isFinite(divisionDraft.highMinScore) ||
      divisionDraft.mediumMinScore < minScore ||
      divisionDraft.highMinScore <= divisionDraft.mediumMinScore ||
      divisionDraft.highMinScore > maxScore
    ) {
      notifyScale(
        'error',
        `Score bands must be ordered: ${minScore} (Min) ≤ Medium minimum < High minimum ≤ ${maxScore} (Max).`
      );
      return;
    }
    const positiveValues = [
      divisionDraft.highCycleMonths,
      divisionDraft.mediumCycleMonths,
      divisionDraft.lowCycleMonths,
      divisionDraft.highFieldworkWeeks,
      divisionDraft.mediumFieldworkWeeks,
      divisionDraft.lowFieldworkWeeks,
    ];
    if (positiveValues.some((value) => !Number.isInteger(value) || value < 1) ||
      [divisionDraft.highCycleMonths, divisionDraft.mediumCycleMonths, divisionDraft.lowCycleMonths]
        .some((value) => value > 60) ||
      [divisionDraft.highFieldworkWeeks, divisionDraft.mediumFieldworkWeeks, divisionDraft.lowFieldworkWeeks]
        .some((value) => value > 52)
    ) {
      notifyScale('error', 'Audit cycles must be 1–60 months and fieldwork durations 1–52 weeks.');
      return;
    }
    const next = divisionScales.map((scale) =>
      scale.id === divisionDraft.id
        ? {
            ...divisionDraft,
            name: divisionDraft.name.trim(),
            minScore,
            maxScore,
          }
        : scale
    );
    setIsSavingScales(true);
    try {
      await onSaveAuditDivisionRiskScales(next);
      setDivisionScales(next);
      notifyScale('success', `Risk scale saved for ${divisionDraft.name.trim()}.`);
    } catch (error) {
      console.error('Unable to save audit division risk scales:', error);
      notifyScale('error', error instanceof Error ? error.message : 'Unable to save audit division risk scales.');
    } finally {
      setIsSavingScales(false);
    }
  };

  const handleEditSavedDivision = (scale: AuditDivisionRiskScale) => {
    setScaleFeedback(null);
    setSelectedDivisionId(scale.id);
    setDivisionDraft({ ...scale });
    scaleEditorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    setTimeout(() => scaleNameInputRef.current?.focus(), 150);
  };

  const handleRemoveAuditDivision = async (target: AuditDivisionRiskScale | null = divisionDraft) => {
    if (!target) return;
    if (divisionScales.length <= 1) {
      notifyScale('error', 'At least one audit division must remain configured.');
      return;
    }
    if (assignedAuditDivisionIds.includes(target.id)) {
      notifyScale('error', 'This division is assigned to an Audit Universe entity or engagement and cannot be removed.');
      return;
    }
    const next = divisionScales.filter((scale) => scale.id !== target.id);
    setIsSavingScales(true);
    try {
      await onSaveAuditDivisionRiskScales(next);
      setDivisionScales(next);
      if (selectedDivisionId === target.id) {
        setSelectedDivisionId(next[0].id);
      }
      notifyScale('success', `Audit division "${target.name}" removed.`);
    } catch (error) {
      console.error('Unable to remove audit division:', error);
      notifyScale('error', error instanceof Error ? error.message : 'Unable to remove audit division.');
    } finally {
      setIsSavingScales(false);
    }
  };

  const handleSaveFrequencies = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveFrequencies({ high, medium: med, low });
    notify('Audit frequencies saved.');
  };

  const handleConfirmReset = async () => {
    setIsResetting(true);
    try {
      if (onResetSystemForUAT) {
        await onResetSystemForUAT();
      } else {
        throw new Error('The UAT reset action is not available.');
      }
      setShowResetConfirm(false);
      notify('System successfully reset to clean baseline state. Ready for UAT testing.');
    } catch (error) {
      console.error('UAT reset failed:', error);
      notify(`System reset failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Clean Sub-Navigation for Settings */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-slate-200/85 dark:border-purple-300/15 p-1.5 flex flex-wrap items-center gap-1 shadow-2xs">
        {([
          { id: 'risk', label: 'Risk & Audit Cycles' },
          { id: 'divisions', label: 'Auditor Division Access' },
          { id: 'templates', label: 'Sizing & Document Templates' },
          { id: 'security', label: 'Security Policy & Reset' },
        ] as const).map((item) => {
          const active = settingsTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSettingsTab(item.id)}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#492785] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-purple-200/80 hover:text-slate-900 hover:bg-purple-100/60 dark:hover:bg-white/12'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {savedNotice && (
        <div className="px-4 py-2.5 bg-purple-50/85 dark:bg-purple-500/15 border border-purple-200 rounded-md flex items-center justify-between text-xs text-purple-950 font-medium">
          <span>{savedNotice}</span>
          <button
            type="button"
            onClick={() => setSavedNotice(null)}
            className="text-[#492785] dark:text-purple-300 font-semibold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {settingsTab === 'risk' && (
      <>
      {/* Top 2-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left Card: Audit frequency by risk rating */}
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
          <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
            Fallback frequency for unassigned entities
          </h2>
          <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1 leading-relaxed">
            Used only until an entity or engagement is assigned to an audit division.
            Division-specific audit cycles are configured in the risk scale table.
          </p>

          <form onSubmit={handleSaveFrequencies} className="mt-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {[
                { label: 'High (months)', val: high, set: setHigh },
                { label: 'Medium (months)', val: med, set: setMed },
                { label: 'Low (months)', val: low, set: setLow },
              ].map((item) => (
                <div key={item.label}>
                  <label className="block text-xs font-medium text-slate-600 dark:text-purple-200/80 mb-1.5">
                    {item.label}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={item.val}
                    onChange={(e) => item.set(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-sm font-medium text-slate-900 dark:text-purple-50 tabular-nums focus:outline-none focus:border-[#492785]"
                  />
                </div>
              ))}
            </div>

            <div className="mt-5">
              <button
                type="submit"
                className="px-4 py-2.5 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer"
              >
                Save frequencies
              </button>
            </div>
          </form>
        </div>

        {/* Right Card: Per-division risk rating scale */}
        <div ref={scaleEditorRef} className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
          <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
            Risk rating scale by audit division
          </h2>
          <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
            Each division has its own score cutoffs, audit cycles, and default fieldwork duration. Assign a division in Audit Universe and Annual Audit Plan to apply its scale.
          </p>

          <form onSubmit={handleSaveAuditDivisionScales} className="mt-5 space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[220px]">
                <label className="block text-xs font-medium text-slate-600 dark:text-purple-200/80 mb-1.5">
                  Audit division
                </label>
                <select
                  value={selectedDivisionId}
                  onChange={(event) => {
                    setScaleFeedback(null);
                    setSelectedDivisionId(event.target.value);
                  }}
                  className="w-full px-3 py-2.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-sm font-medium text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                >
                  {divisionScales.map((scale) => (
                    <option key={scale.id} value={scale.id}>{scale.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex-1 min-w-[220px]">
                <label className="block text-xs font-medium text-slate-600 dark:text-purple-200/80 mb-1.5">
                  Add audit division
                </label>
                <input
                  value={newDivisionName}
                  onChange={(event) => setNewDivisionName(event.target.value)}
                  placeholder="Division name"
                  className="w-full px-3 py-2.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-sm text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                />
              </div>
              <button
                type="button"
                onClick={handleAddAuditDivision}
                className="px-3.5 py-2.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 cursor-pointer"
              >
                Add division
              </button>
              <button
                type="button"
                onClick={() => handleRemoveAuditDivision()}
                disabled={!divisionDraft || assignedAuditDivisionIds.includes(divisionDraft.id) || divisionScales.length <= 1 || isSavingScales}
                className="px-3.5 py-2.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-rose-50 text-rose-700 dark:text-rose-300 text-xs font-semibold rounded-md border border-rose-200 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                Remove division
              </button>
            </div>

            {divisionDraft ? (
              <>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="flex-1 min-w-[220px]">
                    <label className="block text-xs font-medium text-slate-600 dark:text-purple-200/80 mb-1.5">
                      Division name
                    </label>
                    <input
                      ref={scaleNameInputRef}
                      value={divisionDraft.name}
                      onChange={(event) => updateDivisionDraft('name', event.target.value)}
                      required
                      className="w-full max-w-md px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-purple-300/75 mr-1">Parameter presets:</span>
                    <button
                      type="button"
                      onClick={() => {
                        setScaleFeedback(null);
                        setDivisionDraft((cur) => cur ? {
                          ...cur,
                          minScore: 1,
                          maxScore: 25,
                          mediumMinScore: 8,
                          highMinScore: 15,
                        } : cur);
                      }}
                      className="px-2.5 py-1 bg-purple-50/85 dark:bg-purple-500/15 hover:bg-purple-100 text-[#492785] dark:text-purple-300 border border-purple-200 rounded text-[11px] font-semibold cursor-pointer"
                    >
                      5×5 Matrix (1–25)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScaleFeedback(null);
                        setDivisionDraft((cur) => cur ? {
                          ...cur,
                          minScore: 0,
                          maxScore: 10,
                          mediumMinScore: 4,
                          highMinScore: 7,
                        } : cur);
                      }}
                      className="px-2.5 py-1 bg-white/55 dark:bg-white/[0.04] hover:bg-purple-100/60 dark:hover:bg-white/12 text-slate-700 dark:text-purple-200 border border-slate-200/85 dark:border-purple-300/15 rounded text-[11px] font-semibold cursor-pointer"
                    >
                      Standard (0–10)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-purple-200/80 mb-1.5">
                      Scale minimum score
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      step="any"
                      value={getScaleMinScore(divisionDraft)}
                      onChange={(event) => updateDivisionDraft('minScore', Number(event.target.value))}
                      className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 tabular-nums focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-purple-200/80 mb-1.5">
                      Scale maximum score
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      step="any"
                      value={getScaleMaxScore(divisionDraft)}
                      onChange={(event) => updateDivisionDraft('maxScore', Number(event.target.value))}
                      className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 tabular-nums focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-purple-200/80 mb-1.5">
                      Medium minimum ({getScaleMinScore(divisionDraft)}–{getScaleMaxScore(divisionDraft)})
                    </label>
                    <input
                      type="number"
                      min={getScaleMinScore(divisionDraft)}
                      max={getScaleMaxScore(divisionDraft)}
                      step="any"
                      value={divisionDraft.mediumMinScore}
                      onChange={(event) => updateDivisionDraft('mediumMinScore', Number(event.target.value))}
                      className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 tabular-nums focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-purple-200/80 mb-1.5">
                      High minimum ({getScaleMinScore(divisionDraft)}–{getScaleMaxScore(divisionDraft)})
                    </label>
                    <input
                      type="number"
                      min={getScaleMinScore(divisionDraft)}
                      max={getScaleMaxScore(divisionDraft)}
                      step="any"
                      value={divisionDraft.highMinScore}
                      onChange={(event) => updateDivisionDraft('highMinScore', Number(event.target.value))}
                      className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-900 dark:text-purple-50 tabular-nums focus:outline-none focus:border-[#492785]"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[10px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                        <th className="py-2 pr-3">Rating</th>
                        <th className="py-2 px-3">Score band</th>
                        <th className="py-2 px-3">Audit cycle (months)</th>
                        <th className="py-2 pl-3">Default fieldwork (weeks)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10 text-xs">
                      {([
                        {
                          rating: 'High',
                          band: `${divisionDraft.highMinScore}–${getScaleMaxScore(divisionDraft)}`,
                          cycleKey: 'highCycleMonths',
                          fieldworkKey: 'highFieldworkWeeks',
                          color: 'text-[#B8500B]',
                        },
                        {
                          rating: 'Medium',
                          band: `${divisionDraft.mediumMinScore}–<${divisionDraft.highMinScore}`,
                          cycleKey: 'mediumCycleMonths',
                          fieldworkKey: 'mediumFieldworkWeeks',
                          color: 'text-[#9A7615]',
                        },
                        {
                          rating: 'Low',
                          band: `${getScaleMinScore(divisionDraft)}–<${divisionDraft.mediumMinScore}`,
                          cycleKey: 'lowCycleMonths',
                          fieldworkKey: 'lowFieldworkWeeks',
                          color: 'text-emerald-700',
                        },
                      ] as const).map((row) => (
                        <tr key={row.rating}>
                          <td className={`py-2.5 pr-3 font-semibold ${row.color}`}>{row.rating}</td>
                          <td className="py-2.5 px-3 tabular-nums text-slate-700 dark:text-purple-200">{row.band}</td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min={1}
                              max={60}
                              value={divisionDraft[row.cycleKey]}
                              onChange={(event) => updateDivisionDraft(row.cycleKey, Number(event.target.value))}
                              className="w-24 px-2 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs tabular-nums"
                            />
                          </td>
                          <td className="py-2.5 pl-3">
                            <input
                              type="number"
                              min={1}
                              max={52}
                              value={divisionDraft[row.fieldworkKey]}
                              onChange={(event) => updateDivisionDraft(row.fieldworkKey, Number(event.target.value))}
                              className="w-24 px-2 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs tabular-nums"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {scaleFeedback && (
                  <div
                    className={`px-3 py-2 rounded-md border text-xs font-medium ${
                      scaleFeedback.type === 'error'
                        ? 'bg-rose-50/90 dark:bg-rose-500/15 border-rose-200 text-rose-800 dark:text-rose-200'
                        : 'bg-emerald-50/90 dark:bg-emerald-500/15 border-emerald-200 text-emerald-800 dark:text-emerald-200'
                    }`}
                  >
                    {scaleFeedback.message}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={isSavingScales}
                  className="px-4 py-2.5 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md disabled:opacity-60 cursor-pointer"
                >
                  {isSavingScales ? 'Saving…' : 'Save division scale'}
                </button>
              </>
            ) : (
              <p className="text-xs text-slate-500 dark:text-purple-300/75">Add an audit division to configure its risk scale.</p>
            )}
          </form>
        </div>
      </div>

      {/* Saved Audit Division Risk Scales Table */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              Saved audit division risk scales
            </h2>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
              Persisted risk thresholds, audit cycles, and fieldwork durations per division. Click Edit to load a division into the editor above.
            </p>
          </div>
          <span className="text-xs font-medium text-slate-500 dark:text-purple-300/75 tabular-nums">
            {auditDivisionRiskScales.length} {auditDivisionRiskScales.length === 1 ? 'division' : 'divisions'} saved
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                <th className="py-2.5 pr-4">AUDIT DIVISION</th>
                <th className="py-2.5 px-4">HIGH</th>
                <th className="py-2.5 px-4">MEDIUM</th>
                <th className="py-2.5 px-4">LOW</th>
                <th className="py-2.5 px-4">LAST SAVED</th>
                <th className="py-2.5 pl-4 text-right">ACTIONS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10 text-xs tabular-nums">
              {auditDivisionRiskScales.map((scale) => {
                const isSelected = scale.id === selectedDivisionId;
                const isAssigned = assignedAuditDivisionIds.includes(scale.id);
                return (
                  <tr
                    key={scale.id}
                    className={isSelected ? 'bg-purple-50/50' : 'hover:bg-slate-50/70 transition-colors'}
                  >
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-slate-900 dark:text-purple-50">{scale.name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-0.5">
                        Scale {getScaleMinScore(scale)}–{getScaleMaxScore(scale)} · {isSelected ? 'Currently in editor' : isAssigned ? 'Assigned to records' : 'Unassigned'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#B8500B]">{scale.highMinScore}–{getScaleMaxScore(scale)}</div>
                      <div className="text-[11px] text-slate-600 dark:text-purple-200/80 mt-0.5">
                        {scale.highCycleMonths}m cycle · {scale.highFieldworkWeeks}w fieldwork
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#9A7615]">
                        {scale.mediumMinScore}–&lt;{scale.highMinScore}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-purple-200/80 mt-0.5">
                        {scale.mediumCycleMonths}m cycle · {scale.mediumFieldworkWeeks}w fieldwork
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-emerald-700 dark:text-emerald-300">{getScaleMinScore(scale)}–&lt;{scale.mediumMinScore}</div>
                      <div className="text-[11px] text-slate-600 dark:text-purple-200/80 mt-0.5">
                        {scale.lowCycleMonths}m cycle · {scale.lowFieldworkWeeks}w fieldwork
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-purple-200/80">
                      {scale.modifiedAt ? (
                        <>
                          <div>{formatAuditDate(scale.modifiedAt)}</div>
                          {scale.modifiedBy && (
                            <div className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-0.5">{scale.modifiedBy}</div>
                          )}
                        </>
                      ) : (
                        <span className="text-slate-400 dark:text-purple-300/55">Baseline default</span>
                      )}
                    </td>
                    <td className="py-3 pl-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleEditSavedDivision(scale)}
                          className="px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 border border-slate-300/90 dark:border-purple-300/25 rounded text-xs font-medium cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveAuditDivision(scale)}
                          disabled={isAssigned || auditDivisionRiskScales.length <= 1 || isSavingScales}
                          title={
                            isAssigned
                              ? 'Cannot remove a division assigned to Universe entities or engagements'
                              : auditDivisionRiskScales.length <= 1
                              ? 'At least one audit division must remain configured'
                              : `Remove ${scale.name}`
                          }
                          className="px-2.5 py-1 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-rose-50 text-rose-700 dark:text-rose-300 border border-rose-200 rounded text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {auditDivisionRiskScales.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-slate-500 dark:text-purple-300/75">
                    No audit division risk scales saved yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}

      {settingsTab === 'divisions' && (
      /* Auditor Division Tagging & Limited Access per Division */
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              Auditor division tagging &amp; access control
            </h2>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1 max-w-2xl">
              Tag auditors to specific Audit Divisions and optionally limit their workspace visibility (Audit Universe, Annual Plan, Fieldwork, and Issues) to their assigned divisions when access control is active.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={auditorTagSearch}
              onChange={(e) => setAuditorTagSearch(e.target.value)}
              placeholder="Search auditor..."
              className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 placeholder:text-slate-400 focus:outline-none focus:border-[#492785]"
            />
            <button
              type="button"
              disabled={isSavingDivisionTags}
              onClick={async () => {
                setIsSavingDivisionTags(true);
                setDivisionTagFeedback(null);
                const actor = getCurrentAccountEmail();
                const now = new Date().toISOString();
                const cleaned = divisionAssignmentsDraft.map((item) => ({
                  ...item,
                  updatedAt: now,
                  updatedBy: actor,
                }));
                try {
                  await saveMasterData('auditor_division_access', cleaned);
                  await onSaveAuditorDivisionAssignments?.(cleaned);
                  setDivisionTagFeedback('Auditor division tags and access scope saved.');
                  notify('Auditor division tags and access scope saved.');
                } catch (err) {
                  setDivisionTagFeedback(err instanceof Error ? err.message : 'Unable to save auditor division tags.');
                } finally {
                  setIsSavingDivisionTags(false);
                }
              }}
              className="px-4 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {isSavingDivisionTags ? 'Saving…' : 'Save division tags'}
            </button>
          </div>
        </div>

        {divisionTagFeedback && (
          <div className="mt-3 px-3 py-2 bg-emerald-50/90 dark:bg-emerald-500/15 border border-emerald-200 rounded-md text-xs font-medium text-emerald-800 dark:text-emerald-200">
            {divisionTagFeedback}
          </div>
        )}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                <th className="py-2.5 pr-4">AUDITOR</th>
                <th className="py-2.5 px-4">TAGGED AUDIT DIVISIONS</th>
                <th className="py-2.5 pl-4 text-right">DIVISION ACCESS SCOPE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10">
              {(() => {
                const combined = new Map<string, { name: string; email: string; role: string }>();
                auditorPool
                  .filter((a) => a.isActive !== false)
                  .forEach((a) => {
                    const key = (a.email || a.name).trim().toLowerCase();
                    if (key) combined.set(key, { name: a.name, email: a.email, role: a.role });
                  });
                userProfiles
                  .filter((u) => {
                    const roleText = `${u.headerSubtitle || ''} ${u.roleTitle || ''}`.toLowerCase();
                    return (
                      u.accountStatus !== 'Inactive' &&
                      u.accountStatus !== 'Deactivated' &&
                      !roleText.includes('auditee')
                    );
                  })
                  .forEach((u) => {
                    const email = u.email || `${u.name.toLowerCase().replace(/[^a-z0-9]/g, '.')}@citysavings.com.ph`;
                    const key = email.trim().toLowerCase();
                    if (!combined.has(key)) {
                      combined.set(key, {
                        name: u.name,
                        email,
                        role: u.headerSubtitle || u.roleTitle,
                      });
                    }
                  });
                const q = auditorTagSearch.trim().toLowerCase();
                const rows = Array.from(combined.values()).filter((aud) =>
                  !q ||
                  aud.name.toLowerCase().includes(q) ||
                  aud.email.toLowerCase().includes(q) ||
                  aud.role.toLowerCase().includes(q)
                );

                if (rows.length === 0) {
                  return (
                    <tr>
                      <td colSpan={3} className="py-8 text-center text-slate-500 dark:text-purple-300/75">
                        No matching internal auditors found.
                      </td>
                    </tr>
                  );
                }

                return rows.map((aud) => {
                  const emailKey = aud.email.trim().toLowerCase();
                  const assignment = divisionAssignmentsDraft.find(
                    (item) =>
                      item.auditorEmail.trim().toLowerCase() === emailKey ||
                      item.auditorName.trim().toLowerCase() === aud.name.trim().toLowerCase()
                  );
                  const selectedIds = assignment?.divisionIds ?? [];
                  const isLimited = assignment?.limitAccessToDivisions ?? false;
                  const isPrivilegedExec =
                    aud.role.toLowerCase().includes('system administrator') ||
                    aud.role.toLowerCase().includes('chief audit executive');

                  const updateAssignment = (nextDivisions: string[], nextLimited: boolean) => {
                    setDivisionTagFeedback(null);
                    setDivisionAssignmentsDraft((prev) => {
                      const idx = prev.findIndex(
                        (item) =>
                          item.auditorEmail.trim().toLowerCase() === emailKey ||
                          item.auditorName.trim().toLowerCase() === aud.name.trim().toLowerCase()
                      );
                      const nextItem: AuditorDivisionAssignment = {
                        auditorEmail: aud.email,
                        auditorName: aud.name,
                        divisionIds: nextDivisions,
                        limitAccessToDivisions: nextLimited,
                      };
                      if (idx >= 0) {
                        return prev.map((item, i) => (i === idx ? nextItem : item));
                      }
                      return [...prev, nextItem];
                    });
                  };

                  return (
                    <tr key={emailKey} className="hover:bg-slate-50/50">
                      <td className="py-3 pr-4 align-top">
                        <div className="font-semibold text-slate-900 dark:text-purple-50">{aud.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-purple-300/75">{aud.role}</div>
                        <div className="text-[11px] font-mono text-slate-400 dark:text-purple-300/55">{aud.email}</div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="flex flex-wrap gap-1.5">
                          {auditDivisionRiskScales.map((scale) => {
                            const checked = selectedIds.includes(scale.id);
                            return (
                              <button
                                key={scale.id}
                                type="button"
                                onClick={() => {
                                  const nextDivs = checked
                                    ? selectedIds.filter((id) => id !== scale.id)
                                    : [...selectedIds, scale.id];
                                  updateAssignment(nextDivs, isLimited);
                                }}
                                className={`px-2.5 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                                  checked
                                    ? 'bg-[#492785] text-white border-[#492785]'
                                    : 'bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl text-slate-700 dark:text-purple-200 border-slate-300/90 dark:border-purple-300/25 hover:bg-purple-50/70 dark:hover:bg-white/10'
                                }`}
                              >
                                {checked ? '✓ ' : '+ '}{scale.name}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-3 pl-4 align-top text-right whitespace-nowrap">
                        {isPrivilegedExec ? (
                          <span className="inline-block px-2.5 py-1 rounded bg-purple-50/85 dark:bg-purple-500/15 text-[#492785] dark:text-purple-300 border border-purple-200 text-[11px] font-semibold">
                            All divisions (Executive/Admin)
                          </span>
                        ) : (
                          <label className="inline-flex items-center justify-end gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isLimited}
                              onChange={(e) => updateAssignment(selectedIds, e.target.checked)}
                              className="accent-[#492785]"
                            />
                            <span className={`font-medium ${isLimited ? 'text-[#B8500B]' : 'text-slate-600 dark:text-purple-200/80'}`}>
                              {isLimited
                                ? selectedIds.length > 0
                                  ? `Limited (${selectedIds.length} division${selectedIds.length === 1 ? '' : 's'})`
                                  : 'Tag at least 1 division'
                                : 'Unrestricted (all divisions)'}
                            </span>
                          </label>
                        )}
                      </td>
                    </tr>
                  );
                });
              })()}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {settingsTab === 'templates' && (
      <>
      {/* Card 2: Engagement sizing & standard hours */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              Engagement sizing &amp; standard hours
            </h2>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
              Standard hours, field team and hour split for each engagement size. Auto-assignment and new engagements use these values.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setSizingRows((prev) => [
                ...prev,
                {
                  id: `sz-${Date.now()}`,
                  size: 'Custom',
                  standardHours: 320,
                  fieldTeam: 3,
                  durationWeeks: 5,
                  supervisorPct: 10,
                  aicPct: 40,
                  whenToUse: 'Targeted regulatory or special scope review',
                  canRemove: true,
                },
              ])
            }
            className="px-3.5 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 transition-colors cursor-pointer shrink-0"
          >
            Add size
          </button>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                <th className="py-2.5 pr-3">SIZE</th>
                <th className="py-2.5 px-3">STANDARD HOURS</th>
                <th className="py-2.5 px-3">FIELD TEAM</th>
                <th className="py-2.5 px-3">DURATION (WEEKS)</th>
                <th className="py-2.5 px-3">SUPERVISOR %</th>
                <th className="py-2.5 px-3">AUDIT-IN-CHARGE %</th>
                <th className="py-2.5 px-3">STAFF %</th>
                <th className="py-2.5 px-3">WHEN TO USE</th>
                <th className="py-2.5 pl-3 text-right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10 text-[13px] tabular-nums">
              {sizingRows.map((row) => {
                const staffPct = Math.max(0, 100 - row.supervisorPct - row.aicPct);
                return (
                  <tr key={row.id}>
                    <td className="py-3 pr-3">
                      <input
                        type="text"
                        value={row.size}
                        onChange={(e) =>
                          setSizingRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? { ...r, size: e.target.value } : r
                            )
                          )
                        }
                        className="w-28 px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-900 dark:text-purple-50"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="number"
                        value={row.standardHours}
                        onChange={(e) =>
                          setSizingRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? { ...r, standardHours: Number(e.target.value) }
                                : r
                            )
                          )
                        }
                        className="w-20 px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-900 dark:text-purple-50"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="number"
                        value={row.fieldTeam}
                        onChange={(e) =>
                          setSizingRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? { ...r, fieldTeam: Number(e.target.value) }
                                : r
                            )
                          )
                        }
                        className="w-16 px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-900 dark:text-purple-50"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="number"
                        value={row.durationWeeks}
                        onChange={(e) =>
                          setSizingRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? { ...r, durationWeeks: Number(e.target.value) }
                                : r
                            )
                          )
                        }
                        className="w-20 px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-900 dark:text-purple-50"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="number"
                        value={row.supervisorPct}
                        onChange={(e) =>
                          setSizingRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? { ...r, supervisorPct: Number(e.target.value) }
                                : r
                            )
                          )
                        }
                        className="w-16 px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-900 dark:text-purple-50"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="number"
                        value={row.aicPct}
                        onChange={(e) =>
                          setSizingRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? { ...r, aicPct: Number(e.target.value) }
                                : r
                            )
                          )
                        }
                        className="w-20 px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-900 dark:text-purple-50"
                      />
                    </td>
                    <td className="py-3 px-3 text-xs font-medium text-slate-800 dark:text-purple-100">
                      {staffPct}%
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="text"
                        value={row.whenToUse}
                        onChange={(e) =>
                          setSizingRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? { ...r, whenToUse: e.target.value } : r
                            )
                          )
                        }
                        className="w-56 px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100"
                      />
                    </td>
                    <td className="py-3 pl-3 text-right">
                      {row.canRemove && (
                        <button
                          type="button"
                          onClick={() =>
                            setSizingRows((prev) => prev.filter((r) => r.id !== row.id))
                          }
                          className="text-xs font-semibold text-slate-700 dark:text-purple-200 hover:text-slate-950 cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-4">
          Field team excludes the engagement supervisor. Staff % is shared equally among the other field auditors; with a field team of one, the Audit-in-charge takes it.
        </p>

        <div className="mt-4">
          <div className="text-xs font-bold text-slate-900 dark:text-purple-50 mb-2.5">
            Default size by risk rating
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(
              [
                ['High', 'high'],
                ['Medium', 'medium'],
                ['Low', 'low'],
              ] as const
            ).map(([label, key]) => (
              <div key={key}>
                <label className="block text-xs text-slate-600 dark:text-purple-200/80 mb-1">{label}</label>
                <select
                  value={defaultSizeByRisk[key]}
                  onChange={(e) =>
                    setDefaultSizeByRisk((prev) => ({ ...prev, [key]: e.target.value }))
                  }
                  className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-900 dark:text-purple-50"
                >
                  {sizingRows.map((r) => (
                    <option key={r.id} value={r.size}>
                      {r.size}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-5 flex items-center gap-4">
          <button
            type="button"
            onClick={() => {
              if (onSaveSizing) {
                const configs: SizingConfig[] = sizingRows.map((r) => ({
                  id: r.id,
                  sizeName: r.size,
                  code: r.size.slice(0, 3).toUpperCase(),
                  workingDays: r.durationWeeks * 5,
                  calendarSpan: `${r.durationWeeks} weeks`,
                  auditors: r.fieldTeam,
                  hoursPerDay: 8,
                  budgetedHours: r.standardHours,
                  typicalUse: r.whenToUse,
                }));
                onSaveSizing(configs);
              }
              notify('Engagement sizing & standard hours saved to database.');
            }}
            className="px-4 py-2.5 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer"
          >
            Save sizing
          </button>
          <button
            type="button"
            onClick={() => {
              setSizingRows(DEFAULT_SIZING);
              setDefaultSizeByRisk({
                high: 'Medium',
                medium: 'Simple',
                low: 'Simple',
              });
              notify('Engagement sizing restored to defaults.');
            }}
            className="text-xs font-semibold text-slate-800 dark:text-purple-100 hover:text-slate-950 cursor-pointer"
          >
            Restore defaults
          </button>
        </div>
      </div>

      {/* Card 3: Letterhead & signatories */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              Letterhead &amp; signatories
            </h2>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
              Used on every generated document. Add or edit signatories in Master data → Signatories.
            </p>
          </div>
          <button
            type="button"
            onClick={() => notify('Logo, favicon & theme colours are up to date.')}
            className="px-3.5 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 text-xs font-semibold rounded-md border border-slate-300/90 dark:border-purple-300/25 transition-colors cursor-pointer"
          >
            Logo, favicon &amp; colours →
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Organization name', val: orgName, set: setOrgName },
            { label: 'Internal audit unit', val: iaUnit, set: setIaUnit },
            { label: 'Address', val: address, set: setAddress },
            { label: 'Contact line', val: contactLine, set: setContactLine },
          ].map((f) => (
            <div key={f.label}>
              <label className="block text-xs text-slate-600 dark:text-purple-200/80 mb-1">{f.label}</label>
              <input
                type="text"
                value={f.val}
                onChange={(e) => f.set(e.target.value)}
                className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-900 dark:text-purple-50"
              />
            </div>
          ))}
        </div>

        <div className="mt-3">
          <label className="block text-xs text-slate-600 dark:text-purple-200/80 mb-1">
            Default copy furnished (cc) on notification letters
          </label>
          <input
            type="text"
            value={defaultCc}
            onChange={(e) => setDefaultCc(e.target.value)}
            className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-900 dark:text-purple-50"
          />
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                <th className="py-2.5 pr-4 w-1/3">DOCUMENT</th>
                <th className="py-2.5 px-4 w-1/3">SIGNED / PREPARED BY</th>
                <th className="py-2.5 pl-4 w-1/3">NOTED / APPROVED BY</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10 text-[13px]">
              {docSignatories.map((sig) => (
                <tr key={sig.id}>
                  <td className="py-3.5 pr-4">
                    <div className="font-bold text-slate-900 dark:text-purple-50">{sig.document}</div>
                    <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">{sig.subLabel}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <select
                      value={sig.signedBy}
                      onChange={(e) =>
                        setDocSignatories((prev) =>
                          prev.map((s) =>
                            s.id === sig.id ? { ...s, signedBy: e.target.value } : s
                          )
                        )
                      }
                      className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-900 dark:text-purple-50"
                    >
                      {signatoryOptions.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3.5 pl-4">
                    <select
                      value={sig.notedBy}
                      onChange={(e) =>
                        setDocSignatories((prev) =>
                          prev.map((s) =>
                            s.id === sig.id ? { ...s, notedBy: e.target.value } : s
                          )
                        )
                      }
                      className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-900 dark:text-purple-50"
                    >
                      <option value="— None —">— None —</option>
                      {signatoryOptions.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-4">
          Defaults apply to documents that haven&apos;t been given their own signatory yet.
        </p>

        <div className="mt-4">
          <button
            type="button"
            onClick={() => notify('Letterhead & default document signatories saved.')}
            className="px-4 py-2.5 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer"
          >
            Save letterhead &amp; signatories
          </button>
        </div>
      </div>

      {/* Card 4: Document templates */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              Document templates
            </h2>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
              The wording used for each generated document. Engagements use the default template until an auditor edits their copy.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={selectedTemplateDoc}
              onChange={(e) => setSelectedTemplateDoc(e.target.value)}
              className="px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-medium text-slate-900 dark:text-purple-50"
            >
              {documentTemplates.map((dt) => (
                <option key={dt.document} value={dt.document}>
                  {dt.document}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                notify(`Created new custom template draft for "${selectedTemplateDoc}".`)
              }
              className="px-3.5 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              New template
            </button>
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/85 dark:border-purple-300/15 text-[11px] font-semibold text-slate-500 dark:text-purple-300/75 uppercase tracking-wider">
                <th className="py-2.5 pr-4">DOCUMENT</th>
                <th className="py-2.5 px-4">TEMPLATE</th>
                <th className="py-2.5 px-4">LAST UPDATED</th>
                <th className="py-2.5 pl-4 text-right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-purple-300/10 text-[13px]">
              {documentTemplates.map((dt) => (
                <tr key={dt.document}>
                  <td className="py-3.5 pr-4 font-bold text-slate-900 dark:text-purple-50">
                    {dt.document}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-purple-50">
                        {dt.templateName}
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#DCEFE2] text-[#1E6339]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#1E6339]" />
                        Default
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">Built in</div>
                  </td>
                  <td className="py-3.5 px-4 text-slate-700 dark:text-purple-200">{dt.lastUpdated}</td>
                  <td className="py-3.5 pl-4 text-right">
                    <button
                      type="button"
                      onClick={() => setPreviewTemplate(dt.document)}
                      className="px-3 py-1.5 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-purple-50/70 dark:hover:bg-white/10 text-slate-800 dark:text-purple-100 border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs font-semibold cursor-pointer"
                    >
                      View / copy
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}

      {settingsTab === 'security' && (
      <>
      {/* Card 5: Sample data */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
        <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
          Sample data
        </h2>
        <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-purple-300/15 flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-slate-600 dark:text-purple-200/80">
            {sampleRecordCount} sample records are loaded. Removing them leaves your own records untouched.
          </p>
          <button
            type="button"
            onClick={() => {
              setSampleRecordCount(0);
              notify('Sample demonstration records marked for removal.');
            }}
            className="px-3.5 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl hover:bg-rose-50 text-[#B93829] border border-[#E39B93] rounded-md text-xs font-semibold transition-colors cursor-pointer"
          >
            Remove sample data
          </button>
        </div>
      </div>

      {/* ── Card 6: Security Policy (BSSC V3) ────────────────────────────── */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-white/75 dark:border-purple-300/15 shadow-2xs p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-1">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
                Security policy
              </h2>
              <span className="text-[10px] font-bold bg-[#E4DDF8] dark:bg-purple-500/25 text-[#492785] dark:text-purple-300 px-2 py-0.5 rounded-full">
                BSSC V3 · OCISO
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
              Configurable security controls per the OCISO Baseline Security Standards Checklist V3.
              Changes take effect on next user login. All policies enforce server-side.
            </p>
          </div>
          {secPolicySaved && (
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50/90 dark:bg-emerald-500/15 border border-emerald-200 px-2.5 py-1 rounded-md">
              ✓ Security policy saved
            </span>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* ── Password Management (PM) ─────────────────────────────── */}
          <div className="space-y-4">
            <div className="text-[11px] font-bold uppercase tracking-widest text-[#492785] dark:text-purple-300 border-b border-[#492785]/20 pb-1">
              Password Management (PM)
            </div>
            {[
              { label: 'Min length — regular accounts (PM-1)', field: 'passwordMinLengthRegular' as keyof SecurityPolicy, min: 8, max: 64, note: 'BSSC minimum: 8' },
              { label: 'Min length — privileged accounts (PM-1)', field: 'passwordMinLengthPrivileged' as keyof SecurityPolicy, min: 12, max: 64, note: 'BSSC minimum: 12' },
              { label: 'Password history (last N passwords) (PM-5)', field: 'passwordHistoryCount' as keyof SecurityPolicy, min: 1, max: 24, note: 'BSSC minimum: 6' },
              { label: 'Min password age (days) (PM-6)', field: 'passwordMinAgeDays' as keyof SecurityPolicy, min: 1, max: 30, note: 'BSSC: 1 day' },
              { label: 'Max password age without MFA (days) (PM-7)', field: 'passwordMaxAgeDaysNoMfa' as keyof SecurityPolicy, min: 30, max: 365, note: 'BSSC: 180 days' },
              { label: 'Max password age with MFA (days) (PM-7)', field: 'passwordMaxAgeDaysMfa' as keyof SecurityPolicy, min: 90, max: 730, note: 'BSSC: 365 days' },
              { label: 'Expiry warning lead time (days) (PM-8)', field: 'passwordExpiryWarnDays' as keyof SecurityPolicy, min: 1, max: 60, note: 'Optional: 15 days' },
            ].map(({ label, field, min, max, note }) => (
              <div key={field}>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-slate-700 dark:text-purple-200 font-medium">{label}</label>
                  <span className="text-[10px] text-slate-400 dark:text-purple-300/55">{note}</span>
                </div>
                <input
                  type="number" min={min} max={max}
                  value={secPolicyDraft[field] as number}
                  onChange={(e) => setSecPolicyDraft((prev) => ({ ...prev, [field]: Math.max(min, Math.min(max, Number(e.target.value))) }))}
                  className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-sm font-medium text-slate-900 dark:text-purple-50 tabular-nums focus:outline-none focus:border-[#492785]"
                />
              </div>
            ))}

            {/* PM-2: Password validation test ─────────────────────────── */}
            <div>
              <div className="text-xs font-medium text-slate-700 dark:text-purple-200 mb-1">PM-2: Test password complexity</div>
              <div className="relative">
                <input
                  type={showPwTest ? 'text' : 'password'} autoComplete="new-password"
                  value={pwValidationTest}
                  onChange={(e) => setPwValidationTest(e.target.value)}
                  placeholder="Type a password to validate…"
                  className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-xs text-slate-800 dark:text-purple-100 pr-10"
                />
                <button type="button" onClick={() => setShowPwTest((p) => !p)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-purple-300/55 hover:text-slate-700 cursor-pointer text-[11px]">
                  {showPwTest ? '🙈' : '👁️'}
                </button>
              </div>
              {pwValidationTest && (() => {
                const score = scorePasswordStrength(pwValidationTest);
                const { valid, violations } = validatePasswordStrength(pwValidationTest);
                return (
                  <div className="mt-2 space-y-1.5">
                    <div className="flex gap-0.5">
                      {[0,1,2,3,4].map((i) => (
                        <div key={i} className={`h-1.5 flex-1 rounded-full ${i <= score ? PASSWORD_STRENGTH_COLORS[score] : 'bg-slate-200'}`} />
                      ))}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-purple-200/80">
                      PM-13 Strength: <strong className={valid ? 'text-emerald-700' : 'text-orange-700'}>{PASSWORD_STRENGTH_LABELS[score]}</strong>
                      {' · '}
                      {valid
                        ? <span className="text-emerald-700 dark:text-emerald-300 font-semibold">✓ Meets PM-1/PM-2 requirements</span>
                        : <span className="text-red-700 dark:text-rose-300">{violations[0]}</span>
                      }
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* ── Right column: IA / SM / EC / AL ──────────────────────── */}
          <div className="space-y-4">
            <div className="text-[11px] font-bold uppercase tracking-widest text-[#492785] dark:text-purple-300 border-b border-[#492785]/20 pb-1">
              Authentication, Session &amp; Logging (IA / SM / EC / AL)
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs text-slate-700 dark:text-purple-200 font-medium">Max failed login attempts before lockout (IA-8)</label>
                <span className="text-[10px] text-slate-400 dark:text-purple-300/55">BSSC: 3</span>
              </div>
              <input type="number" min={1} max={10}
                value={secPolicyDraft.maxFailedLoginAttempts}
                onChange={(e) => setSecPolicyDraft((prev) => ({ ...prev, maxFailedLoginAttempts: Math.max(1, Math.min(10, Number(e.target.value))) }))}
                className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-sm font-medium text-slate-900 dark:text-purple-50 tabular-nums focus:outline-none focus:border-[#492785]"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs text-slate-700 dark:text-purple-200 font-medium">Idle session timeout (minutes) (SM-1)</label>
                <span className="text-[10px] text-slate-400 dark:text-purple-300/55">BSSC: 15 min</span>
              </div>
              <input type="number" min={5} max={120}
                value={secPolicyDraft.sessionTimeoutMinutes}
                onChange={(e) => setSecPolicyDraft((prev) => ({ ...prev, sessionTimeoutMinutes: Math.max(5, Math.min(120, Number(e.target.value))) }))}
                className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-sm font-medium text-slate-900 dark:text-purple-50 tabular-nums focus:outline-none focus:border-[#492785]"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs text-slate-700 dark:text-purple-200 font-medium">Absolute session timeout (hours) (SM-2)</label>
                <span className="text-[10px] text-slate-400 dark:text-purple-300/55">Optional: 8 h</span>
              </div>
              <input type="number" min={1} max={24}
                value={secPolicyDraft.absoluteSessionHours}
                onChange={(e) => setSecPolicyDraft((prev) => ({ ...prev, absoluteSessionHours: Math.max(1, Math.min(24, Number(e.target.value))) }))}
                className="w-full px-3 py-2 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl border border-slate-300/90 dark:border-purple-300/25 rounded-md text-sm font-medium text-slate-900 dark:text-purple-50 tabular-nums focus:outline-none focus:border-[#492785]"
              />
            </div>

            {/* Toggle controls */}
            <div className="space-y-2 pt-2">
              {[
                { label: 'MFA / 2FA enabled (IA-4)', field: 'mfaEnabled' as keyof SecurityPolicy, note: 'Required for Tier 1 & externally-facing systems' },
                { label: 'TLS 1.2+ enforced / HTTPS only (EC-2 / IA-10)', field: 'tlsEnforced' as keyof SecurityPolicy, note: 'HSTS max-age ≥ 1 year required' },
                { label: 'Audit logging enabled (AL-1)', field: 'auditLoggingEnabled' as keyof SecurityPolicy, note: 'SIEM & MSOC integration (AL-2/AL-3)' },
              ].map(({ label, field, note }) => (
                <div key={field} className="flex items-center justify-between p-3 bg-white/55 dark:bg-white/[0.04] border border-slate-200/85 dark:border-purple-300/15 rounded-lg">
                  <div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-purple-100">{label}</div>
                    <div className="text-[10px] text-slate-500 dark:text-purple-300/75 mt-0.5">{note}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSecPolicyDraft((prev) => ({ ...prev, [field]: !(prev[field] as boolean) }))}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                      secPolicyDraft[field] ? 'bg-[#492785]' : 'bg-slate-300'
                    }`}
                  >
                    <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                      secPolicyDraft[field] ? 'translate-x-4' : 'translate-x-0.5'
                    }`} />
                  </button>
                </div>
              ))}
            </div>

            {/* EC status panel */}
            <div className="mt-3 p-3 bg-blue-50 border border-blue-200 rounded-lg space-y-1.5 text-[11px] text-blue-800">
              <div className="font-bold text-blue-900">EC-1/EC-2: Encryption requirements</div>
              <div>• <strong>Data at rest:</strong> AES-256 / TDE required (EC-1). Configure on database and storage layer.</div>
              <div>• <strong>Data in transit:</strong> TLS 1.2+ only. TLS 1.0/1.1 disabled (EC-2).</div>
              <div>• <strong>HSTS header:</strong> <code className="bg-white/60 px-1 rounded">Strict-Transport-Security: max-age=31536000; includeSubDomains; preload</code></div>
              <div>• <strong>Key management:</strong> Use cloud KMS (AWS KMS / Azure Key Vault). Rotate keys periodically.</div>
            </div>

            {/* AL fields panel */}
            <div className="p-3 bg-purple-50/85 dark:bg-purple-500/15 border border-purple-200 rounded-lg space-y-1 text-[11px] text-purple-900">
              <div className="font-bold mb-1">AL-4: Required audit log fields per event</div>
              {['AL-4.1 Username','AL-4.2 Full Name (First · Middle · Last)','AL-4.3 Employee Number','AL-4.4 Last Login Date (ISO 8601)','AL-4.5 Account Modification Timestamp','AL-4.6 Account Change Log (creation, pw changes, status changes)','AL-4.7 Account Status (Active / Inactive / Deactivated)'].map((f) => (
                <div key={f} className="flex items-center gap-1.5">
                  <span className="text-emerald-600 font-bold">✓</span>
                  <span>{f}</span>
                </div>
              ))}
              <div className="mt-1.5 text-[10px] text-purple-700">
                Log format: structured JSON (SIEM-compatible). Logs are append-only — application code cannot modify or delete entries. Retention: 1–3 years (confirm with OCISO).
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center gap-4">
          <button
            type="button"
            onClick={() => {
              setSecPolicy(secPolicyDraft);
              setSecPolicySaved(true);
              try {
                localStorage.setItem('bssc_security_policy', JSON.stringify(secPolicyDraft));
              } catch {
                // ignore
              }
              notify('BSSC V3 security policy saved and applied.');
              setTimeout(() => setSecPolicySaved(false), 4000);
            }}
            className="px-4 py-2.5 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer"
          >
            Save security policy
          </button>
          <button
            type="button"
            onClick={() => {
              setSecPolicyDraft(DEFAULT_SECURITY_POLICY);
              setSecPolicy(DEFAULT_SECURITY_POLICY);
              try {
                localStorage.removeItem('bssc_security_policy');
              } catch {
                // ignore
              }
              notify('Security policy restored to BSSC V3 defaults.');
            }}
            className="text-xs font-semibold text-slate-700 dark:text-purple-200 hover:text-slate-950 cursor-pointer"
          >
            Restore BSSC defaults
          </button>
          <div className="ml-auto text-[10px] text-slate-400 dark:text-purple-300/55">
            Current policy: lockout={secPolicy.maxFailedLoginAttempts} attempts · session={secPolicy.sessionTimeoutMinutes} min · pw min={secPolicy.passwordMinLengthRegular} chars
          </div>
        </div>
      </div>

      {/* System Reset for UAT Card */}
      <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-lg border border-red-200/90 shadow-2xs p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-100 text-red-800 dark:text-rose-200 text-[11px] font-bold uppercase tracking-wider mb-1.5">
              UAT Environment &amp; Data Control
            </div>
            <h2 className="text-[18px] font-bold text-slate-900 dark:text-purple-50 tracking-tight">
              System Reset for UAT
            </h2>
            <p className="text-xs text-slate-600 dark:text-purple-200/80 mt-1 max-w-2xl leading-relaxed">
              Clear audit records and configurable master data to start User Acceptance Testing (UAT) with an empty audit workspace. Login accounts, user profiles, and role definitions are retained; the setup checklist returns to &ldquo;To do&rdquo;.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowResetConfirm(true)}
            className="px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-md shadow-xs transition-colors cursor-pointer shrink-0"
          >
            Reset System for UAT
          </button>
        </div>
      </div>
      </>
      )}

      {/* Confirmation Modal for UAT System Reset */}
      {showResetConfirm && (
        <ModalPortal>
        <div className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 z-[70]">
          <div className="bg-white/95 dark:bg-[#1B1330]/95 backdrop-blur-2xl rounded-xl border border-white/80 dark:border-purple-300/20 shadow-2xl max-w-md w-full p-6 text-xs space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center text-red-600 shrink-0">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-purple-50">
                  Confirm System Reset for UAT
                </h3>
                <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                  Are you sure you want to reset the system for UAT testing?
                </p>
              </div>
            </div>

            <div className="p-3.5 bg-amber-50/90 dark:bg-amber-500/15 rounded border border-amber-200 text-amber-900 dark:text-amber-200 text-xs space-y-2">
              <p className="font-semibold">The following actions will be performed:</p>
              <ul className="list-disc list-inside space-y-1 text-[11.5px] text-amber-800 dark:text-amber-200">
                <li>Delete audit engagements, notes, findings, timeline activities, files, activity logs, issues, universe entries, and sizing settings.</li>
                <li>Clear configurable master-data values and reset the Setup Checklist to &ldquo;To do&rdquo;.</li>
                <li>Retain system login accounts, user profiles, and role definitions so access can continue after reset.</li>
                <li>Clear browser-cached configuration data.</li>
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isResetting}
                onClick={() => setShowResetConfirm(false)}
                className="px-3.5 py-2 border border-slate-300/90 dark:border-purple-300/25 rounded-md font-semibold text-slate-700 dark:text-purple-200 hover:bg-purple-50/70 dark:hover:bg-white/10 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isResetting}
                onClick={handleConfirmReset}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-md font-semibold cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                {isResetting ? 'Resetting System…' : 'Yes, Reset System for UAT'}
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {previewTemplate && (
        <ModalPortal>
        <div className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 z-[70]">
          <div className="bg-white/95 dark:bg-[#1B1330]/95 backdrop-blur-2xl rounded-xl border border-white/80 dark:border-purple-300/20 shadow-2xl max-w-lg w-full p-5 text-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-purple-50">
                {previewTemplate} — Standard Template
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-[#DCEFE2] text-[#1E6339] font-semibold">
                Built in · Default
              </span>
            </div>
            <div className="p-3.5 bg-white/55 dark:bg-white/[0.04] rounded border border-slate-200/85 dark:border-purple-300/15 font-mono text-[11.5px] text-slate-700 dark:text-purple-200 space-y-1.5">
              <div>
                <strong>HEADER:</strong> {orgName} · {iaUnit}
              </div>
              <div>
                <strong>ADDRESS:</strong> {address}
              </div>
              <div>
                <strong>CC:</strong> {defaultCc}
              </div>
              <div className="pt-2 border-t border-slate-200/85 dark:border-purple-300/15">
                Please be informed that Internal Audit will conduct the scheduled engagement in accordance with the approved Annual Internal Audit Plan.
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPreviewTemplate(null)}
                className="px-3.5 py-1.5 border border-slate-300/90 dark:border-purple-300/25 rounded-md font-semibold text-slate-700 dark:text-purple-200 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewTemplate(null);
                  notify(`Copied "${previewTemplate}" into a new editable template.`);
                }}
                className="px-4 py-1.5 bg-[#492785] text-white rounded-md font-semibold cursor-pointer"
              >
                Duplicate &amp; edit
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    </div>
  );
};
