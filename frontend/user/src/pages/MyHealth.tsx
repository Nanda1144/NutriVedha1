import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  CalendarDays,
  FileText,
  HeartPulse,
  History,
  Plus,
  Ruler,
  ShieldCheck,
  Stethoscope,
  Droplets,
  AlertTriangle,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { ModuleTabs } from '../components/navigation/ModuleTabs';
import { MOCK_PREFERENCES, MOCK_REPORTS, MOCK_USER_PROFILE } from '../services/mockData';
import { userService } from '../services/userService';
import { medicalService } from '../services/medicalService';
import { MedicalReport, UserPreferences, UserProfile } from '../types';

const TABS = [
  { label: 'Overview', to: '/health' },
  { label: 'Health Profile', to: '/profile' },
  { label: 'Reports', to: '/health/reports' },
  { label: 'History', to: '/health/history' },
];

const DEFAULT_GOALS = ['Maintain healthy weight', 'Improve digestion', 'Better sleep quality'];

export const MyHealth: React.FC = () => {
  const [profile, setProfile] = useState<UserProfile>(MOCK_USER_PROFILE);
  const [preferences, setPreferences] = useState<UserPreferences>(MOCK_PREFERENCES);
  const [reports, setReports] = useState<MedicalReport[]>(MOCK_REPORTS);

  useEffect(() => {
    let active = true;
    Promise.all([userService.getProfile(), userService.getPreferences(), medicalService.getReports()])
      .then(([loadedProfile, loadedPreferences, loadedReports]) => {
        if (active) {
          setProfile(loadedProfile);
          setPreferences(loadedPreferences);
          setReports(loadedReports);
        }
      })
      .catch(() => {
        // Keep the bundled demo data if the mock service fails.
      });
    return () => {
      active = false;
    };
  }, []);

  const goals = useMemo(() => {
    const labels = preferences.healthGoals?.length ? preferences.healthGoals : DEFAULT_GOALS;
    return labels.map((label, index) => ({ label, progress: [72, 58, 44][index % 3] }));
  }, [preferences.healthGoals]);

  const bmi = profile.heightCm && profile.weightKg
    ? +(profile.weightKg / Math.pow(profile.heightCm / 100, 2)).toFixed(1)
    : 0;

  const completionFields = [profile.dateOfBirth, profile.gender, profile.heightCm, profile.weightKg, profile.primaryDosha, profile.bloodGroup];
  const completion = Math.round((completionFields.filter(Boolean).length / completionFields.length) * 100);

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal mb-1">
            <HeartPulse className="w-3.5 h-3.5" />
            <span>My Health</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-display font-semibold text-ink">Your health at a glance</h1>
          <p className="text-sm text-ink-muted mt-1">Personal details, conditions, reports and history in one place.</p>
        </div>
        <div className="flex gap-2">
          <Link to="/profile"><Button variant="outline" size="sm">Edit Profile</Button></Link>
          <Link to="/health/reports"><Button size="sm" leftIcon={<Plus className="w-4 h-4" />}>Add Report</Button></Link>
        </div>
      </div>

      <ModuleTabs tabs={TABS} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2 space-y-5">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-surface-border">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-lg bg-teal text-white flex items-center justify-center text-lg font-semibold">
                {profile.gender === 'female' ? 'F' : 'M'}
              </div>
              <div>
                <p className="text-base font-semibold text-ink">Primary Health Profile</p>
                <p className="text-xs text-ink-muted">
                  {profile.primaryDosha}-{profile.secondaryDosha} constitution · Updated {new Date(profile.updatedAt).toLocaleDateString()}
                </p>
              </div>
            </div>
            <Badge variant="success" size="sm">Verified</Badge>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { icon: Ruler, label: 'Height', value: `${profile.heightCm} cm` },
              { icon: Activity, label: 'Weight', value: `${profile.weightKg} kg` },
              { icon: Activity, label: 'BMI', value: `${bmi}` },
              { icon: Droplets, label: 'Blood Group', value: profile.bloodGroup || '—' },
            ].map((stat) => (
              <div key={stat.label} className="p-3 rounded-lg bg-surface-base border border-surface-border">
                <stat.icon className="w-4 h-4 text-teal mb-1.5" />
                <p className="text-[10px] uppercase tracking-wide text-ink-muted">{stat.label}</p>
                <p className="text-sm font-semibold text-ink">{stat.value}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-semibold text-ink mb-2">Existing Conditions</p>
              <div className="flex flex-wrap gap-1.5">
                {preferences.chronicConditions?.length ? (
                  preferences.chronicConditions.map((c) => (
                    <Badge key={c} variant="warning" size="sm">{c}</Badge>
                  ))
                ) : (
                  <span className="text-[11px] text-ink-muted">None recorded</span>
                )}
              </div>
            </div>
            <div>
              <p className="text-xs font-semibold text-ink mb-2">Food Allergies</p>
              <div className="flex flex-wrap gap-1.5">
                {preferences.allergies?.length ? (
                  preferences.allergies.map((c) => (
                    <Badge key={c} variant="danger" size="sm">{c}</Badge>
                  ))
                ) : (
                  <span className="text-[11px] text-ink-muted">None recorded</span>
                )}
              </div>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-surface-highlight border border-surface-border text-xs text-ink-muted flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-teal shrink-0 mt-0.5" />
            <span>Your health data is private and encrypted. It is never used for advertising or sold to third parties.</span>
          </div>
        </Card>

        <div className="space-y-5">
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-ink">Profile completion</p>
              <span className="text-sm font-bold text-forest">{completion}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-surface-border overflow-hidden">
              <div className="h-full bg-forest rounded-full" style={{ width: `${completion}%` }} />
            </div>
            <p className="text-xs text-ink-muted">Complete your health profile to unlock more accurate AI guidance.</p>
            <Link to="/profile">
              <Button variant="outline" size="sm" className="w-full" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                Complete Profile
              </Button>
            </Link>
          </Card>

          <Card className="space-y-3">
            <p className="text-sm font-semibold text-ink">Next appointment</p>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-surface-highlight flex items-center justify-center">
                <Stethoscope className="w-4 h-4 text-teal" />
              </div>
              <div>
                <p className="text-xs font-semibold text-ink">Dr. Ananya Sharma</p>
                <p className="text-[11px] text-ink-muted">Tomorrow · 11:00 AM · Video</p>
              </div>
            </div>
            <Link to="/appointments"><Button variant="ghost" size="sm" className="w-full text-xs" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>View Appointments</Button></Link>
          </Card>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-surface-border">
            <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><FileText className="w-4 h-4 text-teal" /> Recent Reports</p>
            <Link to="/health/reports" className="text-xs text-teal font-medium hover:underline">View all</Link>
          </div>
          {reports.length === 0 && <p className="text-xs text-ink-muted py-4 text-center">No reports uploaded yet.</p>}
          {reports.map((r) => (
            <Link key={r.id} to="/health/reports" className="flex items-center justify-between p-2.5 rounded-lg hover:bg-surface-base transition-colors">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-surface-highlight flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4 text-teal" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink truncate">{r.reportTitle}</p>
                  <p className="text-[11px] text-ink-muted">{r.reportType} · {r.dateUploaded}</p>
                </div>
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-ink-muted shrink-0" />
            </Link>
          ))}
        </Card>

        <Card className="space-y-4">
          <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><History className="w-4 h-4 text-teal" /> Health Goals</p>
          {goals.map((g) => (
            <div key={g.label} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink">{g.label}</span>
                <span className="text-ink-muted">{g.progress}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-surface-border overflow-hidden">
                <div className="h-full bg-mint rounded-full" style={{ width: `${g.progress}%` }} />
              </div>
            </div>
          ))}
          <Link to="/health/history"><Button variant="ghost" size="sm" className="w-full text-xs" rightIcon={<CalendarDays className="w-3.5 h-3.5" />}>Health History</Button></Link>
        </Card>
      </div>

      <div className="p-4 rounded-xl bg-white border border-surface-border flex items-start gap-3">
        <AlertTriangle className="w-4 h-4 text-state-warning shrink-0 mt-0.5" />
        <p className="text-xs text-ink-muted leading-relaxed">
          Health information shown here is demo data for this frontend phase. It is not a medical diagnosis. Always consult a qualified professional for clinical decisions.
        </p>
      </div>
    </div>
  );
};
