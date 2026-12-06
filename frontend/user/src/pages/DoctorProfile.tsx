import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Clock,
  Languages,
  MapPin,
  ShieldCheck,
  Star,
  Stethoscope,
  Video,
  Phone,
  Building2,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { Modal } from '@shared';
import { LoadingSpinner } from '@shared';
import { telemedicineService } from '../services/telemedicineService';
import { useToastStore } from '@shared';
import { Appointment, Doctor } from '../types';

const MODES: { value: Appointment['consultationMode']; label: string; icon: React.ElementType; note: string }[] = [
  { value: 'Video Consultation', label: 'Video', icon: Video, note: 'Secure video call' },
  { value: 'In-Clinic Visit', label: 'In-Clinic', icon: Building2, note: 'Visit the clinic' },
  { value: 'Audio/Chat', label: 'Audio / Chat', icon: Phone, note: 'Voice or text' },
];

const isoDate = (offsetDays: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
};

export const DoctorProfile: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const pushToast = useToastStore((s) => s.push);

  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<Appointment['consultationMode']>('Video Consultation');
  const [date, setDate] = useState(isoDate(2));
  const [slot, setSlot] = useState('');
  const [notes, setNotes] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const [isBooking, setIsBooking] = useState(false);
  const [confirmed, setConfirmed] = useState<Appointment | null>(null);

  const minDate = useMemo(() => isoDate(0), []);

  useEffect(() => {
    if (!id) return;
    telemedicineService.getDoctorById(id).then((d) => {
      setDoctor(d);
      if (d) setSlot(d.availableSlots[0]);
      setLoading(false);
    });
  }, [id]);

  const handleConfirm = async () => {
    if (!doctor || !slot) return;
    setIsBooking(true);
    try {
      const appointment = await telemedicineService.bookAppointment({
        doctorId: doctor.id,
        date,
        timeSlot: slot,
        consultationMode: mode,
        notes,
      });
      setConfirmed(appointment);
      setReviewOpen(false);
      pushToast({ variant: 'success', title: 'Appointment confirmed', message: `${doctor.name} · ${date} at ${slot}.` });
    } finally {
      setIsBooking(false);
    }
  };

  if (loading) {
    return <div className="py-20"><LoadingSpinner message="Loading doctor profile..." /></div>;
  }

  if (!doctor) {
    return (
      <Card className="max-w-lg mx-auto py-14 text-center">
        <Stethoscope className="w-10 h-10 text-ink-muted/50 mx-auto mb-3" />
        <p className="text-sm font-semibold text-ink">Doctor not found</p>
        <p className="text-xs text-ink-muted mt-1">The profile you are looking for may have moved.</p>
        <Link to="/doctors"><Button size="sm" className="mt-4">Back to Find Doctors</Button></Link>
      </Card>
    );
  }

  if (confirmed) {
    return (
      <div className="max-w-2xl mx-auto space-y-5">
        <Card className="p-8 text-center space-y-4">
          <CheckCircle2 className="w-14 h-14 text-state-success mx-auto" />
          <div>
            <h1 className="text-xl font-display font-semibold text-ink">Booking confirmed</h1>
            <p className="text-sm text-ink-muted mt-1">Your appointment with {doctor.name} is scheduled.</p>
          </div>
          <div className="p-4 rounded-lg bg-surface-base border border-surface-border text-sm text-left space-y-2">
            <div className="flex items-center justify-between"><span className="text-ink-muted text-xs">Doctor</span><span className="font-semibold text-ink">{confirmed.doctorName}</span></div>
            <div className="flex items-center justify-between"><span className="text-ink-muted text-xs">Specialisation</span><span className="text-ink">{confirmed.doctorSpecialization}</span></div>
            <div className="flex items-center justify-between"><span className="text-ink-muted text-xs">Date &amp; time</span><span className="text-ink">{confirmed.date} · {confirmed.timeSlot}</span></div>
            <div className="flex items-center justify-between"><span className="text-ink-muted text-xs">Mode</span><span className="text-ink">{confirmed.consultationMode}</span></div>
            <div className="flex items-center justify-between"><span className="text-ink-muted text-xs">Fee</span><span className="font-semibold text-forest">₹{confirmed.feePaidINR}</span></div>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            <Button className="flex-1" onClick={() => navigate('/appointments')}>View My Appointments</Button>
            <Button variant="outline" className="flex-1" onClick={() => { setConfirmed(null); setNotes(''); }}>Book Another</Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <Link to="/doctors" className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal hover:underline">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Find Doctors
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <Card className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-4">
              <img src={doctor.avatarUrl} alt={doctor.name} className="w-24 h-24 rounded-xl object-cover border border-surface-border shrink-0" />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-display font-semibold text-ink">{doctor.name}</h1>
                  <ShieldCheck className="w-5 h-5 text-teal" />
                </div>
                <p className="text-sm text-ink-muted">{doctor.title}</p>
                <p className="text-sm font-medium text-teal mt-0.5">{doctor.specialization}</p>
                <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-ink-muted">
                  <span className="flex items-center gap-1 text-state-warning font-semibold"><Star className="w-3.5 h-3.5 fill-current" /> {doctor.rating} ({doctor.reviewCount})</span>
                  <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {doctor.experienceYears} years experience</span>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-surface-border">
              <h2 className="text-sm font-semibold text-ink mb-2">About</h2>
              <p className="text-sm text-ink-muted leading-relaxed">{doctor.about}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-surface-border text-xs">
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-teal mt-0.5 shrink-0" />
                <div><p className="text-ink-muted">Registration</p><p className="font-medium text-ink">{doctor.registrationNumber}</p></div>
              </div>
              <div className="flex items-start gap-2">
                <Languages className="w-4 h-4 text-teal mt-0.5 shrink-0" />
                <div><p className="text-ink-muted">Languages</p><p className="font-medium text-ink">{doctor.languages.join(', ')}</p></div>
              </div>
              <div className="flex items-start gap-2 sm:col-span-2">
                <MapPin className="w-4 h-4 text-teal mt-0.5 shrink-0" />
                <div><p className="text-ink-muted">Clinic</p><p className="font-medium text-ink">{doctor.clinicAddress}</p></div>
              </div>
            </div>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-ink">Availability</h2>
            <div className="flex flex-wrap gap-1.5">
              {doctor.availableDays.map((d) => <Badge key={d} variant="neutral" size="sm">{d}</Badge>)}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              {doctor.availableSlots.map((s) => (
                <div key={s} className="px-2 py-1.5 rounded-lg bg-surface-base border border-surface-border text-center text-xs text-ink">{s}</div>
              ))}
            </div>
            <p className="text-[11px] text-ink-muted">Availability is mock data for this frontend phase.</p>
          </Card>
        </div>

        <div className="lg:col-span-1">
          <Card className="space-y-4 lg:sticky lg:top-20">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] uppercase tracking-wide text-ink-muted">Consultation fee</p>
                <p className="text-xl font-display font-bold text-forest">₹{doctor.consultationFeeINR}</p>
              </div>
              <Badge variant="success" size="sm">Available</Badge>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-ink">Consultation type</p>
              <div className="grid grid-cols-3 gap-1.5">
                {MODES.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setMode(m.value)}
                    className={`p-2 rounded-lg border text-center transition-colors ${
                      mode === m.value ? 'border-forest bg-surface-highlight text-forest' : 'border-surface-border bg-white text-ink-muted hover:border-mint'
                    }`}
                  >
                    <m.icon className="w-4 h-4 mx-auto mb-1" />
                    <span className="text-[10px] font-semibold block leading-tight">{m.label}</span>
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-ink-muted">{MODES.find((m) => m.value === mode)?.note}</p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-ink">Date</label>
              <input
                type="date"
                min={minDate}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm text-ink focus:outline-none focus:border-teal"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-ink">Time slot</label>
              <div className="grid grid-cols-2 gap-1.5">
                {doctor.availableSlots.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSlot(s)}
                    className={`px-2 py-2 rounded-lg border text-xs font-medium transition-colors ${
                      slot === s ? 'bg-forest text-white border-forest' : 'bg-white border-surface-border text-ink hover:border-mint'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-ink">Notes (optional)</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Briefly describe your concern"
                className="w-full rounded-lg border border-surface-border bg-white p-2.5 text-xs text-ink focus:outline-none focus:border-teal"
              />
            </div>

            <Button className="w-full" disabled={!slot || !date} onClick={() => setReviewOpen(true)}>
              Review Appointment
            </Button>
            <p className="text-[10px] text-ink-muted text-center flex items-center justify-center gap-1">
              <CalendarDays className="w-3 h-3" /> Demo booking — no payment is taken.
            </p>
          </Card>
        </div>
      </div>

      <Modal isOpen={reviewOpen} onClose={() => setReviewOpen(false)} title="Review appointment" description="Please confirm the details below.">
        <div className="space-y-4 text-sm">
          <div className="p-4 rounded-lg bg-surface-base border border-surface-border space-y-2">
            <div className="flex justify-between"><span className="text-xs text-ink-muted">Doctor</span><span className="font-semibold text-ink">{doctor.name}</span></div>
            <div className="flex justify-between"><span className="text-xs text-ink-muted">Specialisation</span><span className="text-ink">{doctor.specialization}</span></div>
            <div className="flex justify-between"><span className="text-xs text-ink-muted">Mode</span><span className="text-ink">{mode}</span></div>
            <div className="flex justify-between"><span className="text-xs text-ink-muted">Date</span><span className="text-ink">{date}</span></div>
            <div className="flex justify-between"><span className="text-xs text-ink-muted">Time</span><span className="text-ink">{slot}</span></div>
            <div className="flex justify-between pt-2 border-t border-surface-border"><span className="text-xs text-ink-muted">Fee</span><span className="font-semibold text-forest">₹{doctor.consultationFeeINR}</span></div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setReviewOpen(false)}>Back</Button>
            <Button size="sm" isLoading={isBooking} onClick={handleConfirm} leftIcon={<CheckCircle2 className="w-4 h-4" />}>Confirm Booking</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
