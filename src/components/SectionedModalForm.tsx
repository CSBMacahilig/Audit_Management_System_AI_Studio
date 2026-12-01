import React from 'react';
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { ModalPortal } from './ModalPortal';

export interface FormSectionDef {
  id: string;
  label: string;
  description?: string;
}

interface SectionedModalFormProps {
  title: string;
  subtitle?: string;
  sections: FormSectionDef[];
  currentStep: number;
  onStepChange: (step: number) => void;
  onClose: () => void;
  onSubmit?: (e: React.FormEvent) => void;
  submitLabel?: string;
  cancelLabel?: string;
  maxWidthClass?: string;
  error?: string | null;
  onBeforeNext?: (currentStep: number) => boolean;
  allowQuickSave?: boolean;
  submitDisabled?: boolean;
  children: React.ReactNode;
}

export const SectionedModalForm: React.FC<SectionedModalFormProps> = ({
  title,
  subtitle,
  sections,
  currentStep,
  onStepChange,
  onClose,
  onSubmit,
  submitLabel = 'Save',
  cancelLabel = 'Cancel',
  maxWidthClass = 'max-w-xl',
  error,
  onBeforeNext,
  allowQuickSave = false,
  submitDisabled = false,
  children,
}) => {
  const totalSteps = sections.length;
  const safeStep = Math.max(0, Math.min(currentStep, totalSteps - 1));
  const activeSection = sections[safeStep];
  const isFirstStep = safeStep === 0;
  const isLastStep = safeStep === totalSteps - 1;

  const handleNext = () => {
    if (onBeforeNext && !onBeforeNext(safeStep)) return;
    if (!isLastStep) onStepChange(safeStep + 1);
  };

  const handlePrev = () => {
    if (!isFirstStep) onStepChange(safeStep - 1);
  };

  const innerContent = (
    <>
      {/* Pinned Header */}
      <div className="px-6 pt-5 pb-4 border-b border-slate-200/70 dark:border-purple-300/15 shrink-0">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-semibold text-[#492785] dark:text-purple-300 tabular-nums">
              <span>
                Page {safeStep + 1} of {totalSteps}
              </span>
              {activeSection && (
                <>
                  <span aria-hidden="true" className="text-slate-300 dark:text-purple-300/30">·</span>
                  <span className="truncate">{activeSection.label}</span>
                </>
              )}
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-purple-50 mt-0.5 leading-snug">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5 leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-400 dark:text-purple-300/60 hover:text-slate-700 dark:hover:text-white hover:bg-purple-100/60 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Page / Section Navigation Bar */}
        <nav
          aria-label="Form sections"
          className="mt-4 flex items-center gap-1.5 overflow-x-auto pb-0.5"
        >
          {sections.map((section, idx) => {
            const isActive = idx === safeStep;
            const isDone = idx < safeStep;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => onStepChange(idx)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-[11.5px] font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 border ${
                  isActive
                    ? 'bg-gradient-to-r from-[#492785] to-[#6D44B8] text-white border-[#492785] shadow-xs'
                    : isDone
                    ? 'bg-purple-50/90 dark:bg-purple-500/15 text-[#492785] dark:text-purple-200 border-purple-200/80 dark:border-purple-300/20 hover:bg-purple-100/80 dark:hover:bg-purple-500/25'
                    : 'bg-white/60 dark:bg-white/[0.04] text-slate-600 dark:text-purple-300/75 border-slate-200/80 dark:border-purple-300/15 hover:bg-purple-50/70 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-purple-100'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full inline-flex items-center justify-center text-[10px] font-bold tabular-nums shrink-0 ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : isDone
                      ? 'bg-[#492785] text-white dark:bg-purple-400 dark:text-[#1B1330]'
                      : 'bg-slate-200/80 dark:bg-white/10 text-slate-600 dark:text-purple-200'
                  }`}
                >
                  {isDone ? <Check className="w-2.5 h-2.5 stroke-[3]" /> : idx + 1}
                </span>
                <span>{section.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Scrollable Page Body */}
      <div className="px-6 py-5 overflow-y-auto flex-1 space-y-4 text-xs">
        {activeSection?.description && (
          <div className="pb-2.5 border-b border-slate-200/60 dark:border-purple-300/10">
            <p className="text-[11.5px] text-slate-600 dark:text-purple-200/80 leading-relaxed">
              {activeSection.description}
            </p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-rose-50/95 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/30 text-xs font-medium text-rose-800 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        {children}
      </div>

      {/* Pinned Footer */}
      <div className="px-6 py-3.5 border-t border-slate-200/70 dark:border-purple-300/15 bg-purple-50/40 dark:bg-white/[0.02] flex flex-wrap items-center justify-between gap-3 shrink-0 rounded-b-xl">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 border border-slate-300/90 dark:border-purple-300/25 bg-white/80 dark:bg-white/[0.06] hover:bg-slate-100/80 dark:hover:bg-white/12 rounded-lg font-semibold text-slate-700 dark:text-purple-200 text-xs cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            {cancelLabel}
          </button>
          {!isFirstStep && (
            <button
              type="button"
              onClick={handlePrev}
              className="inline-flex items-center gap-1 px-3.5 py-2 border border-slate-300/90 dark:border-purple-300/25 bg-white/80 dark:bg-white/[0.06] hover:bg-purple-50/80 dark:hover:bg-white/12 rounded-lg font-semibold text-slate-700 dark:text-purple-100 text-xs cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Previous
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {allowQuickSave && !isLastStep && onSubmit && (
            <button
              type="submit"
              disabled={submitDisabled}
              className="px-3.5 py-2 border border-[#492785]/40 dark:border-purple-300/30 bg-purple-50/80 dark:bg-purple-500/15 hover:bg-purple-100/80 dark:hover:bg-purple-500/25 text-[#492785] dark:text-purple-200 rounded-lg font-semibold text-xs cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitLabel}
            </button>
          )}

          {!isLastStep ? (
            <button
              type="button"
              onClick={handleNext}
              className="inline-flex items-center gap-1 px-4 py-2 bg-gradient-to-r from-[#492785] to-[#6D44B8] hover:from-[#3b1f6b] hover:to-[#5a359e] text-white rounded-lg font-semibold text-xs cursor-pointer shadow-sm transition-all whitespace-nowrap shrink-0"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            onSubmit && (
              <button
                type="submit"
                disabled={submitDisabled}
                className="px-5 py-2 bg-gradient-to-r from-[#492785] to-[#6D44B8] hover:from-[#3b1f6b] hover:to-[#5a359e] text-white rounded-lg font-semibold text-xs cursor-pointer shadow-sm transition-all whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitLabel}
              </button>
            )
          )}
        </div>
      </div>
    </>
  );

  return (
    <ModalPortal>
      <div className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 z-[70]">
        {onSubmit ? (
          <form
            noValidate
            onSubmit={onSubmit}
            className={`bg-white/95 dark:bg-[#1B1330]/95 backdrop-blur-2xl rounded-xl border border-white/80 dark:border-purple-300/20 shadow-2xl ${maxWidthClass} w-full max-h-[90vh] flex flex-col`}
          >
            {innerContent}
          </form>
        ) : (
          <div
            className={`bg-white/95 dark:bg-[#1B1330]/95 backdrop-blur-2xl rounded-xl border border-white/80 dark:border-purple-300/20 shadow-2xl ${maxWidthClass} w-full max-h-[90vh] flex flex-col`}
          >
            {innerContent}
          </div>
        )}
      </div>
    </ModalPortal>
  );
};

interface AuditTrailItem {
  label: string;
  value: React.ReactNode;
}

interface AuditTrailSectionProps {
  summaryTitle?: string;
  summaryItems?: AuditTrailItem[];
  trailTitle?: string;
  trailItems: AuditTrailItem[];
  note?: string;
}

export const AuditTrailSection: React.FC<AuditTrailSectionProps> = ({
  summaryTitle = 'Record summary',
  summaryItems,
  trailTitle = 'Audit trail & record metadata',
  trailItems,
  note,
}) => {
  return (
    <div className="space-y-4">
      {summaryItems && summaryItems.length > 0 && (
        <div>
          <h4 className="text-xs font-bold text-slate-900 dark:text-purple-50 mb-2">
            {summaryTitle}
          </h4>
          <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10 border border-slate-200/80 dark:border-purple-300/15 rounded-lg bg-purple-50/40 dark:bg-white/[0.03]">
            {summaryItems.map((item) => (
              <div
                key={item.label}
                className="px-3.5 py-2.5 flex items-start justify-between gap-4 text-xs"
              >
                <span className="text-slate-500 dark:text-purple-300/75 font-medium shrink-0">
                  {item.label}
                </span>
                <span className="text-slate-900 dark:text-purple-50 font-semibold text-right break-words">
                  {item.value || '—'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <h4 className="text-xs font-bold text-slate-900 dark:text-purple-50 mb-2">
          {trailTitle}
        </h4>
        <div className="divide-y divide-slate-200/70 dark:divide-purple-300/10 border border-slate-200/80 dark:border-purple-300/15 rounded-lg bg-white/60 dark:bg-white/[0.03]">
          {trailItems.map((item) => (
            <div
              key={item.label}
              className="px-3.5 py-2.5 flex items-start justify-between gap-4 text-xs"
            >
              <span className="text-slate-500 dark:text-purple-300/75 font-medium shrink-0">
                {item.label}
              </span>
              <span className="text-slate-800 dark:text-purple-100 font-medium tabular-nums text-right break-all">
                {item.value || '—'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {note && (
        <p className="text-[11px] text-slate-500 dark:text-purple-300/75 leading-relaxed">
          {note}
        </p>
      )}
    </div>
  );
};
