import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Download,
  Eye,
  FileHeart,
  FileImage,
  FileText,
  Lock,
  Search,
  ShieldCheck,
  ShieldX,
  Users,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Input } from '@shared';
import { Select } from '@shared';
import { Badge } from '@shared';
import { Modal } from '@shared';
import { EmptyState } from '@shared';
import {
  DemoNotice,
  DetailRow,
  DoctorPageHeader,
  DoctorStatCard,
  ReportAccessBadge,
} from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import { useToastStore } from '@shared';
import { formatDate, formatDateTime } from '../../services/doctorMockData';
import { PatientReport, ReportAccessStatus, ReportCategory } from '../../types';

const CATEGORIES: ReportCategory[] = [
  'Blood Test',
  'Medical Prescription',
  'Scan Report',
  'Diagnostic Report',
  'General Health Report',
];

const ACCESS_OPTIONS: { value: 'ALL' | ReportAccessStatus; label: string }[] = [
  { value: 'ALL', label: 'All access states' },
  { value: 'GRANTED', label: 'Access granted' },
  { value: 'DENIED', label: 'Access denied' },
  { value: 'EXPIRED', label: 'Consent expired' },
];

export const PatientReports: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const reports = useDoctorStore((s) => s.reports);
  const patients = useDoctorStore((s) => s.patients);
  const push = useToastStore((s) => s.push);

  const [search, setSearch] = useState('');
  const [patientFilter, setPatientFilter] = useState(searchParams.get('patient') || 'ALL');
  const [category, setCategory] = useState<'ALL' | ReportCategory>('ALL');
  const [access, setAccess] = useState<'ALL' | ReportAccessStatus>('ALL');
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [requestingId, setRequestingId] = useState<string | null>(null);
  const [requestedIds, setRequestedIds] = useState<string[]>([]);

  useEffect(() => {
    const patient = searchParams.get('patient');
    if (patient) setPatientFilter(patient);
  }, [searchParams]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return reports
      .filter((r) => (patientFilter === 'ALL' ? true : r.patientId === patientFilter))
      .filter((r) => (category === 'ALL' ? true : r.category === category))
      .filter((r) => (access === 'ALL' ? true : r.accessStatus === access))
      .filter(
        (r) =>
          !query ||
          r.patientName.toLowerCase().includes(query) ||
          r.patientReference.toLowerCase().includes(query) ||
          r.title.toLowerCase().includes(query) ||
          r.category.toLowerCase().includes(query)
      )
      .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  }, [reports, patientFilter, category, access, search]);

  const preview = reports.find((r) => r.id === previewId) || null;

  const grantedCount = reports.filter((r) => r.accessStatus === 'GRANTED').length;
  const restrictedCount = reports.filter((r) => r.accessStatus !== 'GRANTED').length;
  const patientOptions = [
    { value: 'ALL', label: 'All patients' },
    ...patients.map((p) => ({ value: p.id, label: `${p.fullName} (${p.reference})` })),
  ];
  const categoryOptions = [
    { value: 'ALL', label: 'All report types' },
    ...CATEGORIES.map((c) => ({ value: c, label: c })),
  ];

  const requestAccess = async (report: PatientReport) => {
    setRequestingId(report.id);
    await new Promise((resolve) => setTimeout(resolve, 600));
    setRequestingId(null);
    setRequestedIds((prev) => (prev.includes(report.id) ? prev : [...prev, report.id]));
    push({
      variant: 'info',
      title: 'Access request queued',
      message: `A consent request for ${report.patientName}'s report would be sent to the patient in the real system.`,
    });
  };

  const downloadDemo = (report: PatientReport) => {
    push({
      variant: 'info',
      title: 'Download unavailable in demo',
      message: `${report.fileName} is a placeholder. Real file storage is not connected.`,
    });
  };

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Authorised records"
        title="Patient health reports"
        subtitle="Reports are visible only when the patient has authorised access through an active care relationship."
        actions={
          <Button variant="outline" size="sm" leftIcon={<Users className="w-3.5 h-3.5" />} onClick={() => navigate('/doctor/patients')}>
            Patients
          </Button>
        }
      />

      <div className="mb-4">
        <DemoNotice>Report previews are mock text. No documents are stored or retrieved from a server.</DemoNotice>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <DoctorStatCard label="Total reports" value={reports.length} icon={FileHeart} tone="forest" />
        <DoctorStatCard label="Access granted" value={grantedCount} icon={ShieldCheck} tone="mint" />
        <DoctorStatCard label="Restricted" value={restrictedCount} icon={ShieldX} tone="amber" />
        <DoctorStatCard label="Patients with reports" value={new Set(reports.map((r) => r.patientId)).size} icon={Users} tone="teal" />
      </div>

      <Card>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search report or patient"
            leftIcon={<Search className="w-4 h-4" />}
            aria-label="Search reports"
          />
          <Select value={patientFilter} onChange={(e) => setPatientFilter(e.target.value)} options={patientOptions} aria-label="Filter by patient" />
          <Select value={category} onChange={(e) => setCategory(e.target.value as 'ALL' | ReportCategory)} options={categoryOptions} aria-label="Filter by report type" />
          <Select value={access} onChange={(e) => setAccess(e.target.value as 'ALL' | ReportAccessStatus)} options={ACCESS_OPTIONS} aria-label="Filter by access" />
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<FileHeart className="w-8 h-8" />}
            title="No reports found"
            description="No accessible reports match the selected patient, type or access filter."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filtered.map((report) => {
              const restricted = report.accessStatus !== 'GRANTED';
              return (
                <div key={report.id} className="rounded-sm border border-surface-border bg-white p-4 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="p-2 rounded-sm bg-surface-highlight text-forest shrink-0">
                        {report.fileType === 'image' ? <FileImage className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink line-clamp-2">{report.title}</p>
                        <p className="text-[10px] text-ink-muted mt-0.5">{report.patientName} · {report.patientReference}</p>
                      </div>
                    </div>
                    <ReportAccessBadge status={report.accessStatus} />
                  </div>

                  <div className="mt-3 space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-ink-muted">
                      <span>{report.category}</span>
                      <span>{formatDate(report.reportDate)}</span>
                    </div>
                    <p className={`text-[11px] rounded-sm px-2 py-1.5 ${restricted ? 'bg-amber-50 text-amber-800' : 'bg-surface-base text-ink-muted'} line-clamp-2`}>
                      {restricted ? 'Preview hidden until patient consent is active.' : report.previewSnippet}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t border-surface-border">
                    <span className="text-[10px] text-ink-muted">Uploaded {formatDateTime(report.uploadedAt)}</span>
                    <div className="flex gap-1.5">
                      {restricted ? (
                        <Button
                          size="sm"
                          variant="outline"
                          isLoading={requestingId === report.id}
                          disabled={requestedIds.includes(report.id)}
                          onClick={() => requestAccess(report)}
                          leftIcon={<Lock className="w-3.5 h-3.5" />}
                        >
                          {requestingId === report.id
                            ? 'Requesting...'
                            : requestedIds.includes(report.id)
                              ? 'Request sent'
                              : 'Request access'}
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => downloadDemo(report)} leftIcon={<Download className="w-3.5 h-3.5" />}>
                          Download
                        </Button>
                      )}
                      <Button size="sm" onClick={() => setPreviewId(report.id)} leftIcon={<Eye className="w-3.5 h-3.5" />}>
                        Preview
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Modal
        isOpen={!!preview}
        onClose={() => setPreviewId(null)}
        title={preview ? preview.title : 'Report preview'}
        description={preview ? `${preview.patientName} · ${preview.patientReference}` : undefined}
        maxWidth="xl"
      >
        {preview && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="olive" size="sm">{preview.category}</Badge>
              <ReportAccessBadge status={preview.accessStatus} />
              <span className="text-[11px] text-ink-muted">{preview.fileName}</span>
            </div>

            {preview.accessStatus === 'GRANTED' ? (
              <div className="rounded-sm border border-surface-border bg-surface-base p-4">
                <div className="flex items-center justify-between border-b border-surface-border pb-2 mb-3">
                  <div>
                    <p className="text-xs font-semibold text-ink">NutriVedha clinical report</p>
                    <p className="text-[10px] text-ink-muted">Demonstration preview · not a real medical document</p>
                  </div>
                  <FileText className="w-5 h-5 text-teal" />
                </div>
                <p className="text-xs text-ink leading-relaxed whitespace-pre-line">{preview.previewSnippet}</p>
                {preview.notes && (
                  <div className="mt-3 pt-3 border-t border-surface-border">
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-ink-muted mb-1">Doctor notes</p>
                    <p className="text-xs text-ink-muted">{preview.notes}</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-sm border border-amber-200 bg-amber-50/70 p-5 flex items-start gap-3">
                <Lock className="w-5 h-5 text-state-warning shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-amber-900">
                    {preview.accessStatus === 'EXPIRED' ? 'Patient consent has expired' : 'Access not authorised'}
                  </p>
                  <p className="text-xs text-amber-800 mt-1">{preview.accessNote || 'This report is hidden until the patient grants access.'}</p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-3"
                    isLoading={requestingId === preview.id}
                    disabled={requestedIds.includes(preview.id)}
                    onClick={() => requestAccess(preview)}
                    leftIcon={<ShieldX className="w-3.5 h-3.5" />}
                  >
                    {requestingId === preview.id
                      ? 'Requesting...'
                      : requestedIds.includes(preview.id)
                        ? 'Request sent'
                        : 'Request renewed consent'}
                  </Button>
                </div>
              </div>
            )}

            <div className="rounded-sm border border-surface-border p-3">
              <DetailRow label="Report category" value={preview.category} />
              <DetailRow label="Report date" value={formatDate(preview.reportDate)} />
              <DetailRow label="Uploaded" value={formatDateTime(preview.uploadedAt)} />
              <DetailRow label="Patient reference" value={preview.patientReference} />
              <DetailRow label="Access status" value={<ReportAccessBadge status={preview.accessStatus} />} />
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPreviewId(null)}>Close</Button>
              {preview.accessStatus === 'GRANTED' && (
                <Button onClick={() => downloadDemo(preview)} leftIcon={<Download className="w-4 h-4" />}>Download demo</Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
