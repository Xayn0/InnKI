import { ArrowLeft, Download, MessageSquareText, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLoadAssistantAccount } from '@/features/ai';
import { saveFile } from '@/shared/lib/shareFiles';
import { Button, Dialog, DialogContent, IconButton, Select, Spinner } from '@/shared/ui';
import { useNow } from '../../hooks/useNow';
import { formatDate } from '../../model/days';
import { buildReportHtml, reportFilename } from '../../model/reportHtml';
import { useStudyReportStore } from '../../state/studyReportStore';
import { ReportChat } from './ReportChat';
import { ReportGeneratorPanel } from './ReportGeneratorPanel';
import { ReportViewer } from './ReportViewer';

type ViewMode = 'report' | 'new' | 'chat';

interface PerformanceReviewDialogProps {
  reportId?: string;
  onClose: () => void;
}

export function PerformanceReviewDialog({ reportId, onClose }: PerformanceReviewDialogProps) {
  useLoadAssistantAccount();

  const now = useNow();
  const reports = useStudyReportStore((state) => state.reports);
  const generating = useStudyReportStore((state) => state.generating);
  const generateReport = useStudyReportStore((state) => state.generateReport);
  const deleteReport = useStudyReportStore((state) => state.deleteReport);

  const [selectedId, setSelectedId] = useState<string | null>(
    () => reportId ?? reports[0]?.id ?? null,
  );
  const [mode, setMode] = useState<ViewMode>(() => {
    if (reportId && reports.some((item) => item.id === reportId)) return 'report';
    if (generating && !reportId) return 'new';
    return reports.length > 0 ? 'report' : 'new';
  });
  const handledReportIdRef = useRef<string | null>(
    reportId && reports.some((item) => item.id === reportId) ? reportId : null,
  );
  const prevGeneratingRef = useRef(generating);
  const prevTopIdRef = useRef<string | null>(reports[0]?.id ?? null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [model, setModel] = useState('auto');

  useEffect(() => {
    if (
      reportId &&
      handledReportIdRef.current !== reportId &&
      reports.some((item) => item.id === reportId)
    ) {
      handledReportIdRef.current = reportId;
      setSelectedId(reportId);
      setMode('report');
    } else if (
      prevGeneratingRef.current &&
      !generating &&
      reports[0]?.id &&
      reports[0].id !== prevTopIdRef.current
    ) {
      setSelectedId(reports[0].id);
      setMode('report');
    }
    prevGeneratingRef.current = generating;
    prevTopIdRef.current = reports[0]?.id ?? null;
  }, [reportId, generating, reports]);

  const activeReport =
    reports.find((item) => item.id === selectedId) ??
    (mode === 'new' ? null : (reports[0] ?? null));

  const effectiveMode: ViewMode = activeReport === null ? 'new' : mode === 'chat' ? 'chat' : mode;

  const handleGenerate = async () => {
    const created = await generateReport({
      fromDate: fromDate.trim() || null,
      toDate: toDate.trim() || null,
      model,
      now,
    });
    if (created) {
      setSelectedId(created.id);
      setMode('report');
    }
  };

  const handleDownload = () => {
    if (!activeReport) return;
    const html = buildReportHtml(activeReport);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    saveFile(blob, reportFilename(activeReport));
  };

  const handleDelete = async () => {
    if (!activeReport) return;
    const remaining = reports.filter((item) => item.id !== activeReport.id);
    await deleteReport(activeReport.id);
    if (remaining.length > 0) {
      setSelectedId(remaining[0]!.id);
      setMode('report');
    } else {
      setSelectedId(null);
      setMode('new');
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        bare
        size="lg"
        title="Performance review"
        className="top-[5dvh] flex max-h-[90dvh] max-w-4xl flex-col overflow-hidden"
      >
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-raised px-4 py-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg">
              <Sparkles aria-hidden className="size-4 text-accent" />
              Performance review
            </span>
            {reports.length > 0 && (
              <Select
                aria-label="Saved performance reviews"
                value={activeReport?.id ?? reports[0]!.id}
                onChange={(event) => {
                  setSelectedId(event.target.value);
                  if (mode === 'new') setMode('report');
                }}
                className="min-w-44 max-w-xs flex-1"
              >
                {reports.map((entry) => {
                  const date = new Date(entry.createdAt);
                  const dateLabel = Number.isNaN(date.getTime()) ? '' : ` · ${formatDate(date)}`;
                  return (
                    <option key={entry.id} value={entry.id}>
                      {entry.report.title}
                      {dateLabel}
                    </option>
                  );
                })}
              </Select>
            )}
            {generating && effectiveMode !== 'new' && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-ai-soft px-2.5 py-1 text-xs font-medium text-accent">
                <Spinner className="size-3" />
                Generating…
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {effectiveMode === 'new' && reports.length > 0 && (
              <Button size="sm" variant="secondary" onClick={() => setMode('report')}>
                <ArrowLeft aria-hidden className="size-3.5" />
                Back to report
              </Button>
            )}
            {effectiveMode !== 'new' && (
              <Button size="sm" variant="secondary" onClick={() => setMode('new')}>
                <Plus aria-hidden className="size-3.5" />
                New review
              </Button>
            )}

            {activeReport && effectiveMode !== 'new' && (
              <>
                <Button size="sm" variant="secondary" onClick={handleDownload}>
                  <Download aria-hidden className="size-3.5" />
                  Download HTML
                </Button>
                <Button
                  size="sm"
                  variant={effectiveMode === 'chat' ? 'primary' : 'secondary'}
                  onClick={() => setMode(effectiveMode === 'chat' ? 'report' : 'chat')}
                >
                  <MessageSquareText aria-hidden className="size-3.5" />
                  {effectiveMode === 'chat' ? 'View report' : 'Talk about your results'}
                  {activeReport.chat.length > 0 && effectiveMode !== 'chat' && (
                    <span className="rounded-full bg-surface-active px-1.5 text-[11px] tabular-nums">
                      {activeReport.chat.length}
                    </span>
                  )}
                </Button>
                <IconButton label="Delete report" size="sm" onClick={() => void handleDelete()}>
                  <Trash2 />
                </IconButton>
              </>
            )}

            <IconButton label="Close" size="sm" onClick={onClose}>
              <X />
            </IconButton>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-surface">
          {effectiveMode === 'new' ? (
            <ReportGeneratorPanel
              fromDate={fromDate}
              toDate={toDate}
              model={model}
              now={now}
              onFromDateChange={setFromDate}
              onToDateChange={setToDate}
              onModelChange={setModel}
              onGenerate={() => void handleGenerate()}
            />
          ) : effectiveMode === 'chat' && activeReport ? (
            <ReportChat report={activeReport} model={model} onModelChange={setModel} />
          ) : activeReport ? (
            <ReportViewer entry={activeReport} onOpenChat={() => setMode('chat')} />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
