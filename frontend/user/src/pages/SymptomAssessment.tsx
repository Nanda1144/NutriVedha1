import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  Clock,
  Info,
  RotateCcw,
  Stethoscope,
  TriangleAlert,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { Select } from '@shared';
import { ModuleTabs } from '../components/navigation/ModuleTabs';
import { useToastStore } from '@shared';

const TABS = [
  { label: 'Overview', to: '/ai-health' },
  { label: 'Symptom Assessment', to: '/ai-health/symptoms' },
  { label: 'Image Screening', to: '/ai-health/screening' },
  { label: 'Health Assistant', to: '/ai-health/assistant' },
  { label: 'Sign Language', to: '/sign-ai' },
];

const SYMPTOMS = [
  'Headache', 'Fatigue', 'Sleep difficulty', 'Skin rash', 'Digestive discomfort',
  'Acidity / reflux', 'Joint pain', 'Cough', 'Sore throat', 'Dizziness',
  'Anxiety / stress', 'Low appetite',
];

const DURATIONS = [
  'Less than 24 hours', '1–3 days', '4–7 days', '1–2 weeks', 'More than 2 weeks',
].map((d) => ({ value: d, label: d }));

const SEVERITIES = [
  '1 — Very mild', '2 — Mild', '3 — Noticeable', '4 — Moderate', '5 — Moderate to severe',
  '6 — Severe', '7 — Very severe',
].map((s) => ({ value: s, label: s }));

interface Result {
  primary: string;
  severity: number;
  urgency: string;
  urgencyVariant: 'success' | 'warning' | 'danger';
  summary: string;
  guidance: string[];
  seeDoctor: boolean;
}

const buildResult = (symptoms: string[], duration: string, severity: number): Result => {
  const primary = symptoms[0] || 'General discomfort';
  const urgent = severity >= 6;
  const seeDoctor = severity >= 4 || duration === 'More than 2 weeks';

  const guidanceMap: Record<string, string[]> = {
    'Headache': ['Rest in a quiet, dimly lit room and stay hydrated.', 'Maintain a regular sleep schedule and reduce screen time.'],
    'Fatigue': ['Prioritise 7–8 hours of sleep and balanced meals with protein.', 'Limit caffeine after midday and take short movement breaks.'],
    'Sleep difficulty': ['Keep a consistent bedtime and avoid screens one hour before sleep.', 'Try slow breathing or gentle stretching in the evening.'],
    'Skin rash': ['Keep the area clean, cool and moisturised; avoid scratching.', 'Note any new foods, soaps or fabrics that may have triggered it.'],
    'Digestive discomfort': ['Eat smaller, warmer meals and avoid very spicy or oily food.', 'Stay hydrated and consider gentle walking after meals.'],
    'Acidity / reflux': ['Avoid large late meals, alcohol and strong coffee.', 'Keep your head elevated while sleeping.'],
    'Joint pain': ['Rest the joint and apply a warm compress if there is no swelling.', 'Gentle mobility exercises may help if pain is mild.'],
    'Cough': ['Stay hydrated and use warm fluids; avoid smoke and dust.', 'Seek care if it lasts more than 2 weeks or is accompanied by breathlessness.'],
    'Sore throat': ['Gargle with warm salt water and sip warm fluids.', 'Rest your voice and avoid very cold drinks.'],
    'Dizziness': ['Sit or lie down immediately and hydrate slowly.', 'Avoid driving or operating machinery until you feel steady.'],
    'Anxiety / stress': ['Try 5 minutes of slow breathing and reduce stimulants.', 'Protect time for rest, movement and social connection.'],
    'Low appetite': ['Choose small, frequent, nutrient-dense meals.', 'Discuss persistent appetite loss with a clinician.'],
  };

  return {
    primary,
    severity,
    urgency: urgent ? 'Consider prompt medical guidance' : seeDoctor ? 'Consider a professional consultation' : 'Home care may be appropriate',
    urgencyVariant: urgent ? 'danger' : seeDoctor ? 'warning' : 'success',
    summary: `You reported ${symptoms.join(', ').toLowerCase()} lasting ${duration.toLowerCase()} with a severity of ${severity}/7. This educational summary is not a diagnosis.`,
    guidance: guidanceMap[primary] || ['Rest, hydrate and monitor your symptoms.', 'Seek professional advice if things worsen or do not improve.'],
    seeDoctor,
  };
};

export const SymptomAssessment: React.FC = () => {
  const [step, setStep] = useState(1);
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [duration, setDuration] = useState(DURATIONS[1].value);
  const [severity, setSeverity] = useState(3);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const pushToast = useToastStore((s) => s.push);

  const toggleSymptom = (s: string) => {
    setSymptoms((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const startOver = () => {
    setStep(1);
    setSymptoms([]);
    setDescription('');
    setDuration(DURATIONS[1].value);
    setSeverity(3);
    setResult(null);
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);
    await new Promise((r) => setTimeout(r, 1200));
    setResult(buildResult(symptoms, duration, severity));
    setIsSubmitting(false);
    pushToast({ variant: 'info', title: 'Assessment ready', message: 'Review your preliminary guidance below.' });
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal mb-1">
          <BrainCircuit className="w-3.5 h-3.5" />
          <span>AI Healthcare</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-display font-semibold text-ink">Guided symptom assessment</h1>
        <p className="text-sm text-ink-muted mt-1">Answer a few questions to receive preliminary, educational guidance.</p>
      </div>

      <ModuleTabs tabs={TABS} />

      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900 leading-relaxed">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <span>This is not a medical diagnosis. If you have severe or emergency symptoms, contact emergency services or visit a hospital immediately.</span>
      </div>

      {!result ? (
        <Card className="p-5 sm:p-7">
          <div className="flex items-center gap-2 mb-6">
            {[1, 2, 3].map((s) => (
              <React.Fragment key={s}>
                <div className="flex items-center gap-2">
                  <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold ${step >= s ? 'bg-forest text-white' : 'bg-surface-base border border-surface-border text-ink-muted'}`}>{s}</span>
                  <span className={`hidden sm:inline text-xs font-medium ${step >= s ? 'text-forest' : 'text-ink-muted'}`}>
                    {s === 1 ? 'Symptoms' : s === 2 ? 'Details' : 'Review'}
                  </span>
                </div>
                {s < 3 && <span className="flex-1 h-px bg-surface-border" />}
              </React.Fragment>
            ))}
          </div>

          {step === 1 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-semibold text-ink">What are you experiencing?</h2>
                <p className="text-xs text-ink-muted mt-0.5">Select all that apply.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {SYMPTOMS.map((s) => {
                  const active = symptoms.includes(s);
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => toggleSymptom(s)}
                      className={`px-3 py-2 rounded-full text-xs font-medium border transition-colors ${
                        active ? 'bg-forest text-white border-forest' : 'bg-white text-ink border-surface-border hover:border-mint'
                      }`}
                    >
                      {active && '✓ '}{s}
                    </button>
                  );
                })}
              </div>
              <div className="pt-2 flex justify-end">
                <Button disabled={symptoms.length === 0} onClick={() => setStep(2)} rightIcon={<ArrowRight className="w-4 h-4" />}>
                  Continue
                </Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-semibold text-ink">Tell us a little more</h2>
                <p className="text-xs text-ink-muted mt-0.5">This helps make the guidance more relevant.</p>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-ink uppercase tracking-wider">Describe your symptoms</label>
                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="When did it start? What makes it better or worse? Any other symptoms?"
                  className="w-full rounded-lg border border-surface-border bg-white p-3 text-sm text-ink placeholder-ink-muted/70 focus:outline-none focus:border-teal focus:ring-1 focus:ring-teal"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select label="How long have you had this?" value={duration} onChange={(e) => setDuration(e.target.value)} options={DURATIONS} />
                <Select
                  label="How severe does it feel?"
                  value={String(severity)}
                  onChange={(e) => setSeverity(Number(e.target.value))}
                  options={SEVERITIES.map((s, i) => ({ value: String(i + 1), label: s.label }))}
                />
              </div>
              <div className="pt-2 flex justify-between">
                <Button variant="ghost" onClick={() => setStep(1)} leftIcon={<ArrowLeft className="w-4 h-4" />}>Back</Button>
                <Button onClick={() => setStep(3)} rightIcon={<ArrowRight className="w-4 h-4" />}>Review</Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-ink">Review your assessment</h2>
              <div className="space-y-3 text-sm">
                <div className="p-3 rounded-lg bg-surface-base border border-surface-border">
                  <p className="text-[11px] uppercase tracking-wide text-ink-muted mb-1">Symptoms</p>
                  <p className="text-ink">{symptoms.join(', ') || 'None selected'}</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg bg-surface-base border border-surface-border">
                    <p className="text-[11px] uppercase tracking-wide text-ink-muted mb-1">Duration</p>
                    <p className="text-ink">{duration}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-surface-base border border-surface-border">
                    <p className="text-[11px] uppercase tracking-wide text-ink-muted mb-1">Severity</p>
                    <p className="text-ink">{severity} / 7</p>
                  </div>
                </div>
                {description && (
                  <div className="p-3 rounded-lg bg-surface-base border border-surface-border">
                    <p className="text-[11px] uppercase tracking-wide text-ink-muted mb-1">Your description</p>
                    <p className="text-ink">{description}</p>
                  </div>
                )}
              </div>
              <div className="pt-2 flex justify-between">
                <Button variant="ghost" onClick={() => setStep(2)} leftIcon={<ArrowLeft className="w-4 h-4" />}>Back</Button>
                <Button onClick={handleSubmit} isLoading={isSubmitting} leftIcon={<Activity className="w-4 h-4" />}>
                  Submit Assessment
                </Button>
              </div>
            </div>
          )}
        </Card>
      ) : (
        <div className="space-y-5">
          <Card className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-surface-border">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-state-success" />
                <span className="text-sm font-semibold text-ink">Preliminary guidance</span>
              </div>
              <Badge variant={result.urgencyVariant}>{result.urgency}</Badge>
            </div>

            <div className="space-y-2">
              <h2 className="text-base font-semibold text-ink">Summary</h2>
              <p className="text-sm text-ink-muted leading-relaxed">{result.summary}</p>
            </div>

            <div className="flex flex-wrap gap-2">
              {symptoms.map((s) => <Badge key={s} variant="neutral" size="sm">{s}</Badge>)}
              <Badge variant="neutral" size="sm"><Clock className="w-3 h-3 mr-1" />{duration}</Badge>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-ink">Suggested next steps</h3>
              <ul className="space-y-2 text-sm text-ink-muted">
                {result.guidance.map((g) => (
                  <li key={g} className="flex items-start gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-mint mt-2 shrink-0" />
                    <span>{g}</span>
                  </li>
                ))}
                <li className="flex items-start gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-mint mt-2 shrink-0" />
                  <span>Monitor for 24–48 hours. If symptoms worsen or new warning signs appear, seek professional care.</span>
                </li>
              </ul>
            </div>

            {result.seeDoctor && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-900">
                <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Based on your responses, speaking with a qualified doctor is recommended for a proper evaluation.</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-surface-border">
              <Link to="/doctors" className="flex-1">
                <Button className="w-full" leftIcon={<Stethoscope className="w-4 h-4" />}>Consult a Doctor</Button>
              </Link>
              <Button variant="outline" onClick={startOver} leftIcon={<RotateCcw className="w-4 h-4" />}>Start Over</Button>
            </div>
          </Card>

          <div className="p-4 rounded-xl bg-white border border-surface-border text-xs text-ink-muted leading-relaxed flex items-start gap-2.5">
            <Info className="w-4 h-4 text-teal shrink-0 mt-0.5" />
            <span><span className="font-semibold text-ink">Limitations:</span> This guidance is generated from limited self-reported information and can be incomplete or inaccurate. It is not clinically validated and must not be used to self-treat or delay care.</span>
          </div>
        </div>
      )}
    </div>
  );
};
