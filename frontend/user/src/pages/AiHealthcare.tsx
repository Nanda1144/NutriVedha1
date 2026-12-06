import React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BotMessageSquare,
  BrainCircuit,
  HandMetal,
  Image as ImageIcon,
  ShieldCheck,
  Sparkles,
  Clock,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { ModuleTabs } from '../components/navigation/ModuleTabs';

const TABS = [
  { label: 'Overview', to: '/ai-health' },
  { label: 'Symptom Assessment', to: '/ai-health/symptoms' },
  { label: 'Image Screening', to: '/ai-health/screening' },
  { label: 'Health Assistant', to: '/ai-health/assistant' },
  { label: 'Sign Language', to: '/sign-ai' },
];

const tools = [
  {
    to: '/ai-health/symptoms',
    icon: Activity,
    title: 'AI Symptom Assessment',
    description: 'Answer a guided set of questions about how you feel and receive preliminary wellness guidance.',
    cta: 'Start assessment',
  },
  {
    to: '/ai-health/screening',
    icon: ImageIcon,
    title: 'AI Image Screening',
    description: 'Upload a photo of a skin or visible concern for an educational screening summary.',
    cta: 'Upload image',
  },
  {
    to: '/ai-health/assistant',
    icon: BotMessageSquare,
    title: 'AI Health Assistant',
    description: 'Chat with a wellness assistant about nutrition, habits, sleep and general health questions.',
    cta: 'Open chat',
  },
  {
    to: '/sign-ai',
    icon: HandMetal,
    title: 'Sign Language AI',
    description: 'Translate Indian Sign Language gestures into text and spoken audio for accessible consultations.',
    cta: 'Open translator',
  },
];

export const AiHealthcare: React.FC = () => {
  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div>
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal mb-1">
          <BrainCircuit className="w-3.5 h-3.5" />
          <span>AI Healthcare</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-display font-semibold text-ink">AI-assisted health guidance</h1>
        <p className="text-sm text-ink-muted mt-1 max-w-2xl">
          Explore preliminary insights, understand your symptoms better and get help deciding when to see a professional.
        </p>
      </div>

      <ModuleTabs tabs={TABS} />

      <div className="p-4 rounded-xl bg-surface-highlight border border-mint/40 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-teal shrink-0 mt-0.5" />
        <div className="text-xs text-ink-muted leading-relaxed">
          <span className="font-semibold text-ink">Important:</span> NutriVedha AI is an educational and preventive wellness tool. It does not diagnose disease, prescribe medication or replace a qualified healthcare professional. For chest pain, breathing difficulty, severe bleeding or other emergencies, seek immediate in-person care.
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {tools.map((tool) => (
          <Card key={tool.to} hoverable className="flex flex-col justify-between">
            <div className="space-y-3">
              <div className="w-10 h-10 rounded-lg bg-surface-highlight flex items-center justify-center">
                <tool.icon className="w-5 h-5 text-teal" />
              </div>
              <h2 className="text-base font-semibold text-ink">{tool.title}</h2>
              <p className="text-xs text-ink-muted leading-relaxed">{tool.description}</p>
            </div>
            <Link to={tool.to} className="mt-4">
              <Button variant="outline" size="sm" className="w-full" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                {tool.cta}
              </Button>
            </Link>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-surface-border">
            <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><Sparkles className="w-4 h-4 text-teal" /> Recent AI Activity</p>
            <Link to="/health/history" className="text-xs text-teal font-medium hover:underline">View history</Link>
          </div>
          {[
            { title: 'Symptom assessment · Skin redness', date: '04 Sep 2026', tag: 'Mild', variant: 'success' as const },
            { title: 'Image screening · Forearm rash', date: '18 Aug 2026', tag: 'Consult recommended', variant: 'warning' as const },
            { title: 'Symptom assessment · Fatigue & sleep', date: '30 Jul 2026', tag: 'Routine', variant: 'neutral' as const },
          ].map((item) => (
            <div key={item.title} className="flex items-center justify-between gap-3 p-2.5 rounded-lg hover:bg-surface-base transition-colors">
              <div className="flex items-center gap-2.5 min-w-0">
                <Clock className="w-3.5 h-3.5 text-teal shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink truncate">{item.title}</p>
                  <p className="text-[11px] text-ink-muted">{item.date}</p>
                </div>
              </div>
              <Badge variant={item.variant} size="sm">{item.tag}</Badge>
            </div>
          ))}
        </Card>

        <Card className="space-y-3">
          <p className="text-sm font-semibold text-ink">When to see a doctor</p>
          <ul className="space-y-2 text-xs text-ink-muted">
            {['Symptoms lasting more than 2 weeks', 'Sudden or severe pain', 'High fever that will not settle', 'Any emergency warning signs'].map((t) => (
              <li key={t} className="flex items-start gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-mint mt-1.5 shrink-0" />
                <span>{t}</span>
              </li>
            ))}
          </ul>
          <Link to="/doctors"><Button size="sm" className="w-full">Find a Doctor</Button></Link>
        </Card>
      </div>
    </div>
  );
};
