import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  CalendarDays,
  FileText,
  History,
  Stethoscope,
  Pill,
  ArrowRight,
} from 'lucide-react';
import { Card } from '@shared';
import { Badge } from '@shared';
import { Button } from '@shared';
import { ModuleTabs } from '../components/navigation/ModuleTabs';

const TABS = [
  { label: 'Overview', to: '/health' },
  { label: 'Health Profile', to: '/profile' },
  { label: 'Reports', to: '/health/reports' },
  { label: 'History', to: '/health/history' },
];

type Category = 'All' | 'Consultation' | 'Assessment' | 'Prescription' | 'Report';

const timeline = [
  {
    id: 'h1',
    date: '12 Oct 2026',
    category: 'Consultation' as Category,
    title: 'Metabolic & Nadi Assessment',
    with: 'Dr. Ananya Sharma',
    summary: 'Pitta-dominant pulse with mild Vata irregularity. Advised cooling diet, early dinner and 20-minute pranayama.',
    icon: Stethoscope,
  },
  {
    id: 'h2',
    date: '04 Sep 2026',
    category: 'Assessment' as Category,
    title: 'AI Symptom Assessment — Skin',
    with: 'NutriVedha AI',
    summary: 'Mild Pitta skin flare reported. Suggested cooling herbs and dermatology follow-up. Not a diagnosis.',
    icon: Activity,
  },
  {
    id: 'h3',
    date: '22 Aug 2026',
    category: 'Prescription' as Category,
    title: 'Seasonal Rasayana Prescription',
    with: 'Dr. Rajesh Vaidya',
    summary: 'Ashwagandha 3g + Amla 5g with warm milk at night for 30 days. Reviewed after 4 weeks.',
    icon: Pill,
  },
  {
    id: 'h4',
    date: '11 Jul 2026',
    category: 'Report' as Category,
    title: 'Comprehensive Blood Panel',
    with: 'AyurSattva Diagnostics',
    summary: 'Vitamin D marginally low. No critical out-of-range markers. Repeat after 3 months.',
    icon: FileText,
  },
  {
    id: 'h5',
    date: '02 Jun 2026',
    category: 'Consultation' as Category,
    title: 'Digestive Health Review',
    with: 'Dr. Arvind Namboodiri',
    summary: 'Agni sluggish in the morning. Started CCF tea and a 2-week Kitchari reset.',
    icon: Stethoscope,
  },
];

const assessments = [
  { date: '04 Sep 2026', type: 'Symptom Assessment', summary: 'Skin redness · Mild · Home care', confidence: 82 },
  { date: '18 Aug 2026', type: 'Image Screening', summary: 'Forearm rash · Moderate · Consult recommended', confidence: 76 },
  { date: '30 Jul 2026', type: 'Symptom Assessment', summary: 'Fatigue & sleep · Mild · Routine', confidence: 79 },
];

const consultations = [
  { date: '12 Oct 2026', doctor: 'Dr. Ananya Sharma', mode: 'Video', status: 'Completed' },
  { date: '02 Jun 2026', doctor: 'Dr. Arvind Namboodiri', mode: 'In-Clinic', status: 'Completed' },
  { date: '19 Apr 2026', doctor: 'Dr. Meenakshi Sundaram', mode: 'Video', status: 'Completed' },
];

export const HealthHistory: React.FC = () => {
  const [filter, setFilter] = useState<Category>('All');
  const [view, setView] = useState<'timeline' | 'assessments' | 'consultations'>('timeline');

  const filtered = timeline.filter((t) => filter === 'All' || t.category === filter);

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div>
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal mb-1">
          <History className="w-3.5 h-3.5" />
          <span>My Health</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-display font-semibold text-ink">Health history</h1>
        <p className="text-sm text-ink-muted mt-1">A chronological record of consultations, assessments and clinical documents.</p>
      </div>

      <ModuleTabs tabs={TABS} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-surface-border bg-white p-1">
          {[
            { key: 'timeline', label: 'Timeline' },
            { key: 'assessments', label: 'Assessments' },
            { key: 'consultations', label: 'Consultations' },
          ].map((v) => (
            <button
              key={v.key}
              onClick={() => setView(v.key as typeof view)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                view === v.key ? 'bg-forest text-white' : 'text-ink-muted hover:text-forest'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>

        {view === 'timeline' && (
          <div className="flex flex-wrap gap-1.5">
            {(['All', 'Consultation', 'Assessment', 'Prescription', 'Report'] as Category[]).map((c) => (
              <button
                key={c}
                onClick={() => setFilter(c)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                  filter === c ? 'bg-forest text-white border-forest' : 'bg-white text-ink-muted border-surface-border hover:border-mint'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        )}
      </div>

      {view === 'timeline' && (
        <Card className="p-5 sm:p-6">
          <ol className="relative border-l-2 border-surface-border ml-2 space-y-6">
            {filtered.map((item) => (
              <li key={item.id} className="ml-6">
                <span className="absolute -left-[15px] w-7 h-7 rounded-full bg-white border-2 border-mint flex items-center justify-center">
                  <item.icon className="w-3.5 h-3.5 text-teal" />
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-teal">{item.date}</span>
                  <Badge variant={item.category === 'Consultation' ? 'olive' : item.category === 'Assessment' ? 'sand' : 'neutral'} size="sm">
                    {item.category}
                  </Badge>
                </div>
                <p className="text-sm font-semibold text-ink mt-1">{item.title}</p>
                <p className="text-[11px] text-ink-muted">{item.with}</p>
                <p className="text-xs text-ink-muted mt-1.5 leading-relaxed">{item.summary}</p>
              </li>
            ))}
          </ol>
          {filtered.length === 0 && <p className="text-center text-sm text-ink-muted py-8">No history entries in this category.</p>}
        </Card>
      )}

      {view === 'assessments' && (
        <Card className="overflow-hidden p-0">
          <div className="p-4 border-b border-surface-border flex items-center justify-between">
            <p className="text-sm font-semibold text-ink">Previous AI Assessments</p>
            <Link to="/ai-health/symptoms"><Button size="sm" variant="outline">New Assessment</Button></Link>
          </div>
          <div className="divide-y divide-surface-border">
            {assessments.map((a) => (
              <div key={a.date} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-ink">{a.type}</p>
                  <p className="text-[11px] text-ink-muted">{a.summary}</p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge variant="neutral" size="sm">Confidence {a.confidence}%</Badge>
                  <span className="text-[11px] text-ink-muted flex items-center gap-1"><CalendarDays className="w-3 h-3" />{a.date}</span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {view === 'consultations' && (
        <Card className="overflow-hidden p-0">
          <div className="p-4 border-b border-surface-border flex items-center justify-between">
            <p className="text-sm font-semibold text-ink">Consultation History</p>
            <Link to="/appointments"><Button size="sm" variant="outline" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>Appointments</Button></Link>
          </div>
          <div className="divide-y divide-surface-border">
            {consultations.map((c) => (
              <div key={c.date} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-ink">{c.doctor}</p>
                  <p className="text-[11px] text-ink-muted">{c.mode} consultation · {c.date}</p>
                </div>
                <Badge variant="success" size="sm">{c.status}</Badge>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};
