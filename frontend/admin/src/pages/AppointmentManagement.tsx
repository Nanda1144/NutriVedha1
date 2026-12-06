import React, { useMemo, useState } from 'react';
import {
  Search,
  Video,
  Building2,
  MessageSquare,
  CheckCircle2,
  XCircle,
  CalendarClock,
  Clock,
  CalendarCheck,
} from 'lucide-react';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Select } from '../components/common/Select';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';
import { DataTable, Column } from '../components/common/DataTable';
import { Pagination } from '../components/common/Pagination';
import { useAdminGovernanceStore } from '../store/useAdminGovernanceStore';
import { useAdminNotificationStore } from '../store/useAdminNotificationStore';
import { AdminAppointment, AppointmentStatus } from '../types';

const statusVariant = (status: AppointmentStatus) => {
  switch (status) {
    case 'CONFIRMED':
      return 'info' as const;
    case 'COMPLETED':
      return 'success' as const;
    case 'PENDING':
      return 'warning' as const;
    default:
      return 'danger' as const;
  }
};

const label = (value: string) =>
  value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

const formatSlot = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const modeIcon = (mode: AdminAppointment['mode']) => {
  if (mode === 'VIDEO') return <Video className="w-3.5 h-3.5" />;
  if (mode === 'CLINIC') return <Building2 className="w-3.5 h-3.5" />;
  return <MessageSquare className="w-3.5 h-3.5" />;
};

const PAGE_SIZE = 8;

export const AppointmentManagement: React.FC = () => {
  const { appointments, updateAppointmentStatus, rescheduleAppointment } = useAdminGovernanceStore();
  const { addToast } = useAdminNotificationStore();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [cancelTarget, setCancelTarget] = useState<AdminAppointment | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [rescheduleTarget, setRescheduleTarget] = useState<AdminAppointment | null>(null);
  const [rescheduleValue, setRescheduleValue] = useState('');

  const stats = useMemo(
    () => ({
      total: appointments.length,
      pending: appointments.filter((a) => a.status === 'PENDING').length,
      confirmed: appointments.filter((a) => a.status === 'CONFIRMED').length,
      completed: appointments.filter((a) => a.status === 'COMPLETED').length,
    }),
    [appointments]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return appointments
      .filter((appointment) => {
        const matchesStatus = statusFilter === 'ALL' || appointment.status === statusFilter;
        const matchesMode = modeFilter === 'ALL' || appointment.mode === modeFilter;
        const matchesQuery =
          !query ||
          appointment.reference.toLowerCase().includes(query) ||
          appointment.patientName.toLowerCase().includes(query) ||
          appointment.providerName.toLowerCase().includes(query);
        return matchesStatus && matchesMode && matchesQuery;
      })
      .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
  }, [appointments, search, statusFilter, modeFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const changeStatus = (appointment: AdminAppointment, status: AppointmentStatus) => {
    updateAppointmentStatus(appointment.id, status);
    addToast(
      status === 'COMPLETED' ? 'SUCCESS' : status === 'CANCELLED' ? 'WARNING' : 'INFO',
      `${appointment.reference} marked ${label(status).toLowerCase()}.`
    );
  };

  const confirmCancel = () => {
    if (!cancelTarget) return;
    if (!cancelReason.trim()) {
      addToast('WARNING', 'A cancellation reason is required.');
      return;
    }
    updateAppointmentStatus(cancelTarget.id, 'CANCELLED', cancelReason.trim());
    addToast('WARNING', `${cancelTarget.reference} has been cancelled.`);
    setCancelTarget(null);
    setCancelReason('');
  };

  const openReschedule = (appointment: AdminAppointment) => {
    setRescheduleTarget(appointment);
    setRescheduleValue(appointment.scheduledAt.slice(0, 16));
  };

  const confirmReschedule = () => {
    if (!rescheduleTarget || !rescheduleValue) {
      addToast('WARNING', 'Please choose a new date and time.');
      return;
    }
    rescheduleAppointment(rescheduleTarget.id, new Date(rescheduleValue).toISOString());
    addToast('SUCCESS', `${rescheduleTarget.reference} rescheduled successfully.`);
    setRescheduleTarget(null);
    setRescheduleValue('');
  };

  const columns: Column<AdminAppointment>[] = [
    {
      header: 'Patient / Reference',
      cell: (a) => (
        <div>
          <p className="font-semibold text-ink">{a.patientName}</p>
          <p className="text-[11px] text-ink-muted font-mono">{a.reference}</p>
        </div>
      ),
    },
    {
      header: 'Provider',
      cell: (a) => (
        <div>
          <p className="text-ink">{a.providerName}</p>
          <p className="text-[11px] text-ink-muted">{a.providerSpecialty}</p>
        </div>
      ),
    },
    {
      header: 'Mode',
      cell: (a) => (
        <Badge variant="neutral" size="sm">
          <span className="inline-flex items-center gap-1">
            {modeIcon(a.mode)} {label(a.mode)}
          </span>
        </Badge>
      ),
    },
    {
      header: 'Scheduled',
      cell: (a) => (
        <div>
          <p className="text-ink">{formatSlot(a.scheduledAt)}</p>
          <p className="text-[11px] text-ink-muted flex items-center gap-1">
            <Clock className="w-3 h-3" /> {a.durationMinutes} min
          </p>
        </div>
      ),
    },
    {
      header: 'Fee',
      cell: (a) => <span className="font-semibold text-forest">₹{a.fee}</span>,
    },
    {
      header: 'Status',
      cell: (a) => <Badge variant={statusVariant(a.status)} size="sm">{label(a.status)}</Badge>,
    },
    {
      header: 'Actions',
      className: 'text-right',
      cell: (a) => (
        <div className="flex items-center justify-end gap-1">
          {a.status === 'PENDING' && (
            <Button variant="ghost" size="sm" onClick={() => changeStatus(a, 'CONFIRMED')} aria-label="Confirm">
              <CheckCircle2 className="w-4 h-4 text-state-success" />
            </Button>
          )}
          {a.status === 'CONFIRMED' && (
            <Button variant="ghost" size="sm" onClick={() => changeStatus(a, 'COMPLETED')} aria-label="Complete">
              <CalendarCheck className="w-4 h-4 text-forest" />
            </Button>
          )}
          {(a.status === 'PENDING' || a.status === 'CONFIRMED') && (
            <>
              <Button variant="ghost" size="sm" onClick={() => openReschedule(a)} aria-label="Reschedule">
                <CalendarClock className="w-4 h-4 text-teal" />
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setCancelTarget(a)} aria-label="Cancel">
                <XCircle className="w-4 h-4 text-state-error" />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="pb-3 border-b border-surface-border">
        <h1 className="font-display text-2xl font-bold text-forest">Appointment Management</h1>
        <p className="text-xs text-ink-muted mt-1 max-w-2xl">
          Monitor teleconsultation bookings across vaidyas, nutritionists and fitness partners. Confirm, reschedule or cancel sessions and resolve scheduling conflicts.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Total Bookings', value: stats.total, tone: 'text-ink' },
          { label: 'Awaiting Confirmation', value: stats.pending, tone: 'text-state-warning' },
          { label: 'Confirmed', value: stats.confirmed, tone: 'text-teal' },
          { label: 'Completed', value: stats.completed, tone: 'text-state-success' },
        ].map((stat) => (
          <Card key={stat.label} className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">{stat.label}</p>
            <p className={`text-2xl font-bold mt-1 ${stat.tone}`}>{stat.value}</p>
          </Card>
        ))}
      </div>

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <Input
              placeholder="Search patient, provider or reference..."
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
              { value: 'PENDING', label: 'Pending' },
              { value: 'CONFIRMED', label: 'Confirmed' },
              { value: 'COMPLETED', label: 'Completed' },
              { value: 'CANCELLED', label: 'Cancelled' },
              { value: 'NO_SHOW', label: 'No show' },
            ]}
          />
          <Select
            value={modeFilter}
            onChange={(e) => {
              setModeFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: 'All modes' },
              { value: 'VIDEO', label: 'Video call' },
              { value: 'CLINIC', label: 'In clinic' },
              { value: 'CHAT', label: 'Chat' },
            ]}
          />
        </div>
      </Card>

      <div className="space-y-0">
        <DataTable
          columns={columns}
          data={paged}
          keyExtractor={(a) => a.id}
          emptyMessage="No appointments match the selected filters."
        />
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={setPage}
          totalItems={filtered.length}
          pageSize={PAGE_SIZE}
        />
      </div>

      {cancelTarget && (
        <Modal isOpen={!!cancelTarget} onClose={() => setCancelTarget(null)} title="Cancel appointment">
          <div className="space-y-4 text-sm">
            <p className="text-ink-muted">
              Cancel <strong className="text-ink">{cancelTarget.reference}</strong> for {cancelTarget.patientName}? The patient will be notified and the slot released.
            </p>
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider">Cancellation reason</label>
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                rows={3}
                placeholder="e.g. Provider unavailable due to emergency"
                className="w-full rounded-lg border border-surface-border p-2.5 text-xs text-ink focus:border-teal focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setCancelTarget(null)}>Keep appointment</Button>
              <Button variant="danger" size="sm" onClick={confirmCancel}>Confirm cancellation</Button>
            </div>
          </div>
        </Modal>
      )}

      {rescheduleTarget && (
        <Modal isOpen={!!rescheduleTarget} onClose={() => setRescheduleTarget(null)} title="Reschedule appointment">
          <div className="space-y-4 text-sm">
            <p className="text-ink-muted">
              Choose a new slot for <strong className="text-ink">{rescheduleTarget.reference}</strong>. The appointment will be set to Confirmed.
            </p>
            <Input
              label="New date & time"
              type="datetime-local"
              value={rescheduleValue}
              onChange={(e) => setRescheduleValue(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setRescheduleTarget(null)}>Cancel</Button>
              <Button variant="primary" size="sm" onClick={confirmReschedule}>Reschedule</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
