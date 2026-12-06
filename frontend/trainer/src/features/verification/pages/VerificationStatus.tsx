import React, { useState } from 'react';
import { Check, FileCheck2, FileText, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import { Button, Input, Modal, Select, useToastStore } from '@shared';
import { getCurrentPartner, useFitnessStore } from '../../../store/useFitnessStore';
import { formatDate } from '../../../services/fitnessMockData';
import { DemoNotice, Field, PageHeader, SectionHeading, VerificationBadge } from '../../../components/FitnessUI';

const docTypeOptions = [
  { value: 'Certification', label: 'Certification' },
  { value: 'Registration', label: 'Business registration' },
  { value: 'Identity', label: 'Identity proof' },
  { value: 'Insurance', label: 'Insurance' },
  { value: 'Other', label: 'Other' },
];

const statusTone: Record<string, string> = {
  Submitted: 'text-teal',
  Requested: 'text-amber-700',
  Approved: 'text-emerald-700',
  Rejected: 'text-state-error',
};

export const VerificationStatusPage: React.FC = () => {
  const pushToast = useToastStore((state) => state.push);
  const state = useFitnessStore();
  const profile = getCurrentPartner(state);
  const addVerificationDocument = state.addVerificationDocument;
  const setVerificationStatus = state.setVerificationStatus;

  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState('Certification');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError('Document name is required.');
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      addVerificationDocument(profile.role, { name: name.trim(), type, status: 'Submitted' });
      setVerificationStatus(
        profile.role,
        'PENDING',
        'A new document was submitted in this demonstration. Awaiting mock administrator review.'
      );
      setSaving(false);
      setOpen(false);
      setName('');
      setError('');
      pushToast({
        variant: 'success',
        title: 'Document submitted',
        message: 'Your verification status is now pending mock review.',
      });
    }, 500);
  };

  const requestReview = () => {
    setVerificationStatus(
      profile.role,
      'UNDER_REVIEW',
      'Re-submitted for mock review. This demonstration never performs genuine approval.'
    );
    pushToast({
      variant: 'info',
      title: 'Sent for review',
      message: 'The demonstration status is now "Under Review".',
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account"
        title="Verification status"
        description="Track the mock verification of your partner credentials and supporting documents."
        icon={<ShieldCheck className="w-5 h-5" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" leftIcon={<RefreshCw className="w-4 h-4" />} onClick={requestReview}>
              Send for review
            </Button>
            <Button size="sm" leftIcon={<Upload className="w-4 h-4" />} onClick={() => setOpen(true)}>
              Add document
            </Button>
          </div>
        }
      />

      <DemoNotice>
        Verification is simulated. Documents are stored in browser memory and no real approval workflow is connected.
      </DemoNotice>

      <section className="earth-card p-5">
        <SectionHeading title="Verification progress" subtitle="Track where this partner account sits in the mock review flow." />
        <ol className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
          {(() => {
            const stageIndex: Record<string, number> = {
              NOT_SUBMITTED: 0,
              PENDING: 1,
              UNDER_REVIEW: 2,
              ADDITIONAL_DOCUMENTS: 2,
              APPROVED: 3,
              REJECTED: 3,
              SUSPENDED: 3,
            };
            const current = stageIndex[profile.verificationStatus] ?? 0;
            const rejected = profile.verificationStatus === 'REJECTED';
            const steps = ['Details submitted', 'Documents received', 'Under review', 'Decision'];
            return steps.map((label, index) => {
              const complete = index < current || (index === 3 && profile.verificationStatus === 'APPROVED');
              const active = index === current && !complete;
              const isRejected = rejected && index === 3;
              return (
                <li key={label} className="relative">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0 ${
                        isRejected
                          ? 'bg-state-error text-white'
                          : complete
                            ? 'bg-forest text-white'
                            : active
                              ? 'bg-mint-soft text-forest ring-2 ring-teal'
                              : 'bg-surface-base text-ink-muted'
                      }`}
                    >
                      {complete ? <Check className="w-3.5 h-3.5" /> : index + 1}
                    </span>
                    <span className={`text-[11px] font-medium ${complete || active ? 'text-ink' : 'text-ink-muted'}`}>{label}</span>
                  </div>
                  <div className={`mt-2 h-1 rounded-full ${complete ? 'bg-forest' : active ? 'bg-teal/40' : 'bg-surface-border'}`} />
                </li>
              );
            });
          })()}
        </ol>
        <p className="text-[10px] text-ink-muted mt-3">
          Demonstrations never perform genuine approval. A production administrator would make the final decision.
        </p>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="earth-card p-5 xl:col-span-2">
          <SectionHeading title="Current status" subtitle="Latest mock verification decision for this partner account." />
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 mt-4">
            <VerificationBadge status={profile.verificationStatus} />
            <p className="text-xs text-ink-muted flex-1">{profile.verificationRemarks || 'No verification remarks recorded.'}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4 pt-4 border-t border-surface-border">
            <Field label="Partner" value={profile.fullName} />
            <Field label="Role" value={profile.role === 'GYM_OWNER' ? 'Gym Owner' : 'Fitness Trainer'} />
            <Field label="Email" value={profile.email} />
            <Field label="Mobile" value={profile.mobile} />
          </div>
        </section>

        <section className="earth-card p-5">
          <SectionHeading title="How it works" subtitle="Demonstration workflow" />
          <ol className="mt-3 space-y-2.5 text-[11px] text-ink-muted">
            <li className="flex gap-2"><span className="font-semibold text-forest">1.</span> Submit partner details and supporting documents.</li>
            <li className="flex gap-2"><span className="font-semibold text-forest">2.</span> Status moves to Pending Verification.</li>
            <li className="flex gap-2"><span className="font-semibold text-forest">3.</span> A platform administrator would review the credentials.</li>
            <li className="flex gap-2"><span className="font-semibold text-forest">4.</span> Approval, rejection or additional documents would be recorded.</li>
          </ol>
          <p className="text-[10px] text-ink-muted mt-3">No genuine administrator review occurs in this frontend demo.</p>
        </section>
      </div>

      <section className="earth-card p-5">
        <SectionHeading title="Documents" subtitle="Mock files attached to this partner account." />
        {profile.documents.length === 0 ? (
          <p className="text-xs text-ink-muted mt-3">No documents have been added yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-surface-border">
            {profile.documents.map((document) => (
              <li key={document.id} className="flex items-center gap-3 py-3">
                <div className="w-9 h-9 rounded-lg bg-surface-highlight text-forest flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-ink truncate">{document.name}</p>
                  <p className="text-[11px] text-ink-muted">{document.type} - uploaded {formatDate(document.uploadedAt)}</p>
                </div>
                <span className={`text-[11px] font-semibold ${statusTone[document.status] ?? 'text-ink-muted'}`}>
                  {document.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex items-center gap-2 text-[11px] text-ink-muted">
        <FileCheck2 className="w-3.5 h-3.5 text-teal" />
        Credential verification is handled by the platform governance team in production.
      </div>

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Add verification document"
        description="Mock upload only. No file is transmitted in this demonstration."
        maxWidth="md"
      >
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Input
            label="Document name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError('');
            }}
            error={error}
            placeholder="e.g. CPR & First Aid Certificate"
          />
          <Select label="Document type" value={type} onChange={(event) => setType(event.target.value)} options={docTypeOptions} />
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={saving}>Submit document</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
