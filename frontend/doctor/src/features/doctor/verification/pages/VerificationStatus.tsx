import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BadgeCheck,
  CheckCircle2,
  Clock3,
  FileWarning,
  ShieldAlert,
  ShieldCheck,
  UploadCloud,
  UserRound,
  XCircle,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Select } from '@shared';
import { Modal } from '@shared';
import { Badge } from '@shared';
import {
  DemoNotice,
  DetailRow,
  DoctorPageHeader,
  SectionHeading,
  VerificationStatusBadge,
} from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import { useToastStore } from '@shared';
import { DoctorVerificationStatus } from '../../types';
import { formatDate, formatDateTime } from '../../services/doctorMockData';

const STATUS_OPTIONS: { value: DoctorVerificationStatus; label: string }[] = [
  { value: 'NOT_SUBMITTED', label: 'Not submitted' },
  { value: 'PENDING', label: 'Pending review' },
  { value: 'UNDER_REVIEW', label: 'Under review' },
  { value: 'APPROVED', label: 'Approved / Verified' },
  { value: 'ADDITIONAL_DOCUMENTS_REQUIRED', label: 'Additional documents required' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'SUSPENDED', label: 'Suspended' },
];

const stepIndex = (status: DoctorVerificationStatus): number => {
  if (status === 'NOT_SUBMITTED') return 0;
  if (status === 'PENDING') return 1;
  if (status === 'UNDER_REVIEW') return 2;
  return 3;
};

export const VerificationStatus: React.FC = () => {
  const verification = useDoctorStore((s) => s.verification);
  const profile = useDoctorStore((s) => s.profile);
  const setVerificationStatus = useDoctorStore((s) => s.setVerificationStatus);
  const resubmitVerification = useDoctorStore((s) => s.resubmitVerification);
  const push = useToastStore((s) => s.push);

  const [resubmitOpen, setResubmitOpen] = useState(false);
  const [resubmitNote, setResubmitNote] = useState('');
  const [resubmitFiles, setResubmitFiles] = useState<string[]>([]);
  const [demoStatus, setDemoStatus] = useState<DoctorVerificationStatus>(verification.status);
  const [demoRemarks, setDemoRemarks] = useState('');
  const [demoOpen, setDemoOpen] = useState(false);

  const currentStep = stepIndex(verification.status);
  const needsAction =
    verification.status === 'NOT_SUBMITTED' ||
    verification.status === 'ADDITIONAL_DOCUMENTS_REQUIRED' ||
    verification.status === 'REJECTED';

  const steps = [
    { label: 'Application submitted', description: 'Professional details and documents received', icon: UploadCloud },
    { label: 'Under review', description: 'Clinical governance reviewing credentials', icon: Clock3 },
    {
      label: verification.status === 'APPROVED' ? 'Verified' : 'Decision',
      description:
        verification.status === 'APPROVED'
          ? 'Doctor profile approved for the demonstration portal'
          : 'Verification decision and remarks',
      icon: ShieldCheck,
    },
  ];

  const handleResubmit = () => {
    if (!resubmitNote.trim()) {
      push({ variant: 'warning', title: 'Add a note', message: 'Describe what additional information you have provided.' });
      return;
    }
    resubmitVerification(resubmitNote.trim());
    setResubmitOpen(false);
    setResubmitNote('');
    setResubmitFiles([]);
    push({
      variant: 'success',
      title: 'Documents resubmitted',
      message:
        resubmitFiles.length > 0
          ? `${resubmitFiles.length} file${resubmitFiles.length === 1 ? '' : 's'} noted. Your application is back under review.`
          : 'Your application is back under review.',
    });
  };

  const applyDemoStatus = () => {
    setVerificationStatus(demoStatus, demoRemarks.trim() || undefined);
    setDemoOpen(false);
    push({
      variant: 'info',
      title: 'Demo status updated',
      message: `Verification preview set to “${STATUS_OPTIONS.find((s) => s.value === demoStatus)?.label}”.`,
    });
  };

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Credentialing"
        title="Verification status"
        subtitle="Track the demonstration review of your professional registration and supporting documents."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => setDemoOpen(true)}>
              Preview states
            </Button>
            <Link to="/doctor/profile">
              <Button size="sm" variant="secondary" leftIcon={<UserRound className="w-3.5 h-3.5" />}>
                Public profile
              </Button>
            </Link>
          </>
        }
      />

      <div className="mb-4">
        <DemoNotice>
          Verification is simulated. This portal is not connected to a medical council or credentialing service, and no claim of
          real-world verification is made.
        </DemoNotice>
      </div>

      <Card className="mb-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-display font-semibold text-ink">Credential verification</h2>
              <VerificationStatusBadge status={verification.status} />
            </div>
            <p className="text-xs text-ink-muted mt-1">{profile.registrationNumber} · {profile.council}</p>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-ink-muted">Progress</p>
            <p className="text-sm font-semibold text-forest">{verification.progress}% complete</p>
          </div>
        </div>

        <div className="mt-3 h-2 rounded-full bg-surface-base overflow-hidden">
          <div
            className="h-full rounded-full bg-forest transition-all duration-500"
            style={{ width: `${verification.progress}%` }}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-5">
          {steps.map((step, index) => {
            const Icon = step.icon;
            const done = currentStep > index + 0;
            const active = currentStep === index;
            const failed = verification.status === 'REJECTED' && index === 2;
            return (
              <div
                key={step.label}
                className={`rounded-sm border p-3 ${
                  failed ? 'border-red-200 bg-red-50/40' : done ? 'border-mint/60 bg-surface-highlight/50' : active ? 'border-teal/40 bg-white' : 'border-surface-border bg-white'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`p-1.5 rounded-sm ${
                      failed ? 'bg-red-100 text-state-error' : done || active ? 'bg-forest text-white' : 'bg-surface-base text-ink-muted'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <p className="text-xs font-semibold text-ink">{step.label}</p>
                  {done && !failed && <CheckCircle2 className="w-3.5 h-3.5 text-state-success ml-auto" />}
                  {failed && <XCircle className="w-3.5 h-3.5 text-state-error ml-auto" />}
                </div>
                <p className="text-[11px] text-ink-muted mt-1.5">{step.description}</p>
                {index === 0 && verification.submittedAt && (
                  <p className="text-[10px] text-ink-muted mt-1">Submitted {formatDate(verification.submittedAt)}</p>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {verification.status === 'SUSPENDED' && (
        <div className="mb-4 flex items-start gap-2 rounded-sm border border-red-200 bg-red-50/60 px-3 py-2.5 text-xs text-red-800">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            This profile is <strong>suspended</strong> in the demonstration environment. Patients will not see the public profile.
            Contact platform support for a governance review.
          </span>
        </div>
      )}

      {verification.status === 'REJECTED' && (
        <div className="mb-4 flex items-start gap-2 rounded-sm border border-red-200 bg-red-50/60 px-3 py-2.5 text-xs text-red-800">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            The application was <strong>rejected</strong>. Review the admin remarks below and resubmit with corrected documents.
          </span>
        </div>
      )}

      {verification.status === 'ADDITIONAL_DOCUMENTS_REQUIRED' && (
        <div className="mb-4 flex items-start gap-2 rounded-sm border border-amber-200 bg-amber-50/60 px-3 py-2.5 text-xs text-amber-900">
          <FileWarning className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Additional documents required</p>
            <ul className="list-disc ml-4 mt-1 space-y-0.5">
              {verification.missingDocuments?.map((doc) => <li key={doc}>{doc}</li>)}
            </ul>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Card className="xl:col-span-2">
          <SectionHeading title="Application summary" subtitle="Submitted professional details" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
            <div>
              <DetailRow label="Doctor" value={profile.fullName} />
              <DetailRow label="Specialization" value={profile.specialization} />
              <DetailRow label="Qualifications" value={profile.qualifications} />
              <DetailRow label="Council" value={profile.council} />
            </div>
            <div>
              <DetailRow label="Registration no." value={profile.registrationNumber} />
              <DetailRow label="Registered year" value={profile.yearOfRegistration} />
              <DetailRow label="Submitted" value={verification.submittedAt ? formatDateTime(verification.submittedAt) : 'Not submitted'} />
              <DetailRow label="Reviewed" value={verification.reviewedAt ? formatDateTime(verification.reviewedAt) : 'Pending'} />
            </div>
          </div>

          <div className="mt-4">
            <SectionHeading title="Administrator remarks" />
            <div className="rounded-sm border border-surface-border bg-surface-base/60 p-3 text-xs text-ink-muted leading-relaxed">
              {verification.adminRemarks || 'No remarks have been added yet.'}
            </div>
          </div>

          {needsAction && (
            <div className="flex flex-wrap gap-2 mt-4 pt-3 border-t border-surface-border">
              <Link to="/doctor/registration">
                <Button size="sm" leftIcon={<UploadCloud className="w-3.5 h-3.5" />}>
                  {verification.status === 'NOT_SUBMITTED' ? 'Start registration' : 'Update registration'}
                </Button>
              </Link>
              {verification.status !== 'NOT_SUBMITTED' && (
                <Button size="sm" variant="outline" onClick={() => setResubmitOpen(true)}>
                  Resubmit documents
                </Button>
              )}
            </div>
          )}
        </Card>

        <Card>
          <SectionHeading title="Document checklist" subtitle="Required for clinical governance review" />
          <div className="space-y-2">
            {verification.requiredDocuments.map((doc) => {
              const missing = verification.missingDocuments?.includes(doc);
              const verified = verification.status === 'APPROVED';
              return (
                <div key={doc} className="flex items-start gap-2 text-xs">
                  {missing ? (
                    <FileWarning className="w-4 h-4 text-state-warning shrink-0 mt-0.5" />
                  ) : verified ? (
                    <CheckCircle2 className="w-4 h-4 text-state-success shrink-0 mt-0.5" />
                  ) : (
                    <Clock3 className="w-4 h-4 text-teal shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="text-ink">{doc}</p>
                    <p className="text-[10px] text-ink-muted">
                      {missing ? 'Replacement requested' : verified ? 'Reviewed in demo' : 'Attached · pending review'}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {verification.status === 'APPROVED' && (
            <div className="mt-4 rounded-sm border border-mint/50 bg-surface-highlight/60 p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-forest">
                <BadgeCheck className="w-4 h-4" />
                Demonstration verified
              </div>
              <p className="text-[11px] text-ink-muted mt-1">
                A verification badge is shown on the profile only while the mock status is approved.
              </p>
            </div>
          )}

          <div className="mt-4 pt-3 border-t border-surface-border">
            <p className="text-[11px] text-ink-muted">
              Need help? Contact <span className="text-teal font-medium">governance@nutrivedha.demo</span>
            </p>
            <Badge variant="neutral" size="sm" className="mt-2">Response within 2 business days (demo)</Badge>
          </div>
        </Card>
      </div>

      <Modal
        isOpen={resubmitOpen}
        onClose={() => setResubmitOpen(false)}
        title="Resubmit documents"
        description="Describe the additional information provided. Files stay in the browser for this demo."
        maxWidth="lg"
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Resubmission note</label>
            <textarea
              value={resubmitNote}
              onChange={(e) => setResubmitNote(e.target.value)}
              rows={4}
              className="w-full rounded-sm border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
              placeholder="E.g. Attached the renewed state council registration certificate."
            />
          </div>
          <label className="flex items-center gap-2 rounded-sm border border-dashed border-surface-border bg-surface-base/50 px-3 py-4 text-xs text-ink-muted cursor-pointer">
            <UploadCloud className="w-4 h-4 text-teal" />
            Attach additional documents (optional)
            <input
              type="file"
              multiple
              className="hidden"
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={(event) => {
                const names = Array.from(event.target.files ?? []).map((file) => file.name);
                setResubmitFiles(names);
              }}
            />
          </label>
          {resubmitFiles.length > 0 && (
            <ul className="space-y-1" aria-live="polite">
              {resubmitFiles.map((name) => (
                <li key={name} className="flex items-center gap-1.5 text-[11px] text-ink">
                  <CheckCircle2 className="w-3 h-3 text-state-success" /> {name}
                </li>
              ))}
            </ul>
          )}
          {resubmitFiles.length === 0 && (
            <p className="text-[10px] text-ink-muted">No files selected. File names are staged locally for this demo.</p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setResubmitOpen(false)}>Cancel</Button>
            <Button onClick={handleResubmit}>Resubmit for review</Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={demoOpen}
        onClose={() => setDemoOpen(false)}
        title="Preview verification states"
        description="Demonstration-only controls. This does not represent real credentialing."
        maxWidth="lg"
      >
        <div className="space-y-3">
          <Select
            label="Verification status"
            value={demoStatus}
            onChange={(e) => setDemoStatus(e.target.value as DoctorVerificationStatus)}
            options={STATUS_OPTIONS}
          />
          <div>
            <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Admin remarks (optional)</label>
            <textarea
              value={demoRemarks}
              onChange={(e) => setDemoRemarks(e.target.value)}
              rows={3}
              className="w-full rounded-sm border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
              placeholder="Reason or reviewer note to display on this page."
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDemoOpen(false)}>Cancel</Button>
            <Button onClick={applyDemoStatus}>Apply demo status</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
