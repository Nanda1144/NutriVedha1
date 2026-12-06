import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ClipboardList,
  Eye,
  FilePlus2,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Input } from '@shared';
import { Select } from '@shared';
import { Badge } from '@shared';
import { Modal } from '@shared';
import { EmptyState } from '@shared';
import {
  ConfirmDialog,
  DemoNotice,
  DetailRow,
  DoctorPageHeader,
  DoctorStatCard,
  PrescriptionStatusBadge,
  SectionHeading,
} from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import { useToastStore } from '@shared';
import { dateWithOffset, formatDate } from '../../services/doctorMockData';
import { printPrescription } from '../../utils';
import { MedicineRow, Prescription, PrescriptionStatus } from '../../types';

interface MedicineDraft {
  id: string;
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
}

interface RxForm {
  patientId: string;
  consultationRef: string;
  date: string;
  diagnosis: string;
  advice: string;
  followUp: string;
  medicines: MedicineDraft[];
}

const emptyMedicine = (): MedicineDraft => ({
  id: `med_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
  name: '',
  dosage: '',
  frequency: '',
  duration: '',
  instructions: '',
});

const makeForm = (patientId = ''): RxForm => ({
  patientId,
  consultationRef: '',
  date: dateWithOffset(0),
  diagnosis: '',
  advice: '',
  followUp: '',
  medicines: [emptyMedicine()],
});

export const Prescriptions: React.FC = () => {
  const [searchParams] = useSearchParams();
  const prescriptions = useDoctorStore((s) => s.prescriptions);
  const patients = useDoctorStore((s) => s.patients);
  const appointments = useDoctorStore((s) => s.appointments);
  const profile = useDoctorStore((s) => s.profile);
  const savePrescription = useDoctorStore((s) => s.savePrescription);
  const completePrescription = useDoctorStore((s) => s.completePrescription);
  const deletePrescription = useDoctorStore((s) => s.deletePrescription);
  const push = useToastStore((s) => s.push);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PrescriptionStatus>('ALL');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<RxForm>(makeForm());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [savingStatus, setSavingStatus] = useState<PrescriptionStatus | null>(null);

  useEffect(() => {
    const appointmentId = searchParams.get('appointment');
    const patientId = searchParams.get('patient') || '';
    if (!appointmentId && !patientId) return;
    const appt = appointments.find((a) => a.id === appointmentId);
    setEditingId(null);
    setForm({
      ...makeForm(appt?.patientId || patientId),
      consultationRef: appt?.reference || '',
    });
    setErrors({});
    setFormOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return prescriptions
      .filter((p) => (statusFilter === 'ALL' ? true : p.status === statusFilter))
      .filter(
        (p) =>
          !query ||
          p.patientName.toLowerCase().includes(query) ||
          p.patientReference.toLowerCase().includes(query) ||
          p.reference.toLowerCase().includes(query) ||
          p.diagnosis.toLowerCase().includes(query)
      )
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [prescriptions, statusFilter, search]);

  const preview = prescriptions.find((p) => p.id === previewId) || null;

  const drafts = prescriptions.filter((p) => p.status === 'DRAFT').length;
  const completed = prescriptions.filter((p) => p.status === 'COMPLETED').length;

  const openNew = () => {
    setEditingId(null);
    setForm(makeForm());
    setErrors({});
    setFormOpen(true);
  };

  const openEdit = (rx: Prescription) => {
    setEditingId(rx.id);
    setForm({
      patientId: rx.patientId,
      consultationRef: rx.consultationRef || '',
      date: rx.date,
      diagnosis: rx.diagnosis,
      advice: rx.advice,
      followUp: rx.followUp,
      medicines: rx.medicines.map((m) => ({ ...m })),
    });
    setErrors({});
    setFormOpen(true);
  };

  const setField = (key: keyof Omit<RxForm, 'medicines'>, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const setMedicine = (id: string, key: keyof MedicineDraft, value: string) => {
    setForm((prev) => ({
      ...prev,
      medicines: prev.medicines.map((m) => (m.id === id ? { ...m, [key]: value } : m)),
    }));
    setErrors((prev) => ({ ...prev, medicines: '' }));
  };

  const addRow = () => setForm((prev) => ({ ...prev, medicines: [...prev.medicines, emptyMedicine()] }));

  const removeRow = (id: string) =>
    setForm((prev) => ({
      ...prev,
      medicines: prev.medicines.length === 1 ? prev.medicines : prev.medicines.filter((m) => m.id !== id),
    }));

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    if (!form.patientId) next.patientId = 'Select a patient.';
    if (!form.diagnosis.trim()) next.diagnosis = 'Add a working diagnosis.';
    if (!form.date) next.date = 'Choose a prescription date.';
    const validMeds = form.medicines.filter((m) => m.name.trim() && m.dosage.trim());
    if (validMeds.length === 0) next.medicines = 'Add at least one medicine with a name and dosage.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const buildPrescription = (status: PrescriptionStatus): Prescription | null => {
    const patient = patients.find((p) => p.id === form.patientId);
    if (!patient) return null;
    const existing = editingId ? prescriptions.find((p) => p.id === editingId) : null;
    const medicines: MedicineRow[] = form.medicines
      .filter((m) => m.name.trim() && m.dosage.trim())
      .map((m) => ({
        id: m.id,
        name: m.name.trim(),
        dosage: m.dosage.trim(),
        frequency: m.frequency.trim(),
        duration: m.duration.trim(),
        instructions: m.instructions.trim(),
      }));
    return {
      id: existing?.id || `rx_${Date.now().toString(36)}`,
      reference: existing?.reference || `NV-RX-${Math.floor(52000 + Math.random() * 9000)}`,
      patientId: patient.id,
      patientName: patient.fullName,
      patientReference: patient.reference,
      consultationRef: form.consultationRef.trim() || undefined,
      date: form.date,
      diagnosis: form.diagnosis.trim(),
      medicines,
      advice: form.advice.trim(),
      followUp: form.followUp.trim(),
      status,
      notes: existing?.notes,
    };
  };

  const handleSave = async (status: PrescriptionStatus) => {
    if (!validate()) return;
    const rx = buildPrescription(status);
    if (!rx) return;
    setSavingStatus(status);
    await new Promise((resolve) => setTimeout(resolve, 600));
    savePrescription(rx);
    setSavingStatus(null);
    setFormOpen(false);
    push({
      variant: 'success',
      title: status === 'DRAFT' ? 'Draft saved' : 'Prescription completed',
      message: `${rx.reference} was ${status === 'DRAFT' ? 'saved as a draft' : 'marked completed'} in the mock record.`,
    });
  };

  const handleComplete = (rx: Prescription) => {
    completePrescription(rx.id);
    push({ variant: 'success', title: 'Prescription completed', message: `${rx.reference} is now marked completed.` });
  };

  const handleDelete = () => {
    if (!deleteId) return;
    const rx = prescriptions.find((p) => p.id === deleteId);
    deletePrescription(deleteId);
    setDeleteId(null);
    push({ variant: 'info', title: 'Prescription removed', message: rx ? `${rx.reference} was deleted from the mock record.` : 'Prescription deleted.' });
  };

  const handlePrint = (rx: Prescription) => {
    printPrescription(rx, profile);
    push({ variant: 'info', title: 'Print view opened', message: 'Use the browser print dialog to save or print the demo prescription.' });
  };

  const patientOptions = [
    { value: '', label: 'Select a patient' },
    ...patients.map((p) => ({ value: p.id, label: `${p.fullName} (${p.reference})` })),
  ];

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Medical records"
        title="Prescriptions"
        subtitle="Create, review and print prescription records. Medicines are always entered manually by the doctor."
        actions={
          <Button size="sm" leftIcon={<FilePlus2 className="w-3.5 h-3.5" />} onClick={openNew}>
            New prescription
          </Button>
        }
      />

      <div className="mb-4">
        <DemoNotice>
          Prescriptions are demonstration records only. They are not transmitted to a pharmacy and are not valid medical documents.
        </DemoNotice>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <DoctorStatCard label="Total prescriptions" value={prescriptions.length} icon={ClipboardList} tone="forest" />
        <DoctorStatCard label="Drafts" value={drafts} icon={Pencil} tone="amber" />
        <DoctorStatCard label="Completed" value={completed} icon={ClipboardList} tone="mint" />
        <DoctorStatCard label="Patients covered" value={new Set(prescriptions.map((p) => p.patientId)).size} icon={ClipboardList} tone="teal" />
      </div>

      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center rounded-sm border border-surface-border bg-white p-0.5 w-fit">
            {([
              { key: 'ALL', label: `All (${prescriptions.length})` },
              { key: 'DRAFT', label: `Drafts (${drafts})` },
              { key: 'COMPLETED', label: `Completed (${completed})` },
            ] as { key: 'ALL' | PrescriptionStatus; label: string }[]).map((item) => (
              <button
                key={item.key}
                onClick={() => setStatusFilter(item.key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                  statusFilter === item.key ? 'bg-forest text-white' : 'text-ink-muted hover:text-forest'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="w-full sm:max-w-xs">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search patient, reference or diagnosis"
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Search prescriptions"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<ClipboardList className="w-8 h-8" />}
            title="No prescriptions found"
            description="Create a prescription after a consultation, or adjust the filters."
            actionLabel="New prescription"
            onAction={openNew}
          />
        ) : (
          <div className="space-y-2">
            {filtered.map((rx) => (
              <div key={rx.id} className="flex flex-col lg:flex-row lg:items-center gap-3 rounded-sm border border-surface-border bg-white p-3 hover:border-teal/40 transition-colors">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold text-ink">{rx.patientName}</p>
                    <span className="text-[10px] text-ink-muted">{rx.patientReference}</span>
                    <PrescriptionStatusBadge status={rx.status} />
                  </div>
                  <p className="text-[11px] text-ink-muted mt-0.5 line-clamp-1">{rx.diagnosis}</p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 text-[10px] text-ink-muted">
                    <span>{rx.reference}</span>
                    <span>{formatDate(rx.date)}</span>
                    <span>{rx.medicines.length} medicine(s)</span>
                    {rx.consultationRef && <span>Consultation {rx.consultationRef}</span>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <Button size="sm" variant="outline" onClick={() => setPreviewId(rx.id)} leftIcon={<Eye className="w-3.5 h-3.5" />}>Preview</Button>
                  <Button size="sm" variant="ghost" onClick={() => handlePrint(rx)} leftIcon={<Printer className="w-3.5 h-3.5" />}>Print</Button>
                  <Button size="sm" variant="ghost" onClick={() => openEdit(rx)} leftIcon={<Pencil className="w-3.5 h-3.5" />}>Edit</Button>
                  {rx.status === 'DRAFT' && (
                    <Button size="sm" variant="secondary" onClick={() => handleComplete(rx)}>Complete</Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setDeleteId(rx.id)} leftIcon={<Trash2 className="w-3.5 h-3.5" />} aria-label={`Delete ${rx.reference}`} />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Edit prescription' : 'New prescription'}
        description="Enter medicines manually. This form does not generate or recommend medicines."
        maxWidth="2xl"
      >
        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Patient"
              value={form.patientId}
              onChange={(e) => setField('patientId', e.target.value)}
              options={patientOptions}
              error={errors.patientId}
            />
            <Input
              label="Consultation reference"
              value={form.consultationRef}
              onChange={(e) => setField('consultationRef', e.target.value)}
              placeholder="e.g. NV-APT-94028"
            />
            <Input
              label="Prescription date"
              type="date"
              value={form.date}
              onChange={(e) => setField('date', e.target.value)}
              error={errors.date}
            />
            <Input
              label="Working diagnosis"
              value={form.diagnosis}
              onChange={(e) => setField('diagnosis', e.target.value)}
              error={errors.diagnosis}
              placeholder="e.g. Hyperacidity with Pitta-Vata imbalance"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <SectionHeading title="Medicines" subtitle="Add each medicine with dosage and instructions" />
              <Button type="button" size="sm" variant="outline" onClick={addRow} leftIcon={<Plus className="w-3.5 h-3.5" />}>Add medicine</Button>
            </div>
            {errors.medicines && <p className="text-xs text-state-error font-medium mb-2">{errors.medicines}</p>}
            <div className="space-y-3">
              {form.medicines.map((med, index) => (
                <div key={med.id} className="rounded-sm border border-surface-border p-3">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Medicine {index + 1}</p>
                    <button
                      type="button"
                      onClick={() => removeRow(med.id)}
                      className="p-1 rounded-sm text-ink-muted hover:bg-red-50 hover:text-state-error cursor-pointer disabled:opacity-40"
                      disabled={form.medicines.length === 1}
                      aria-label="Remove medicine"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input value={med.name} onChange={(e) => setMedicine(med.id, 'name', e.target.value)} placeholder="Medicine name" aria-label="Medicine name" />
                    <Input value={med.dosage} onChange={(e) => setMedicine(med.id, 'dosage', e.target.value)} placeholder="Dosage (e.g. 3 g)" aria-label="Dosage" />
                    <Input value={med.frequency} onChange={(e) => setMedicine(med.id, 'frequency', e.target.value)} placeholder="Frequency (e.g. twice daily)" aria-label="Frequency" />
                    <Input value={med.duration} onChange={(e) => setMedicine(med.id, 'duration', e.target.value)} placeholder="Duration (e.g. 14 days)" aria-label="Duration" />
                    <div className="sm:col-span-2">
                      <Input value={med.instructions} onChange={(e) => setMedicine(med.id, 'instructions', e.target.value)} placeholder="Instructions (e.g. after meals with warm water)" aria-label="Instructions" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Additional medical advice</label>
            <textarea
              value={form.advice}
              onChange={(e) => setField('advice', e.target.value)}
              rows={3}
              className="w-full rounded-sm border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
              placeholder="Diet, lifestyle and safety advice."
            />
          </div>
          <Input
            label="Follow-up recommendation"
            value={form.followUp}
            onChange={(e) => setField('followUp', e.target.value)}
            placeholder="e.g. Review in 2 weeks with symptom log"
          />

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-surface-border">
            <Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button
              variant="secondary"
              isLoading={savingStatus === 'DRAFT'}
              disabled={savingStatus !== null}
              onClick={() => handleSave('DRAFT')}
            >
              Save as draft
            </Button>
            <Button
              isLoading={savingStatus === 'COMPLETED'}
              disabled={savingStatus !== null}
              onClick={() => handleSave('COMPLETED')}
            >
              Mark completed
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={!!preview}
        onClose={() => setPreviewId(null)}
        title={preview ? `Prescription ${preview.reference}` : 'Prescription'}
        description={preview ? `${preview.patientName} · ${preview.patientReference}` : undefined}
        maxWidth="2xl"
      >
        {preview && (
          <div className="space-y-4">
            <div className="rounded-sm border border-surface-border bg-white p-5">
              <div className="flex items-start justify-between gap-3 border-b-2 border-forest pb-3">
                <div>
                  <p className="text-lg font-display font-semibold text-forest">NutriVedha</p>
                  <p className="text-[10px] text-ink-muted">Ayurvedic clinical care · Doctor Portal</p>
                  <p className="text-[11px] text-ink-muted mt-2">{profile.fullName}<br />{profile.qualifications}<br />{profile.specialization}<br />Reg. {profile.registrationNumber}</p>
                </div>
                <div className="text-right text-[11px] text-ink-muted">
                  <p className="font-semibold text-forest">{preview.reference}</p>
                  <p>Date: {formatDate(preview.date)}</p>
                  <p>{profile.hospital}</p>
                  <p>{profile.clinicAddress}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs my-3">
                <div><span className="text-ink-muted">Patient</span><p className="font-semibold text-ink">{preview.patientName}</p></div>
                <div><span className="text-ink-muted">Patient reference</span><p className="font-semibold text-ink">{preview.patientReference}</p></div>
                <div><span className="text-ink-muted">Consultation</span><p className="font-medium text-ink">{preview.consultationRef || '—'}</p></div>
                <div><span className="text-ink-muted">Diagnosis</span><p className="font-medium text-ink">{preview.diagnosis}</p></div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-surface-highlight">
                      <th className="text-left p-2 border border-surface-border">#</th>
                      <th className="text-left p-2 border border-surface-border">Medicine</th>
                      <th className="text-left p-2 border border-surface-border">Dosage</th>
                      <th className="text-left p-2 border border-surface-border">Frequency</th>
                      <th className="text-left p-2 border border-surface-border">Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.medicines.map((med, index) => (
                      <tr key={med.id}>
                        <td className="p-2 border border-surface-border align-top">{index + 1}</td>
                        <td className="p-2 border border-surface-border align-top">
                          <strong className="text-ink">{med.name}</strong>
                          {med.instructions && <p className="text-[10px] text-ink-muted mt-0.5">{med.instructions}</p>}
                        </td>
                        <td className="p-2 border border-surface-border align-top">{med.dosage}</td>
                        <td className="p-2 border border-surface-border align-top">{med.frequency}</td>
                        <td className="p-2 border border-surface-border align-top">{med.duration}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 text-xs space-y-1.5">
                <p><span className="font-semibold text-forest">Advice:</span> {preview.advice || '—'}</p>
                <p><span className="font-semibold text-forest">Follow-up:</span> {preview.followUp || '—'}</p>
              </div>

              <div className="mt-4 rounded-sm border border-amber-200 bg-amber-50/70 px-3 py-2 text-[10px] text-amber-800">
                Demonstration document generated by the NutriVedha frontend prototype. Not a valid clinical prescription.
              </div>
            </div>

            <div className="rounded-sm border border-surface-border p-3">
              <DetailRow label="Status" value={<PrescriptionStatusBadge status={preview.status} />} />
              <DetailRow label="Medicines" value={preview.medicines.length} />
              <DetailRow label="Consultation reference" value={preview.consultationRef || '—'} />
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => setPreviewId(null)}>Close</Button>
              <Button variant="outline" onClick={() => handlePrint(preview)} leftIcon={<Printer className="w-4 h-4" />}>Print</Button>
              {preview.status === 'DRAFT' && (
                <Button onClick={() => { handleComplete(preview); setPreviewId(null); }}>Mark completed</Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={!!deleteId}
        title="Delete prescription"
        description="This removes the prescription from the local demonstration record. This action cannot be undone."
        confirmLabel="Delete"
        variant="danger"
        onCancel={() => setDeleteId(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
};
