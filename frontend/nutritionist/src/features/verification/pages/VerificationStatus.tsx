import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { Badge, Button, Modal, useToastStore } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import type { VerificationStatus as VerificationStatusType } from '../../../types';
import { formatDate } from '../../../services/nutritionistMockData';
import { DemoNotice, PageHeader, SectionHeading, VerificationBadge } from '../../../components/NutritionistUI';

const STATUS_LABELS: Record<VerificationStatusType, string> = {
  NOT_SUBMITTED: 'Not Submitted',
  PENDING: 'Pending Verification',
  UNDER_REVIEW: 'Under Review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  ADDITIONAL_DOCUMENTS: 'Additional Documents Required',
  SUSPENDED: 'Suspended',
};

const STATUS_REMARKS: Record<VerificationStatusType, string> = {
  NOT_SUBMITTED: 'No verification request has been submitted in this demonstration.',
  PENDING: 'Your registration is queued for mock administrator review.',
  UNDER_REVIEW: 'A mock reviewer is checking your credentials and supporting documents.',
  APPROVED: 'Credentials approved for the NutriVedha demonstration workspace.',
  REJECTED: 'The demonstration review was not approved. Update your details and resubmit.',
  ADDITIONAL_DOCUMENTS: 'The reviewer requested additional supporting documents.',
  SUSPENDED: 'The demonstration account is suspended pending administrative review.',
};

const documentBadge = (status: 'Submitted' | 'Requested' | 'Approved' | 'Rejected') => {
  if (status === 'Approved') return <Badge variant="success">Approved</Badge>;
  if (status === 'Rejected') return <Badge variant="danger">Rejected</Badge>;
  if (status === 'Requested') return <Badge variant="warning">Requested</Badge>;
  return <Badge variant="olive">Submitted</Badge>;
};

export const VerificationStatus: React.FC = () => {
  const navigate = useNavigate();
  const pushToast = useToastStore((state) => state.push);
  const nutritionist = useNutritionistStore((state) => state.nutritionist);
  const addVerificationDocument = useNutritionistStore((state) => state.addVerificationDocument);
  const setVerificationStatus = useNutritionistStore((state) => state.setVerificationStatus);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);

  const status = nutritionist.verificationStatus;
  const isApproved = status === 'APPROVED';
  const needsAction = ['NOT_SUBMITTED', 'REJECTED', 'ADDITIONAL_DOCUMENTS'].includes(status);

  const steps = [
    { label: 'Registration submitted', done: status !== 'NOT_SUBMITTED', icon: CheckCircle2 },
    {
      label: 'Under review',
      done: ['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'ADDITIONAL_DOCUMENTS', 'SUSPENDED'].includes(status),
      icon: Clock,
    },
    {
      label: isApproved ? 'Approved' : status === 'REJECTED' ? 'Rejected' : 'Decision',
      done: isApproved || status === 'REJECTED',
      icon: isApproved ? CheckCircle2 : status === 'REJECTED' ? XCircle : Clock,
    },
  ];

  const handleUpload = (event: React.FormEvent) => {
    event.preventDefault();
    if (files.length === 0) {
      pushToast({ variant: 'error', title: 'No documents selected', message: 'Choose at least one file to upload.' });
      return;
    }
    setUploading(true);
    window.setTimeout(() => {
      files.forEach((file) =>
        addVerificationDocument({
          name: file.name,
          type: file.name.toLowerCase().endsWith('.pdf') ? 'PDF document' : 'Supporting document',
          status: 'Submitted',
        })
      );
      if (status === 'ADDITIONAL_DOCUMENTS') {
        setVerificationStatus('UNDER_REVIEW', 'Requested documents uploaded in the demo. Review resumed.');
      }
      setUploading(false);
      setFiles([]);
      setUploadOpen(false);
      pushToast({ variant: 'success', title: 'Documents added', message: 'Mock documents were attached to your verification record.' });
    }, 600);
  };

  const resubmit = () => {
    setVerificationStatus('PENDING', 'Registration resubmitted in the demo. Awaiting mock administrator review.');
    pushToast({ variant: 'success', title: 'Resubmitted', message: 'Your verification request is pending mock review.' });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account"
        title="Verification status"
        description="Track professional credential review and respond to administrator requests."
        icon={<ShieldCheck className="w-5 h-5" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" leftIcon={<Pencil className="w-4 h-4" />} onClick={() => navigate('/registration')}>
              Update information
            </Button>
            <Button size="sm" leftIcon={<Upload className="w-4 h-4" />} onClick={() => setUploadOpen(true)}>
              Upload documents
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <section className="earth-card p-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Current status</p>
                <div className="mt-1.5">
                  <VerificationBadge status={status} />
                </div>
              </div>
              {isApproved && (
                <div className="inline-flex items-center gap-2 rounded-lg bg-mint-soft px-3 py-2 text-forest">
                  <ShieldCheck className="w-4 h-4" />
                  <span className="text-xs font-semibold">Verification badge visible</span>
                </div>
              )}
            </div>

            {!isApproved && (
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-800">
                A public verification badge is hidden until the mock account status is approved.
              </div>
            )}

            {status === 'REJECTED' && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-700">
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>The demo review was rejected. Update your information and resubmit for a new review.</span>
              </div>
            )}

            {status === 'ADDITIONAL_DOCUMENTS' && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-800">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Additional documents were requested. Upload them to resume the mock review.</span>
              </div>
            )}

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
              {steps.map((step) => {
                const Icon = step.icon;
                return (
                  <div
                    key={step.label}
                    className={`rounded-lg border px-3 py-3 ${
                      step.done ? 'border-mint/50 bg-mint-soft/40' : 'border-surface-border bg-surface-base/50'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${step.done ? 'text-forest' : 'text-ink-muted'}`} />
                    <p className={`text-xs font-medium mt-1.5 ${step.done ? 'text-ink' : 'text-ink-muted'}`}>
                      {step.label}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={needsAction ? 'primary' : 'outline'}
                leftIcon={<RefreshCw className="w-4 h-4" />}
                onClick={resubmit}
                disabled={status === 'UNDER_REVIEW'}
              >
                Resubmit for verification
              </Button>
              <Button size="sm" variant="ghost" onClick={() => navigate('/profile')}>View public profile</Button>
            </div>
          </section>

          <section className="earth-card p-5">
            <SectionHeading title="Submitted documents" subtitle="Mock credential documents attached to this account." />
            {nutritionist.documents.length === 0 ? (
              <p className="text-xs text-ink-muted mt-3">No documents have been submitted yet.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wider text-ink-muted border-b border-surface-border">
                      <th className="py-2 pr-3 font-semibold">Document</th>
                      <th className="py-2 pr-3 font-semibold">Type</th>
                      <th className="py-2 pr-3 font-semibold">Uploaded</th>
                      <th className="py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-border">
                    {nutritionist.documents.map((document) => (
                      <tr key={document.id}>
                        <td className="py-2.5 pr-3">
                          <span className="inline-flex items-center gap-1.5 text-ink font-medium">
                            <FileText className="w-3.5 h-3.5 text-teal" /> {document.name}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-ink-muted">{document.type}</td>
                        <td className="py-2.5 pr-3 text-ink-muted">{formatDate(document.uploadedAt)}</td>
                        <td className="py-2.5">{documentBadge(document.status)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <div className="space-y-6">
          <section className="earth-card p-5">
            <SectionHeading title="Administrator remarks" subtitle="Mock review notes." />
            <p className="text-xs text-ink-muted leading-relaxed mt-3">{nutritionist.verificationRemarks}</p>
          </section>

          <section className="earth-card p-5">
            <SectionHeading title="Demo status preview" subtitle="Switch mock states to review this interface." />
            <label htmlFor="demo-status" className="block text-[11px] font-semibold uppercase tracking-wider text-ink-muted mt-3">
              Verification status
            </label>
            <select
              id="demo-status"
              value={status}
              onChange={(event) => {
                const next = event.target.value as VerificationStatusType;
                setVerificationStatus(next, STATUS_REMARKS[next]);
                pushToast({ variant: 'info', title: 'Demo status changed', message: STATUS_LABELS[next] });
              }}
              className="mt-1.5 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
            >
              {(Object.keys(STATUS_LABELS) as VerificationStatusType[]).map((key) => (
                <option key={key} value={key}>
                  {STATUS_LABELS[key]}
                </option>
              ))}
            </select>
            <p className="text-[10px] text-ink-muted mt-2">
              Only the approved state displays a verification badge across the portal.
            </p>
          </section>

          <section className="earth-card p-5">
            <SectionHeading title="Response options" subtitle="Available in the demonstration." />
            <ul className="mt-3 space-y-2 text-xs text-ink-muted">
              <li className="flex items-start gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-teal mt-0.5" /> View verification status and submitted documents.</li>
              <li className="flex items-start gap-2"><Pencil className="w-3.5 h-3.5 text-teal mt-0.5" /> Update registration information.</li>
              <li className="flex items-start gap-2"><Upload className="w-3.5 h-3.5 text-teal mt-0.5" /> Upload requested documents.</li>
              <li className="flex items-start gap-2"><ShieldCheck className="w-3.5 h-3.5 text-teal mt-0.5" /> Read administrator remarks.</li>
            </ul>
          </section>
        </div>
      </div>

      <DemoNotice>
        Verification is simulated. No identity checks, document storage or administrator actions occur in this
        frontend-only build.
      </DemoNotice>

      <Modal
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Upload supporting documents"
        description="Mock upload — files are added to local state only."
        maxWidth="md"
      >
        <form onSubmit={handleUpload} className="space-y-4">
          <label className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-surface-border bg-surface-base/60 px-4 py-6 cursor-pointer hover:border-mint">
            <Upload className="w-6 h-6 text-teal" />
            <span className="text-sm font-medium text-ink">Choose documents</span>
            <span className="text-[11px] text-ink-muted">PDF, JPG or PNG files</span>
            <input
              type="file"
              multiple
              className="sr-only"
              onChange={(event) => setFiles(Array.from(event.target.files ?? []))}
            />
          </label>
          {files.length > 0 && (
            <ul className="space-y-1.5">
              {files.map((file) => (
                <li key={file.name} className="flex items-center gap-2 text-xs text-ink">
                  <FileText className="w-3.5 h-3.5 text-teal" /> {file.name}
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setUploadOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={uploading}>Add documents</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
