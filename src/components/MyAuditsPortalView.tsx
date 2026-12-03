import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  FileUp,
  Inbox,
  MessageSquare,
  Send,
  ShieldAlert,
} from 'lucide-react';
import {
  AuditEngagement,
  AuditFile,
  EngagementDocumentRequest,
  UserProfile,
  WorkingNote,
} from '../data/auditData';
import { hydrateEngagementWorkflow } from '../utils/engagementWorkflow';

interface MyAuditsPortalViewProps {
  engagements: AuditEngagement[];
  currentUser: UserProfile;
  onRespondDocumentRequest: (
    engagementId: string,
    requestId: string,
    payload: {
      message?: string;
      uploadedFile?: { name: string; size: string };
      markSubmitted?: boolean;
    }
  ) => void;
  onReplySharedNote: (engagementId: string, noteId: string, message: string) => void;
  onOpenInFieldwork?: (engagement: AuditEngagement) => void;
}

export const MyAuditsPortalView: React.FC<MyAuditsPortalViewProps> = ({
  engagements,
  currentUser,
  onRespondDocumentRequest,
  onReplySharedNote,
  onOpenInFieldwork,
}) => {
  const portalEngagements = useMemo(() => {
    return engagements
      .map(hydrateEngagementWorkflow)
      .filter((e) => e.status !== 'Cancelled')
      .sort((a, b) => {
        const aPending = (a.documentRequests ?? []).filter(
          (r) => r.status === 'Requested' || r.status === 'Returned'
        ).length;
        const bPending = (b.documentRequests ?? []).filter(
          (r) => r.status === 'Requested' || r.status === 'Returned'
        ).length;
        return bPending - aPending;
      });
  }, [engagements]);

  const [selectedEngId, setSelectedEngId] = useState<string>(
    portalEngagements[0]?.id ?? ''
  );
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [noteReplyDrafts, setNoteReplyDrafts] = useState<Record<string, string>>({});
  const [uploadNames, setUploadNames] = useState<Record<string, { name: string; size: string }>>({});
  const [portalNotice, setPortalNotice] = useState<string | null>(null);

  const activeEngagement =
    portalEngagements.find((e) => e.id === selectedEngId) ?? portalEngagements[0] ?? null;

  const sharedNotes = useMemo(() => {
    if (!activeEngagement) return [];
    return activeEngagement.workingNotes.filter((n) => n.shared);
  }, [activeEngagement]);

  const totalPendingRequests = useMemo(
    () =>
      portalEngagements.reduce(
        (sum, eng) =>
          sum +
          (eng.documentRequests ?? []).filter(
            (r) => r.status === 'Requested' || r.status === 'Returned'
          ).length,
        0
      ),
    [portalEngagements]
  );

  const totalSharedItems = useMemo(
    () =>
      portalEngagements.reduce(
        (sum, eng) =>
          sum +
          eng.workingNotes.filter((n) => n.shared).length +
          eng.findings.length,
        0
      ),
    [portalEngagements]
  );

  const handleFilePick = (reqId: string, fileList: FileList | null) => {
    const file = fileList?.[0];
    if (!file) return;
    const kb = Math.max(1, Math.round(file.size / 1024));
    const sizeLabel = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
    setUploadNames((prev) => ({
      ...prev,
      [reqId]: { name: file.name, size: sizeLabel },
    }));
  };

  const renderRequestRow = (req: EngagementDocumentRequest, eng: AuditEngagement) => {
    const attachedFiles: AuditFile[] = (eng.files ?? []).filter((f) =>
      (req.fileIds ?? []).includes(f.id)
    );
    const stagedFile = uploadNames[req.id];
    const draftMsg = replyDrafts[req.id] || '';
    const isActionNeeded = req.status === 'Requested' || req.status === 'Returned';

    const statusBadgeClass =
      req.status === 'Accepted'
        ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200'
        : req.status === 'Submitted'
        ? 'bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200'
        : req.status === 'Returned'
        ? 'bg-rose-100 text-rose-900 dark:bg-rose-500/20 dark:text-rose-200'
        : req.status === 'Not applicable'
        ? 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-purple-200'
        : 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200';

    return (
      <div
        key={req.id}
        className="p-4 rounded-xl border border-slate-200/85 dark:border-purple-300/15 bg-white/75 dark:bg-white/[0.03] space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13.5px] font-bold text-slate-900 dark:text-purple-50">
                {req.title}
              </span>
              <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${statusBadgeClass}`}>
                {req.status}
              </span>
            </div>
            <div className="text-xs text-slate-500 dark:text-purple-300/75 tabular-nums">
              Requested by {req.requestedBy || 'Internal Audit'} · Due {req.dueDate || 'TBD'}
              {req.source ? ` · ${req.source}` : ''}
            </div>
          </div>
        </div>

        {attachedFiles.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {attachedFiles.map((f) => (
              <span
                key={f.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-purple-50/80 dark:bg-purple-500/15 border border-purple-200/75 dark:border-purple-300/20 text-xs text-slate-800 dark:text-purple-100"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-300 shrink-0" />
                <span className="font-medium">{f.name}</span>
                <span className="text-[11px] text-slate-500 dark:text-purple-300/70">({f.size})</span>
              </span>
            ))}
          </div>
        )}

        {req.messages && req.messages.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-purple-300/10">
            {req.messages.map((m) => (
              <div
                key={m.id}
                className="px-3 py-2 rounded-lg bg-slate-50/85 dark:bg-white/[0.04] text-xs text-slate-700 dark:text-purple-100"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-purple-300/75">
                  <strong className="text-slate-800 dark:text-purple-100">
                    {m.by} ({m.role})
                  </strong>
                  <span>{m.at}</span>
                </div>
                <p className="mt-0.5 leading-relaxed">{m.text}</p>
              </div>
            ))}
          </div>
        )}

        {req.status !== 'Accepted' && req.status !== 'Not applicable' && (
          <div className="pt-2 border-t border-slate-200/70 dark:border-purple-300/10 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300/90 dark:border-purple-300/25 bg-white/85 dark:bg-[#24193E]/85 text-xs font-semibold text-slate-700 dark:text-purple-100 hover:bg-purple-50/60 dark:hover:bg-white/10 cursor-pointer whitespace-nowrap shrink-0">
              <FileUp className="w-3.5 h-3.5 text-[#492785] dark:text-purple-300" />
              <span>{stagedFile ? stagedFile.name : 'Attach evidence file'}</span>
              <input
                type="file"
                className="sr-only"
                onChange={(e) => handleFilePick(req.id, e.target.files)}
              />
            </label>
            <input
              type="text"
              value={draftMsg}
              onChange={(e) =>
                setReplyDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
              }
              placeholder={
                isActionNeeded
                  ? 'Add submission note or clarification for Internal Audit...'
                  : 'Add follow-up comment...'
              }
              className="flex-1 px-3 py-1.5 rounded-md border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-xs text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
            />
            <button
              type="button"
              disabled={!stagedFile && !draftMsg.trim()}
              onClick={() => {
                onRespondDocumentRequest(eng.id, req.id, {
                  message: draftMsg.trim() || undefined,
                  uploadedFile: stagedFile,
                  markSubmitted: isActionNeeded || Boolean(stagedFile),
                });
                setReplyDrafts((prev) => ({ ...prev, [req.id]: '' }));
                setUploadNames((prev) => {
                  const next = { ...prev };
                  delete next[req.id];
                  return next;
                });
                setPortalNotice(`Submitted response for "${req.title}".`);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#492785] hover:bg-[#3b1f6b] disabled:opacity-45 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{stagedFile || isActionNeeded ? 'Submit to IA' : 'Send reply'}</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderSharedNoteRow = (note: WorkingNote, eng: AuditEngagement) => {
    const visibleComments = (note.comments ?? []).filter(
      (c) => c.visibility !== 'Internal'
    );
    const replyText = noteReplyDrafts[note.id] || '';
    return (
      <div
        key={note.id}
        className="p-4 rounded-xl border border-slate-200/85 dark:border-purple-300/15 bg-white/75 dark:bg-white/[0.03] space-y-2.5"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="text-[13.5px] font-bold text-slate-900 dark:text-purple-50">
              <span className="font-mono-tabular text-[#492785] dark:text-purple-300 mr-1.5">
                {note.ref}
              </span>
              {note.title}
            </div>
            <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
              Control area: {note.controlArea} · Author: {note.author} ·{' '}
              {note.hasException ? 'Exception noted' : 'No exception noted'}
            </div>
          </div>
          {note.sharedAt && (
            <span className="text-[11px] text-slate-500 dark:text-purple-300/75">
              Shared {note.sharedAt}
            </span>
          )}
        </div>
        <p className="text-xs text-slate-700 dark:text-purple-100 leading-relaxed">
          {note.conclusion || note.observations || note.testingProcedure}
        </p>

        {visibleComments.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-purple-300/10">
            {visibleComments.map((c) => (
              <div
                key={c.id}
                className="px-3 py-2 rounded-lg bg-slate-50/85 dark:bg-white/[0.04] text-xs text-slate-700 dark:text-purple-100"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-purple-300/75">
                  <strong className="text-slate-800 dark:text-purple-100">
                    {c.by} ({c.role})
                  </strong>
                  <span>{c.at}</span>
                </div>
                <p className="mt-0.5 leading-relaxed">{c.text}</p>
              </div>
            ))}
          </div>
        )}

        <div className="pt-2 border-t border-slate-200/70 dark:border-purple-300/10 flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={replyText}
            onChange={(e) =>
              setNoteReplyDrafts((prev) => ({ ...prev, [note.id]: e.target.value }))
            }
            placeholder="Write management comment or factual clarification..."
            className="flex-1 px-3 py-1.5 rounded-md border border-slate-300/90 dark:border-purple-300/25 bg-white/90 dark:bg-[#24193E]/90 text-xs text-slate-900 dark:text-purple-50 focus:outline-none focus:border-[#492785]"
          />
          <button
            type="button"
            disabled={!replyText.trim()}
            onClick={() => {
              onReplySharedNote(eng.id, note.id, replyText.trim());
              setNoteReplyDrafts((prev) => ({ ...prev, [note.id]: '' }));
              setPortalNotice(`Reply posted on ${note.ref}.`);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#492785] hover:bg-[#3b1f6b] disabled:opacity-45 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Post response</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-purple-300/75">
              Assigned engagements
            </span>
            <Inbox className="w-4 h-4 text-[#492785] dark:text-purple-300" />
          </div>
          <div className="text-[28px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular mt-1.5">
            {portalEngagements.length}
          </div>
          <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
            Scoped for {currentUser.name}
          </div>
        </div>

        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-purple-300/75">
              Document requests pending
            </span>
            <ClipboardCheck className="w-4 h-4 text-[#D97724]" />
          </div>
          <div className="text-[28px] font-bold text-[#D97724] font-mono-tabular mt-1.5">
            {totalPendingRequests}
          </div>
          <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
            Awaiting upload or returned by Internal Audit
          </div>
        </div>

        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-purple-300/75">
              Shared notes &amp; findings
            </span>
            <ShieldAlert className="w-4 h-4 text-[#492785] dark:text-purple-300" />
          </div>
          <div className="text-[28px] font-bold text-slate-900 dark:text-purple-50 font-mono-tabular mt-1.5">
            {totalSharedItems}
          </div>
          <div className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
            Items shared for auditee validation
          </div>
        </div>
      </div>

      {portalNotice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-400/25 text-xs text-emerald-900 dark:text-emerald-100 flex items-center justify-between gap-2">
          <span>{portalNotice}</span>
          <button
            type="button"
            onClick={() => setPortalNotice(null)}
            className="font-semibold hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {portalEngagements.length === 0 ? (
        <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-12 text-center space-y-2">
          <p className="text-sm font-bold text-slate-900 dark:text-purple-50">
            No audit engagements currently assigned to your workspace
          </p>
          <p className="text-xs text-slate-500 dark:text-purple-300/75 max-w-md mx-auto">
            When Internal Audit sends a Notification Letter or lists you as an Auditee Contact or Issue Owner, those engagements will appear here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Rail: Assigned Engagements */}
          <div className="lg:col-span-4 bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-4 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-purple-300/75 px-1">
              Audits involving your unit
            </h3>
            <div className="space-y-1.5">
              {portalEngagements.map((eng) => {
                const pendingCount = (eng.documentRequests ?? []).filter(
                  (r) => r.status === 'Requested' || r.status === 'Returned'
                ).length;
                const isSelected = activeEngagement?.id === eng.id;
                return (
                  <button
                    key={eng.id}
                    type="button"
                    onClick={() => setSelectedEngId(eng.id)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-purple-50/90 dark:bg-purple-500/20 border-[#492785] dark:border-purple-400'
                        : 'bg-white/60 dark:bg-white/[0.03] border-slate-200/80 dark:border-purple-300/15 hover:bg-purple-50/50 dark:hover:bg-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular text-[11px] font-bold text-[#492785] dark:text-purple-300">
                        {eng.ref}
                      </span>
                      <span className="text-[11px] font-medium text-slate-600 dark:text-purple-200">
                        {eng.status}
                      </span>
                    </div>
                    <div className="text-[13px] font-semibold text-slate-900 dark:text-purple-50 mt-0.5 leading-snug">
                      {eng.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-purple-300/75 mt-1 flex items-center justify-between gap-2">
                      <span>Lead: {eng.lead || 'Unassigned'}</span>
                      {pendingCount > 0 && (
                        <span className="font-semibold text-[#D97724]">
                          {pendingCount} pending PBC
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Pane: Collaboration Workspace */}
          {activeEngagement && (
            <div className="lg:col-span-8 space-y-5">
              <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-purple-300/75">
                      <span className="font-mono-tabular font-bold text-[#492785] dark:text-purple-300">
                        {activeEngagement.ref}
                      </span>
                      <span>·</span>
                      <span>{activeEngagement.department}</span>
                      <span>·</span>
                      <span>
                        {activeEngagement.startDate} – {activeEngagement.endDate}
                      </span>
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-purple-50 mt-1">
                      {activeEngagement.title}
                    </h2>
                  </div>
                  {onOpenInFieldwork && (
                    <button
                      type="button"
                      onClick={() => onOpenInFieldwork(activeEngagement)}
                      className="px-3 py-1.5 rounded-md border border-slate-300/90 dark:border-purple-300/25 bg-white/85 dark:bg-white/10 hover:bg-purple-50/70 dark:hover:bg-white/15 text-xs font-semibold text-[#492785] dark:text-purple-200 cursor-pointer whitespace-nowrap"
                    >
                      Open in Fieldwork
                    </button>
                  )}
                </div>

                {activeEngagement.scope && (
                  <p className="text-xs text-slate-600 dark:text-purple-200/85 leading-relaxed pt-2 border-t border-slate-200/70 dark:border-purple-300/10">
                    <strong className="text-slate-800 dark:text-purple-100">Scope: </strong>
                    {activeEngagement.scope}
                  </p>
                )}

                <div className="pt-2 border-t border-slate-200/70 dark:border-purple-300/10 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-semibold text-slate-700 dark:text-purple-200">
                    Authorized Auditee Contacts (set by Internal Audit):
                  </span>
                  {(activeEngagement.auditeeContacts ?? []).length > 0 ? (
                    (activeEngagement.auditeeContacts ?? []).map((contact) => (
                      <span
                        key={contact}
                        className="px-2 py-0.5 rounded bg-purple-100/70 dark:bg-purple-500/20 text-[#492785] dark:text-purple-200 font-medium"
                      >
                        {contact}
                      </span>
                    ))
                  ) : (
                    <span className="text-slate-500 dark:text-purple-300/75">
                      {activeEngagement.addresseeName || 'Engagement Addressee'} (default scope)
                    </span>
                  )}
                </div>
              </div>

              {/* Document Requests (PBC) */}
              <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-5 space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-purple-50">
                    Document requests (PBC)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                    Attach requested files and send responses directly to the audit team.
                  </p>
                </div>

                {(activeEngagement.documentRequests ?? []).length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 dark:text-purple-300/75 border border-dashed border-slate-200/80 dark:border-purple-300/15 rounded-lg">
                    No document requests have been issued yet for this engagement.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {(activeEngagement.documentRequests ?? []).map((req) =>
                      renderRequestRow(req, activeEngagement)
                    )}
                  </div>
                )}
              </div>

              {/* Shared Working Notes & Findings */}
              <div className="bg-white/75 dark:bg-[#1B1330]/75 backdrop-blur-xl rounded-xl border border-white/75 dark:border-purple-300/15 p-5 space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-purple-50">
                    Shared working notes &amp; observations
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-0.5">
                    Items shared by Internal Audit for management verification and comment.
                  </p>
                </div>

                {sharedNotes.length === 0 && activeEngagement.findings.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 dark:text-purple-300/75 border border-dashed border-slate-200/80 dark:border-purple-300/15 rounded-lg">
                    No working notes or draft findings have been shared with the auditee yet.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {sharedNotes.map((n) => renderSharedNoteRow(n, activeEngagement))}
                    {activeEngagement.findings.map((f) => (
                      <div
                        key={f.id}
                        className="p-4 rounded-xl border border-slate-200/85 dark:border-purple-300/15 bg-white/75 dark:bg-white/[0.03] space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[13.5px] font-bold text-slate-900 dark:text-purple-50">
                            <span className="font-mono-tabular text-[#D97724] mr-1.5">{f.ref}</span>
                            {f.title}
                          </span>
                          <span className="text-xs font-semibold text-slate-700 dark:text-purple-200">
                            {f.severity} · {f.status}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-purple-200/85 leading-relaxed">
                          {f.condition}
                        </p>
                        <div className="text-[11px] text-slate-500 dark:text-purple-300/75">
                          Action owner: {f.owner || 'TBD'} · Target date: {f.targetDate || 'TBD'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
