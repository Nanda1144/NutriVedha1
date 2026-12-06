import React, { useState } from 'react';
import {
  Stethoscope,
  Calendar,
  Clock,
  User,
  FileText,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Video,
  FileCheck,
  ChevronRight,
  Filter,
  Plus,
  Send,
  Lock
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { useToastStore } from '@shared';

export const DoctorWorkspace: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'queue' | 'assessment' | 'prescriptions'>('queue');
  const [selectedPatient, setSelectedPatient] = useState<number>(1);
  const [prescriptionSent, setPrescriptionSent] = useState(false);
  const pushToast = useToastStore((s) => s.push);

  const patientQueue = [
    {
      id: 1,
      name: 'Pavan Verma',
      age: 32,
      gender: 'Male',
      prakriti: 'Pitta-Vata',
      vikriti: 'Acute Pitta Aggravation',
      time: '11:00 AM (In 15 mins)',
      status: 'Ready for Call',
      chiefComplaint: 'Post-prandial heartburn, sleep disruption at 02:00 AM, mild cutaneous erythema.',
      pulseRate: '78 bpm (Sarpa-Manduka Gati)',
      lastEncounter: '24 Oct 2026',
    },
    {
      id: 2,
      name: 'Meera Iyer',
      age: 46,
      gender: 'Female',
      prakriti: 'Vata-Kapha',
      vikriti: 'Vata Vyadhi (Joint Stiffness)',
      time: '11:45 AM',
      status: 'Scheduled',
      chiefComplaint: 'Early morning knee stiffness, dry scalp, sluggish Agni in evenings.',
      pulseRate: '72 bpm (Hamsa-Sarpa Gati)',
      lastEncounter: '10 Nov 2026',
    },
    {
      id: 3,
      name: 'Rajesh Nair',
      age: 28,
      gender: 'Male',
      prakriti: 'Kapha',
      vikriti: 'Kledaka Kapha Stagnation',
      time: '01:15 PM',
      status: 'Scheduled',
      chiefComplaint: 'Lethargy after heavy meals, sinus congestion, water retention.',
      pulseRate: '64 bpm (Manduka Gati)',
      lastEncounter: 'First Visit',
    },
  ];

  const currentPatient = patientQueue.find(p => p.id === selectedPatient) || patientQueue[0];

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Header Banner — Crisp Geometric Unslop Architecture */}
      <div className="bg-white rounded-sm p-6 border border-surface-border shadow-earth-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-sm bg-forest text-white flex items-center justify-center shadow-earth-sm">
            <Stethoscope className="w-5 h-5 text-mint-light" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-display font-semibold text-ink">Vaidya Clinical Desk</h1>
              <span className="px-2 py-0.5 rounded-sm bg-surface-highlight text-forest text-[11px] font-semibold border border-mint/40">
                Ayush Lic: AY-8492
              </span>
            </div>
            <p className="text-xs text-ink-muted mt-0.5">
              Dr. Ananya Sharma, BAMS, MD (Ayurveda) • Today's Clinic: 6 Scheduled Consultations
            </p>
          </div>
        </div>

        {/* Tab Controls — Flat Sharp Pointers */}
        <div className="flex items-center gap-1 p-1 bg-surface-base rounded-sm border border-surface-border">
          <button
            onClick={() => setActiveTab('queue')}
            className={`px-3 py-1.5 rounded-sm text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'queue' ? 'bg-white text-forest shadow-earth-sm font-semibold' : 'text-ink-muted hover:text-ink'
            }`}
          >
            Patient Queue (3)
          </button>
          <button
            onClick={() => setActiveTab('assessment')}
            className={`px-3 py-1.5 rounded-sm text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'assessment' ? 'bg-white text-forest shadow-earth-sm font-semibold' : 'text-ink-muted hover:text-ink'
            }`}
          >
            Vikriti Diagnostic
          </button>
          <button
            onClick={() => setActiveTab('prescriptions')}
            className={`px-3 py-1.5 rounded-sm text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'prescriptions' ? 'bg-white text-forest shadow-earth-sm font-semibold' : 'text-ink-muted hover:text-ink'
            }`}
          >
            Ayurvedic Rx Generator
          </button>
        </div>
      </div>

      {/* Main Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column: Patient List (4 Cols) */}
        <div className="lg:col-span-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Today's Appointment Queue</h2>
            <span className="text-[11px] text-teal font-medium">Nov 27, 2026</span>
          </div>

          <div className="space-y-2.5">
            {patientQueue.map((patient) => {
              const isSelected = patient.id === selectedPatient;
              return (
                <div
                  key={patient.id}
                  onClick={() => setSelectedPatient(patient.id)}
                  className={`p-4 rounded-sm border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-white border-forest shadow-earth-sm'
                      : 'bg-white border-surface-border hover:border-mint'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">{patient.name}</p>
                      <p className="text-[11px] text-ink-muted">{patient.age} yrs • {patient.gender} • {patient.prakriti}</p>
                    </div>
                    <span className="text-[11px] font-semibold text-teal bg-surface-highlight px-2 py-0.5 rounded-sm">
                      {patient.time}
                    </span>
                  </div>

                  <p className="text-xs text-ink-muted mt-2 line-clamp-2">
                    {patient.chiefComplaint}
                  </p>

                  <div className="mt-3 pt-2.5 border-t border-surface-border flex items-center justify-between text-[11px]">
                    <span className="text-amber-800 font-medium">{patient.vikriti}</span>
                    <span className="text-teal hover:underline flex items-center">
                      Examine <ChevronRight className="w-3 h-3 ml-0.5" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Column: Clinical Examination & Rx Console (8 Cols) */}
        <div className="lg:col-span-8 space-y-6">
          {/* Active Patient Dossier Card */}
          {activeTab !== 'prescriptions' && (
          <Card className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-3 border-b border-surface-border gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-display font-semibold text-ink">{currentPatient.name}</h3>
                  <Badge variant="pitta" size="sm">{currentPatient.prakriti}</Badge>
                </div>
                <p className="text-xs text-ink-muted mt-0.5">
                  Last visit: {currentPatient.lastEncounter} • Pulse: {currentPatient.pulseRate}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Video className="w-4 h-4" />}
                  onClick={() =>
                    pushToast({
                      variant: 'info',
                      title: 'Video room',
                      message: `Secure consultation room with ${currentPatient.name} is a demo placeholder.`,
                    })
                  }
                >
                  Start Video Call
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Lock className="w-3.5 h-3.5 text-teal" />}
                  onClick={() =>
                    pushToast({
                      variant: 'info',
                      title: 'Encrypted vault',
                      message: `${currentPatient.name}'s reports are AES-256 encrypted (demo).`,
                    })
                  }
                >
                  Vault Reports (AES-256)
                </Button>
              </div>
            </div>

            {/* Ashta Vidha Pariksha (8-Fold Ayurvedic Diagnostic Status) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-2.5 bg-surface-base rounded-sm border border-surface-border text-xs">
                <span className="text-[10px] text-ink-muted block uppercase">Nadi (Pulse)</span>
                <span className="font-semibold text-forest">Sarpa-Manduka</span>
                <span className="text-[10px] text-ink-muted block">Pitta-dominant</span>
              </div>
              <div className="p-2.5 bg-surface-base rounded-sm border border-surface-border text-xs">
                <span className="text-[10px] text-ink-muted block uppercase">Jihva (Tongue)</span>
                <span className="font-semibold text-amber-800">Sama (Coated)</span>
                <span className="text-[10px] text-ink-muted block">Mild Ama toxins</span>
              </div>
              <div className="p-2.5 bg-surface-base rounded-sm border border-surface-border text-xs">
                <span className="text-[10px] text-ink-muted block uppercase">Agni (Digestion)</span>
                <span className="font-semibold text-forest">Tikshnagni</span>
                <span className="text-[10px] text-ink-muted block">Sharp, hyper-acidic</span>
              </div>
              <div className="p-2.5 bg-surface-base rounded-sm border border-surface-border text-xs">
                <span className="text-[10px] text-ink-muted block uppercase">Nidra (Sleep)</span>
                <span className="font-semibold text-amber-800">Khandita</span>
                <span className="text-[10px] text-ink-muted block">Waking at 2 AM</span>
              </div>
            </div>

            {/* Clinical Observations */}
            <div className="p-3.5 rounded-sm bg-surface-base border border-surface-border space-y-2">
              <span className="text-xs font-semibold text-ink">Chief Clinical Manifestation</span>
              <p className="text-xs text-ink-muted leading-relaxed">
                Patient reports burning sensation in retrosternal area occurring 90 minutes post-prandially. Accompanying sleep disruption corresponds with circadian Pitta kala (10 PM - 2 AM). Tongue shows central yellowish coat indicating digestive Ama with aggravated Pachaka Pitta.
              </p>
            </div>
          </Card>
          )}

          {/* Classical Formulation & Prescription Generator */}
          {activeTab !== 'assessment' && (
          <Card className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-surface-border">
              <div>
                <h4 className="text-sm font-display font-semibold text-ink">Classical Formulation Rx (Chikitsa Sutra)</h4>
                <p className="text-xs text-ink-muted">Pitta-Shamana, Deepana-Pachana & Vrana Ropana regimen</p>
              </div>
              <span className="text-xs font-semibold text-teal flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-forest" /> Pharmacopeia Validated
              </span>
            </div>

            <div className="space-y-2.5">
              <div className="p-3 bg-white rounded-sm border border-surface-border flex items-start justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <p className="font-semibold text-ink">1. Avipattikar Churna (50g)</p>
                  <p className="text-ink-muted">Dosage: 3g with warm water twice daily before meals.</p>
                  <p className="text-[11px] text-forest font-medium">Action: Neutralizes hyperacidity & gently clears Pitta through lower bowels.</p>
                </div>
                <span className="text-[11px] text-ink-muted font-medium shrink-0">14 Days</span>
              </div>

              <div className="p-3 bg-white rounded-sm border border-surface-border flex items-start justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <p className="font-semibold text-ink">2. Kamadudha Ras (Moti Yukta) (30 Tabs)</p>
                  <p className="text-ink-muted">Dosage: 1 tablet crushed with fresh cow ghee post lunch and dinner.</p>
                  <p className="text-[11px] text-forest font-medium">Action: Deep tissue cooling and gastric mucosal restoration.</p>
                </div>
                <span className="text-[11px] text-ink-muted font-medium shrink-0">21 Days</span>
              </div>

              <div className="p-3 bg-white rounded-sm border border-surface-border flex items-start justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <p className="font-semibold text-ink">3. Shatavari Ghrutam (A2 Ghee Infusion) (200ml)</p>
                  <p className="text-ink-muted">Dosage: 10ml with lukewarm water at bedtime.</p>
                  <p className="text-[11px] text-forest font-medium">Action: Ojas nourishment, nocturnal Pitta pacification, restorative sleep.</p>
                </div>
                <span className="text-[11px] text-ink-muted font-medium shrink-0">30 Days</span>
              </div>
            </div>

            {/* Dietetic Directives */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="p-3 bg-emerald-50 rounded-sm border border-emerald-200 text-xs space-y-1">
                <span className="font-semibold text-emerald-900 block">Pathya (Recommended Ahara)</span>
                <p className="text-emerald-800 text-[11px] leading-relaxed">
                  Soaked black raisins, sweet pomegranates, coriander-cumin infusions, aged basmati rice, bottle gourd.
                </p>
              </div>

              <div className="p-3 bg-red-50 rounded-sm border border-red-200 text-xs space-y-1">
                <span className="font-semibold text-red-900 block">Apathya (Strict Avoidance)</span>
                <p className="text-red-800 text-[11px] leading-relaxed">
                  Deep-fried spicy preparations, red chilies, fermented foods, vinegar, direct sun exposure during noon.
                </p>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="pt-3 border-t border-surface-border flex items-center justify-between">
              {prescriptionSent ? (
                <div className="flex items-center gap-1.5 text-xs text-forest font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-forest" />
                  <span>Prescription Cryptographically Signed & Sent to Patient Vault</span>
                </div>
              ) : (
                <span className="text-xs text-ink-muted">Ready for cryptographic signature</span>
              )}

              <div className="flex items-center gap-3">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => setPrescriptionSent(true)}
                  leftIcon={<Send className="w-3.5 h-3.5" />}
                >
                  Sign & Issue Prescription
                </Button>
              </div>
            </div>
          </Card>
          )}
        </div>
      </div>
    </div>
  );
};
