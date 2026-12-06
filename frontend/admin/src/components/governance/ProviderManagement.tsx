import React, { useMemo, useState } from 'react';
import {
  Search,
  Eye,
  CheckCircle2,
  XCircle,
  Ban,
  RotateCcw,
  MapPin,
  Star,
  FileText,
  Clock,
  ShieldCheck,
  Plus,
  UserCheck,
  Download,
} from 'lucide-react';
import { Card } from '../common/Card';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Select } from '../common/Select';
import { Badge } from '../common/Badge';
import { Modal } from '../common/Modal';
import { DataTable, Column } from '../common/DataTable';
import { Pagination } from '../common/Pagination';
import { EmptyState } from '../common/EmptyState';
import { useAdminGovernanceStore } from '../../store/useAdminGovernanceStore';
import { useAdminAuthStore } from '../../store/useAdminAuthStore';
import { useAdminNotificationStore } from '../../store/useAdminNotificationStore';
import { ProviderDocument, ProviderKind, ProviderStatus, ServiceProvider } from '../../types';

interface ProviderManagementProps {
  kind: ProviderKind;
  title: string;
  subtitle: string;
  entityLabel: string;
  specialtyLabel: string;
}

const statusVariant = (status: ProviderStatus) => {
  switch (status) {
    case 'APPROVED':
      return 'success' as const;
    case 'PENDING':
      return 'warning' as const;
    case 'REJECTED':
    case 'SUSPENDED':
      return 'danger' as const;
    default:
      return 'neutral' as const;
  }
};

const statusLabel = (status: ProviderStatus) =>
  status.charAt(0) + status.slice(1).toLowerCase();

const initials = (name: string) =>
  name
    .replace(/^(Dr\.?|Acharya)\s+/i, '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

const PAGE_SIZE = 8;

export const ProviderManagement: React.FC<ProviderManagementProps> = ({
  kind,
  title,
  subtitle,
  entityLabel,
  specialtyLabel,
}) => {
  const { providers, updateProviderStatus, updateProviderNotes, toggleProviderDocumentVerified } = useAdminGovernanceStore();
  const { admin } = useAdminAuthStore();
  const { addToast } = useAdminNotificationStore();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<ServiceProvider | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [actionTarget, setActionTarget] = useState<{
    provider: ServiceProvider;
    nextStatus: ProviderStatus;
  } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [docPreview, setDocPreview] = useState<ProviderDocument | null>(null);

  const scoped = useMemo(
    () => providers.filter((provider) => provider.kind === kind),
    [providers, kind]
  );

  const stats = useMemo(
    () => ({
      total: scoped.length,
      pending: scoped.filter((p) => p.status === 'PENDING').length,
      approved: scoped.filter((p) => p.status === 'APPROVED').length,
      suspended: scoped.filter((p) => p.status === 'SUSPENDED').length,
    }),
    [scoped]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return scoped.filter((provider) => {
      const matchesStatus = statusFilter === 'ALL' || provider.status === statusFilter;
      const matchesQuery =
        !query ||
        provider.fullName.toLowerCase().includes(query) ||
        (provider.businessName || '').toLowerCase().includes(query) ||
        provider.email.toLowerCase().includes(query) ||
        provider.city.toLowerCase().includes(query) ||
        provider.specialty.toLowerCase().includes(query);
      return matchesStatus && matchesQuery;
    });
  }, [scoped, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const openDetail = (provider: ServiceProvider) => {
    setDetail(provider);
    setNotesDraft(provider.notes || '');
  };

  const askAction = (provider: ServiceProvider, nextStatus: ProviderStatus) => {
    setDetail(null);
    setActionTarget({ provider, nextStatus });
    setActionReason('');
  };

  const toggleDocument = (doc: ProviderDocument) => {
    if (!detail) return;
    toggleProviderDocumentVerified(detail.id, doc.id);
    setDetail({
      ...detail,
      documents: detail.documents.map((item) =>
        item.id === doc.id ? { ...item, verified: !item.verified } : item
      ),
    });
    addToast('SUCCESS', `${doc.label} marked ${doc.verified ? 'unverified' : 'verified'}.`);
  };

  const downloadDocument = (doc: ProviderDocument) => {
    const content = [
      'NutriVedha — verification document (demo placeholder)',
      '',
      `Provider: ${detail?.fullName ?? 'Provider'}`,
      `Document: ${doc.label}`,
      `File: ${doc.fileName}`,
      `Uploaded: ${formatDate(doc.uploadedAt)}`,
      `Status: ${doc.verified ? 'Verified' : 'Unverified'}`,
      '',
      'This is a demonstration file generated by the admin portal. No real document is stored.',
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = doc.fileName.replace(/\.pdf$/i, '') + '.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    addToast('SUCCESS', `${doc.label} downloaded (demo placeholder).`);
  };

  const confirmAction = () => {
    if (!actionTarget) return;
    const { provider, nextStatus } = actionTarget;
    const needsReason = nextStatus === 'REJECTED' || nextStatus === 'SUSPENDED';
    if (needsReason && !actionReason.trim()) {
      addToast('WARNING', 'Please provide a reason for this decision.');
      return;
    }
    updateProviderStatus(
      provider.id,
      nextStatus,
      actionReason.trim() ||
        (nextStatus === 'APPROVED' ? 'Application approved after document verification.' : 'Status updated by administrator.'),
      admin?.name || 'Administrator'
    );
    addToast(
      nextStatus === 'APPROVED' ? 'SUCCESS' : nextStatus === 'REJECTED' ? 'ERROR' : 'WARNING',
      `${provider.fullName} is now ${statusLabel(nextStatus).toLowerCase()}.`
    );
    setActionTarget(null);
    setActionReason('');
    setDetail(null);
  };

  const saveNotes = () => {
    if (!detail) return;
    updateProviderNotes(detail.id, notesDraft);
    addToast('SUCCESS', 'Internal review notes saved.');
    setDetail({ ...detail, notes: notesDraft });
  };

  const columns: Column<ServiceProvider>[] = [
    {
      header: entityLabel,
      cell: (p) => (
        <div className="flex items-center gap-3">
          {p.avatarUrl ? (
            <img src={p.avatarUrl} alt={p.fullName} className="w-9 h-9 rounded-full object-cover border border-surface-border" />
          ) : (
            <div className="w-9 h-9 rounded-full bg-teal-soft text-forest flex items-center justify-center text-xs font-bold">
              {initials(p.fullName)}
            </div>
          )}
          <div className="min-w-0">
            <p className="font-semibold text-ink truncate">{p.fullName}</p>
            <p className="text-[11px] text-ink-muted truncate">
              {p.businessName && p.businessName !== `${p.fullName} Wellness` ? p.businessName : p.email}
            </p>
          </div>
        </div>
      ),
    },
    {
      header: specialtyLabel,
      cell: (p) => (
        <div>
          <p className="text-ink">{p.specialty}</p>
          <p className="text-[11px] text-ink-muted flex items-center gap-1 mt-0.5">
            <Star className="w-3 h-3 text-state-warning fill-state-warning" />
            {p.rating.toFixed(1)} · {p.experienceYears} yrs
          </p>
        </div>
      ),
    },
    {
      header: 'Location',
      cell: (p) => (
        <span className="inline-flex items-center gap-1 text-ink-muted">
          <MapPin className="w-3.5 h-3.5" />
          {p.city}
        </span>
      ),
    },
    {
      header: 'Applied',
      cell: (p) => <span className="text-ink-muted">{formatDate(p.appliedAt)}</span>,
    },
    {
      header: 'Status',
      cell: (p) => <Badge variant={statusVariant(p.status)} size="sm">{statusLabel(p.status)}</Badge>,
    },
    {
      header: 'Actions',
      className: 'text-right',
      cell: (p) => (
        <div className="flex items-center justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={() => openDetail(p)} aria-label={`Review ${p.fullName}`}>
            <Eye className="w-4 h-4 text-forest" />
          </Button>
          {['PENDING', 'REJECTED', 'INACTIVE'].includes(p.status) && (
            <Button variant="ghost" size="sm" onClick={() => askAction(p, 'APPROVED')} aria-label="Approve">
              <CheckCircle2 className="w-4 h-4 text-state-success" />
            </Button>
          )}
          {(p.status === 'PENDING' || p.status === 'APPROVED') && (
            <Button variant="ghost" size="sm" onClick={() => askAction(p, 'REJECTED')} aria-label="Reject">
              <XCircle className="w-4 h-4 text-state-error" />
            </Button>
          )}
          {p.status === 'APPROVED' && (
            <Button variant="ghost" size="sm" onClick={() => askAction(p, 'SUSPENDED')} aria-label="Suspend">
              <Ban className="w-4 h-4 text-state-warning" />
            </Button>
          )}
          {p.status === 'SUSPENDED' && (
            <Button variant="ghost" size="sm" onClick={() => askAction(p, 'APPROVED')} aria-label="Reactivate">
              <RotateCcw className="w-4 h-4 text-forest" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const statCards = [
    { label: 'Total', value: stats.total, tone: 'text-ink' },
    { label: 'Pending Review', value: stats.pending, tone: 'text-state-warning' },
    { label: 'Approved', value: stats.approved, tone: 'text-state-success' },
    { label: 'Suspended', value: stats.suspended, tone: 'text-state-error' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-3 border-b border-surface-border">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest">{title}</h1>
          <p className="text-xs text-ink-muted mt-1 max-w-2xl">{subtitle}</p>
        </div>
        <Button variant="primary" size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => addToast('INFO', `${entityLabel} onboarding invites are issued from the public partner portal.`)}>
          Invite {entityLabel.replace(/ Management$/, '')}
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {statCards.map((stat) => (
          <Card key={stat.label} className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">{stat.label}</p>
            <p className={`text-2xl font-bold mt-1 ${stat.tone}`}>{stat.value}</p>
          </Card>
        ))}
      </div>

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <Input
              placeholder={`Search ${entityLabel.replace(/ Management$/, '').toLowerCase()}, city or specialty...`}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              icon={<Search className="w-4 h-4" />}
            />
          </div>
          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: 'All statuses' },
              { value: 'PENDING', label: 'Pending review' },
              { value: 'APPROVED', label: 'Approved' },
              { value: 'REJECTED', label: 'Rejected' },
              { value: 'SUSPENDED', label: 'Suspended' },
              { value: 'INACTIVE', label: 'Inactive' },
            ]}
          />
        </div>
      </Card>

      {filtered.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={UserCheck}
            title="No providers match these filters"
            description="Try clearing the search term or selecting a different onboarding status."
          />
        </Card>
      ) : (
        <div className="space-y-0">
          <DataTable columns={columns} data={paged} keyExtractor={(p) => p.id} />
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setPage}
            totalItems={filtered.length}
            pageSize={PAGE_SIZE}
          />
        </div>
      )}

      {detail && (
        <Modal isOpen={!!detail} onClose={() => setDetail(null)} title={`${detail.fullName} · Review`} maxWidth="2xl">
          <div className="space-y-5 text-sm">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-surface-border">
              <div className="flex items-center gap-3">
                {detail.avatarUrl ? (
                  <img src={detail.avatarUrl} alt={detail.fullName} className="w-14 h-14 rounded-full object-cover border border-surface-border" />
                ) : (
                  <div className="w-14 h-14 rounded-full bg-teal-soft text-forest flex items-center justify-center text-lg font-bold">
                    {initials(detail.fullName)}
                  </div>
                )}
                <div>
                  <p className="font-semibold text-ink">{detail.fullName}</p>
                  <p className="text-xs text-ink-muted">{detail.specialty}</p>
                  <p className="text-xs text-ink-muted">{detail.email} · {detail.mobile}</p>
                </div>
              </div>
              <Badge variant={statusVariant(detail.status)}>{statusLabel(detail.status)}</Badge>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'City', value: detail.city },
                { label: 'Experience', value: `${detail.experienceYears} yrs` },
                { label: 'Rating', value: detail.rating.toFixed(1) },
                {
                  label: detail.consultationFee ? 'Consultation' : detail.commissionPct ? 'Commission' : 'Vehicle',
                  value: detail.consultationFee
                    ? `₹${detail.consultationFee}`
                    : detail.commissionPct
                    ? `${detail.commissionPct}%`
                    : detail.vehicleType || '—',
                },
              ].map((item) => (
                <div key={item.label} className="rounded-lg border border-surface-border bg-surface-base p-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-ink-muted">{item.label}</p>
                  <p className="text-xs font-semibold text-ink mt-0.5">{item.value}</p>
                </div>
              ))}
            </div>

            {detail.serviceZones && detail.serviceZones.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-ink mb-1.5">Service zones</p>
                <div className="flex flex-wrap gap-1.5">
                  {detail.serviceZones.map((zone) => (
                    <Badge key={zone} variant="info" size="sm">{zone}</Badge>
                  ))}
                </div>
              </div>
            )}

            <div>
              <p className="text-xs font-semibold text-ink mb-1.5 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" /> Verification documents
              </p>
              <div className="space-y-1.5">
                {detail.documents.map((doc) => (
                  <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-surface-border px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-ink">{doc.label}</p>
                      <p className="text-[11px] text-ink-muted">{doc.fileName} · {formatDate(doc.uploadedAt)}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={doc.verified ? 'success' : 'warning'} size="sm">
                        {doc.verified ? 'Verified' : 'Unverified'}
                      </Badge>
                      <button
                        type="button"
                        onClick={() => setDocPreview(doc)}
                        className="p-1.5 rounded-md text-ink-muted hover:bg-surface-base hover:text-forest cursor-pointer"
                        aria-label={`Preview ${doc.label}`}
                        title="Preview document"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadDocument(doc)}
                        className="p-1.5 rounded-md text-ink-muted hover:bg-surface-base hover:text-forest cursor-pointer"
                        aria-label={`Download ${doc.label}`}
                        title="Download demo file"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <Button size="sm" variant="outline" onClick={() => toggleDocument(doc)}>
                        {doc.verified ? 'Unverify' : 'Verify'}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-ink mb-1.5 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> Status history
              </p>
              <div className="space-y-2">
                {detail.statusHistory.map((event) => (
                  <div key={event.id} className="text-xs border-l-2 border-mint pl-3">
                    <p className="font-medium text-ink">
                      {statusLabel(event.previousStatus)} → {statusLabel(event.newStatus)}
                    </p>
                    <p className="text-ink-muted">{event.reason}</p>
                    <p className="text-[10px] text-ink-muted mt-0.5">
                      {event.changedBy} · {formatDate(event.timestamp)}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-ink mb-1.5 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" /> Internal review notes
              </p>
              <textarea
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                rows={3}
                placeholder="Add private compliance notes for this provider..."
                className="w-full rounded-lg border border-surface-border p-2.5 text-xs text-ink focus:border-teal focus:outline-none"
              />
              <div className="flex justify-end mt-2">
                <Button variant="outline" size="sm" onClick={saveNotes}>Save notes</Button>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-surface-border">
              {detail.status !== 'APPROVED' && (
                <Button variant="primary" size="sm" icon={<CheckCircle2 className="w-4 h-4" />} onClick={() => askAction(detail, 'APPROVED')}>
                  Approve
                </Button>
              )}
              {(detail.status === 'PENDING' || detail.status === 'APPROVED') && (
                <Button variant="danger" size="sm" icon={<XCircle className="w-4 h-4" />} onClick={() => askAction(detail, 'REJECTED')}>
                  Reject
                </Button>
              )}
              {detail.status === 'APPROVED' && (
                <Button variant="outline" size="sm" icon={<Ban className="w-4 h-4" />} onClick={() => askAction(detail, 'SUSPENDED')}>
                  Suspend
                </Button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {actionTarget && (
        <Modal
          isOpen={!!actionTarget}
          onClose={() => setActionTarget(null)}
          title={`${statusLabel(actionTarget.nextStatus)} ${actionTarget.provider.fullName}?`}
        >
          <div className="space-y-4 text-sm">
            <p className="text-ink-muted">
              This updates the provider's onboarding status and records the decision in the administrative audit trail.
            </p>
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider">
                Reason {['REJECTED', 'SUSPENDED'].includes(actionTarget.nextStatus) ? '(required)' : '(optional)'}
              </label>
              <textarea
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                rows={3}
                placeholder="Explain the decision for the audit record..."
                className="w-full rounded-lg border border-surface-border p-2.5 text-xs text-ink focus:border-teal focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setActionTarget(null)}>Cancel</Button>
              <Button
                variant={actionTarget.nextStatus === 'REJECTED' || actionTarget.nextStatus === 'SUSPENDED' ? 'danger' : 'primary'}
                size="sm"
                onClick={confirmAction}
              >
                Confirm {statusLabel(actionTarget.nextStatus)}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      <Modal
        isOpen={!!docPreview}
        onClose={() => setDocPreview(null)}
        title={docPreview ? `${docPreview.label} · Preview` : 'Document preview'}
        maxWidth="lg"
      >
        {docPreview && (
          <div className="space-y-4">
            <div className="rounded-lg border border-surface-border bg-surface-base p-4">
              <div className="flex items-center justify-between border-b border-surface-border pb-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-teal">NutriVedha verification</p>
                  <p className="text-lg font-display font-semibold text-ink mt-0.5">{docPreview.label}</p>
                </div>
                <Badge variant={docPreview.verified ? 'success' : 'warning'}>
                  {docPreview.verified ? 'Verified' : 'Unverified'}
                </Badge>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 text-xs">
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-ink-muted">Provider</dt>
                  <dd className="font-medium text-ink mt-0.5">{detail?.fullName ?? 'Provider'}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-ink-muted">File name</dt>
                  <dd className="font-medium text-ink mt-0.5 break-all">{docPreview.fileName}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-ink-muted">Uploaded</dt>
                  <dd className="font-medium text-ink mt-0.5">{formatDate(docPreview.uploadedAt)}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-ink-muted">Record type</dt>
                  <dd className="font-medium text-ink mt-0.5">Mock onboarding document</dd>
                </div>
              </dl>
              <div className="mt-4 rounded-md border border-dashed border-surface-border bg-white p-6 text-center">
                <FileText className="w-10 h-10 text-ink-muted/50 mx-auto" />
                <p className="text-xs text-ink-muted mt-2">
                  Document contents are not stored in this frontend demo. Use download to save a placeholder copy.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDocPreview(null)}>Close</Button>
              <Button variant="outline" size="sm" icon={<Download className="w-4 h-4" />} onClick={() => downloadDocument(docPreview)}>
                Download
              </Button>
              <Button variant="primary" size="sm" onClick={() => { toggleDocument(docPreview); setDocPreview({ ...docPreview, verified: !docPreview.verified }); }}>
                {docPreview.verified ? 'Mark unverified' : 'Mark verified'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
