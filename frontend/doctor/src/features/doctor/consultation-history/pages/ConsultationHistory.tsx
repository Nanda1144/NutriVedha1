import React, { useMemo, useState } from 'react';
import {
  CalendarRange,
  Eye,
  History,
  Printer,
  Search,
  Stethoscope,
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
  SectionHeading,
} from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import { useToastStore } from '@shared';
import { formatDate, formatDateTime } from '../../services/doctorMockData';
import { printPrescription } from '../../utils';
import { ConsultationRecord } from '../../types';

export const ConsultationHistory: React.FC = () => {
  const consultations = useDoctorStore((s) => s.consultations);
  const patients = useDoctorStore((s) => s.patients);
  const prescriptions = useDoctorStore((s) => s.prescriptions);
  const profile = useDoctorStore((s) => s.profile);
  const push = useToastStore((s) => s.push);

  const [search, setSearch] = useState('');
  const [patientFilter, setPatientFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return consultations
      .filter((c) => (patientFilter === 'ALL' ? true : c.patientId === patientFilter))
      .filter((c) => {
        const date = c.date.slice(0, 10);
        if (fromDate && date < fromDate) return false;
        if (toDate && date > toDate) return false;
        return true;
      })
      .filter(
        (c) =>
          !query ||
          c.patientName.toLowerCase().includes(query) ||
          c.patientReference.toLowerCase().includes(query) ||
          c.reference.toLowerCase().includes(query) ||
          c.appointmentRef.toLowerCase().includes(query) ||
          c.summary.toLowerCase().includes(query)
      )
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [consultations, patientFilter, fromDate, toDate, search]);

  const detail = consultations.find((c) => c.id === detailId) || null;
  const detailPrescription = detail?.prescriptionRef
    ? prescriptions.find((p) => p.reference === detail.prescriptionRef)
    : null;

  const patientOptions = [
    { value: 'ALL', label: 'All patients' },
    ...patients.map((p) => ({ value: p.id, label: `${p.fullName} (${p.reference})` })),
  ];

  const handlePrint = () => {
    if (!detailPrescription) {
      push({ variant: 'info', title: 'No prescription linked', message: 'This consultation has no linked prescription to print.' });
      return;
    }
    printPrescription(detailPrescription, profile);
  };

  const openDetail = (record: ConsultationRecord) => setDetailId(record.id);

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Clinical archive"
        title="Consultation history"
        subtitle="Review completed consultations, clinical notes and linked prescription records."
      />

      <div className="mb-4">
        <DemoNotice>History is generated from local mock consultations. No live clinical archive is connected.</DemoNotice>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <DoctorStatCard label="Consultations" value={consultations.length} icon={History} tone="forest" />
        <DoctorStatCard label="Patients seen" value={new Set(consultations.map((c) => c.patientId)).size} icon={Users} tone="teal" />
        <DoctorStatCard label="With prescription" value={consultations.filter((c) => c.prescriptionRef).length} icon={Stethoscope} tone="mint" />
        <DoctorStatCard label="Follow-ups planned" value={consultations.filter((c) => c.followUp).length} icon={CalendarRange} tone="amber" />
      </div>

      <Card>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search patient or summary"
            leftIcon={<Search className="w-4 h-4" />}
            aria-label="Search consultations"
          />
          <Select value={patientFilter} onChange={(e) => setPatientFilter(e.target.value)} options={patientOptions} aria-label="Filter by patient" />
          <Input label="From" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          <Input label="To" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<History className="w-8 h-8" />}
            title="No consultations found"
            description="Adjust the patient, date range or search filters to see earlier records."
          />
        ) : (
          <div className="space-y-2">
            {filtered.map((record) => (
              <div key={record.id} className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-sm border border-surface-border bg-white p-3 hover:border-teal/40 transition-colors">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold text-ink">{record.patientName}</p>
                    <span className="text-[10px] text-ink-muted">{record.patientReference}</span>
                    <Badge variant="olive" size="sm">{record.mode}</Badge>
                    {record.prescriptionRef && <Badge variant="success" size="sm">Rx linked</Badge>}
                  </div>
                  <p className="text-[11px] text-ink-muted mt-0.5 line-clamp-2">{record.summary}</p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[10px] text-ink-muted">
                    <span>{formatDateTime(record.date)}</span>
                    <span>{record.reference}</span>
                    <span>Appointment {record.appointmentRef}</span>
                    <span>Follow-up {record.followUp}</span>
                  </div>
                </div>
                <Button size="sm" variant="outline" onClick={() => openDetail(record)} leftIcon={<Eye className="w-3.5 h-3.5" />}>
                  View details
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        isOpen={!!detail}
        onClose={() => setDetailId(null)}
        title={detail ? `${detail.patientName} — consultation` : 'Consultation'}
        description={detail?.reference}
        maxWidth="lg"
      >
        {detail && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="olive" size="sm">{detail.mode}</Badge>
              <Badge variant="success" size="sm">{detail.followUp} follow-up</Badge>
              <span className="text-[11px] text-ink-muted">{formatDateTime(detail.date)}</span>
            </div>

            <div className="rounded-sm border border-surface-border p-3">
              <DetailRow label="Patient" value={`${detail.patientName} · ${detail.patientReference}`} />
              <DetailRow label="Appointment reference" value={detail.appointmentRef} />
              <DetailRow label="Consultation reference" value={detail.reference} />
              <DetailRow label="Consultation date" value={formatDateTime(detail.date)} />
              <DetailRow label="Mode" value={detail.mode} />
              <DetailRow label="Follow-up" value={detail.followUp} />
              <DetailRow label="Prescription" value={detail.prescriptionRef || 'No prescription linked'} />
            </div>

            <div className="rounded-sm border border-surface-border p-3">
              <SectionHeading title="Consultation summary" />
              <p className="text-xs text-ink-muted leading-relaxed">{detail.summary}</p>
            </div>

            <div className="rounded-sm border border-surface-border p-3">
              <SectionHeading title="Clinical notes" />
              <p className="text-xs text-ink-muted leading-relaxed">{detail.notes}</p>
            </div>

            {detailPrescription && (
              <div className="rounded-sm border border-surface-border p-3">
                <SectionHeading title="Prescription preview" subtitle={detailPrescription.reference} />
                <div className="space-y-1.5">
                  {detailPrescription.medicines.map((med) => (
                    <div key={med.id} className="flex items-start justify-between gap-2 text-xs border-b border-surface-border/70 last:border-0 py-1.5">
                      <div>
                        <p className="font-medium text-ink">{med.name}</p>
                        <p className="text-[10px] text-ink-muted">{med.instructions}</p>
                      </div>
                      <p className="text-[10px] text-ink-muted text-right shrink-0">{med.dosage}<br />{med.frequency}<br />{med.duration}</p>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-ink-muted mt-2"><span className="font-semibold text-ink">Advice:</span> {detailPrescription.advice}</p>
                <p className="text-[10px] text-ink-muted mt-1">Dated {formatDate(detailPrescription.date)}</p>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => setDetailId(null)}>Close</Button>
              {detailPrescription && (
                <Button onClick={handlePrint} leftIcon={<Printer className="w-4 h-4" />}>Print prescription</Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
