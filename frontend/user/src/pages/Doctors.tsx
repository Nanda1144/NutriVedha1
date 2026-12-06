import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  Clock,
  Languages,
  Search,
  ShieldCheck,
  Star,
  Stethoscope,
  Video,
  MapPin,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { telemedicineService } from '../services/telemedicineService';
import { Doctor } from '../types';
import { LoadingSpinner } from '@shared';

const SPECIALIZATIONS = [
  'All Specializations',
  'Kaya Chikitsa (General Medicine)',
  'Panchakarma Specialist',
  'Twak Roga (Dermatology)',
  'Ayurvedic Dietetics',
];

export const Doctors: React.FC = () => {
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [specialization, setSpecialization] = useState(SPECIALIZATIONS[0]);
  const [sort, setSort] = useState('rating');

  useEffect(() => {
    let active = true;
    setLoading(true);
    telemedicineService.getDoctors(search, specialization).then((list) => {
      if (!active) return;
      const sorted = [...list].sort((a, b) => {
        if (sort === 'fee-low') return a.consultationFeeINR - b.consultationFeeINR;
        if (sort === 'experience') return b.experienceYears - a.experienceYears;
        return b.rating - a.rating;
      });
      setDoctors(sorted);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [search, specialization, sort]);

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div>
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal mb-1">
          <Stethoscope className="w-3.5 h-3.5" />
          <span>Clinical Care</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-display font-semibold text-ink">Find a doctor</h1>
        <p className="text-sm text-ink-muted mt-1">Browse verified practitioners, compare specialisations and book an appointment.</p>
      </div>

      <Card className="p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-1 relative">
            <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or specialisation"
              className="w-full bg-white rounded-lg border border-surface-border pl-10 pr-3 py-2.5 text-sm text-ink placeholder-ink-muted/70 focus:outline-none focus:border-teal focus:ring-1 focus:ring-teal"
            />
          </div>
          <select
            value={specialization}
            onChange={(e) => setSpecialization(e.target.value)}
            className="w-full bg-white rounded-lg border border-surface-border px-3 py-2.5 text-sm text-ink focus:outline-none focus:border-teal"
          >
            {SPECIALIZATIONS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="w-full bg-white rounded-lg border border-surface-border px-3 py-2.5 text-sm text-ink focus:outline-none focus:border-teal"
          >
            <option value="rating">Sort: Highest rated</option>
            <option value="fee-low">Sort: Lowest fee</option>
            <option value="experience">Sort: Most experienced</option>
          </select>
        </div>
      </Card>

      {loading ? (
        <div className="py-16"><LoadingSpinner message="Loading verified doctors..." /></div>
      ) : doctors.length === 0 ? (
        <Card className="py-14 text-center">
          <Stethoscope className="w-10 h-10 text-ink-muted/50 mx-auto mb-3" />
          <p className="text-sm font-semibold text-ink">No doctors match your filters</p>
          <p className="text-xs text-ink-muted mt-1">Try a different search term or specialisation.</p>
          <Button
            size="sm"
            variant="outline"
            className="mt-4"
            onClick={() => { setSearch(''); setSpecialization(SPECIALIZATIONS[0]); }}
          >
            Clear filters
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {doctors.map((doc) => (
            <Card key={doc.id} hoverable className="flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-start gap-3.5">
                  <img src={doc.avatarUrl} alt={doc.name} className="w-16 h-16 rounded-xl object-cover border border-surface-border shrink-0" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-base font-semibold text-ink truncate">{doc.name}</h2>
                      <ShieldCheck className="w-4 h-4 text-teal shrink-0" aria-label="Verified" />
                    </div>
                    <p className="text-xs text-ink-muted">{doc.title}</p>
                    <p className="text-xs font-medium text-teal mt-0.5">{doc.specialization}</p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted mt-1">
                      <span className="flex items-center gap-0.5 text-state-warning font-semibold"><Star className="w-3 h-3 fill-current" /> {doc.rating}</span>
                      <span>·</span>
                      <span>{doc.reviewCount} reviews</span>
                      <span>·</span>
                      <span>{doc.experienceYears} yrs exp</span>
                    </div>
                  </div>
                </div>

                <p className="text-xs text-ink-muted leading-relaxed line-clamp-2">{doc.about}</p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-ink-muted">
                  <span className="flex items-center gap-1.5"><Languages className="w-3.5 h-3.5 text-teal" /> {doc.languages.join(', ')}</span>
                  <span className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-teal" /> {doc.clinicAddress.split(',').slice(-1)[0].trim()}</span>
                  <span className="flex items-center gap-1.5"><CalendarDays className="w-3.5 h-3.5 text-teal" /> {doc.availableDays.slice(0, 2).join(', ')}{doc.availableDays.length > 2 ? '…' : ''}</span>
                  <span className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5 text-teal" /> Next: {doc.availableSlots[0]}</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-surface-border">
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-ink-muted">Consultation</p>
                  <p className="text-base font-semibold text-forest">₹{doc.consultationFeeINR}</p>
                </div>
                <div className="flex gap-2">
                  <Link to={`/doctors/${doc.id}`}><Button size="sm" variant="outline">Profile</Button></Link>
                  <Link to={`/doctors/${doc.id}`}><Button size="sm" leftIcon={<Video className="w-3.5 h-3.5" />}>Book</Button></Link>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <div className="p-4 rounded-xl bg-surface-highlight border border-surface-border flex items-start gap-2.5 text-xs text-ink-muted">
        <ShieldCheck className="w-4 h-4 text-teal shrink-0 mt-0.5" />
        <span>All practitioners are shown with verified-style mock credentials for this frontend phase. Real registration verification will be completed during backend integration.</span>
      </div>
    </div>
  );
};
