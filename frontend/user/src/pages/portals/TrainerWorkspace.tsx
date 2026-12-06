import React, { useState } from 'react';
import {
  Dumbbell,
  Users,
  Flame,
  Calendar,
  Clock,
  Play,
  TrendingUp
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { useToastStore } from '@shared';

export const TrainerWorkspace: React.FC = () => {
  const [activeSession, setActiveSession] = useState<number>(1);
  const pushToast = useToastStore((s) => s.push);

  const sessions = [
    {
      id: 1,
      title: 'Vata-Pacifying Morning Surya Namaskar',
      time: '06:30 AM – 07:30 AM',
      type: 'Circadian Grounding Flow',
      studentsEnrolled: 18,
      focus: 'Slow cadence, pelvic stability, warming breath (Ujjayi)',
      intensity: 'Moderate & Centering',
      targetDosha: 'Vata',
    },
    {
      id: 2,
      title: 'Pitta-Cooling Chandra Namaskar & Sheetali',
      time: '12:00 PM – 12:45 PM',
      type: 'Midday Heat Dissipation',
      studentsEnrolled: 12,
      focus: 'Lateral opening postures, cooling tongue breathing, Shavasana',
      intensity: 'Gentle & Restorative',
      targetDosha: 'Pitta',
    },
    {
      id: 3,
      title: 'Kapha-Stimulating Agnisara & Vinyasa',
      time: '05:30 PM – 06:30 PM',
      type: 'Metabolic Agni Boost',
      studentsEnrolled: 24,
      focus: 'Dynamic lunges, Kapalabhati kriyas, core activation',
      intensity: 'Vigorous',
      targetDosha: 'Kapha',
    },
  ];

  const students = [
    { id: 101, name: 'Pavan Verma', dosha: 'Pitta-Vata', streak: 7, consistency: '94%', currentGoal: 'Morning spinal decompression & Ujjayi flow' },
    { id: 102, name: 'Kavitha Ramachandran', dosha: 'Pitta', streak: 14, consistency: '98%', currentGoal: 'Noon cooling Chandra Namaskar to reduce stress' },
    { id: 103, name: 'Sunil Kulkarni', dosha: 'Vata', streak: 21, consistency: '100%', currentGoal: 'Grounding restorative flows & Nadi Shodhana' },
    { id: 104, name: 'Rajesh Nair', dosha: 'Kapha', streak: 5, consistency: '82%', currentGoal: 'Dynamic Agnisara and Surya Vinyasa speed' },
  ];

  const currentSession = sessions.find(s => s.id === activeSession) || sessions[0];

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Header Banner — Crisp Geometric Unslop Architecture */}
      <div className="bg-white rounded-sm p-6 border border-surface-border shadow-earth-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-sm bg-forest text-white flex items-center justify-center shadow-earth-sm">
            <Dumbbell className="w-5 h-5 text-mint-light" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-display font-semibold text-ink">Yoga & Dinacharya Movement Studio</h1>
              <span className="px-2 py-0.5 rounded-sm bg-surface-highlight text-forest text-[11px] font-semibold border border-mint/40">
                QCI Ayush Level-2 Certified
              </span>
            </div>
            <p className="text-xs text-ink-muted mt-0.5">
              Acharya Raghavendra • 54 Active Seekers • 3 Daily Circadian Movement Sessions
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            leftIcon={<Play className="w-3.5 h-3.5 text-mint-light" />}
            onClick={() =>
              pushToast({
                variant: 'success',
                title: 'Studio broadcast started',
                message: `${currentSession.title} is now live for ${currentSession.studentsEnrolled} students.`,
              })
            }
          >
            Broadcast Live Studio
          </Button>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left 5 Cols: Scheduled Sessions */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Today's Circadian Sessions</h2>
            <span className="text-[11px] text-teal font-medium">Nov 27, 2026</span>
          </div>

          <div className="space-y-2.5">
            {sessions.map((session) => {
              const isSelected = session.id === activeSession;
              return (
                <div
                  key={session.id}
                  onClick={() => setActiveSession(session.id)}
                  className={`p-4 rounded-sm border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-white border-forest shadow-earth-sm'
                      : 'bg-white border-surface-border hover:border-mint'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">{session.title}</p>
                      <p className="text-[11px] text-ink-muted">{session.type}</p>
                    </div>
                    <Badge variant={session.targetDosha === 'Vata' ? 'vata' : session.targetDosha === 'Pitta' ? 'pitta' : 'kapha'} size="sm">
                      {session.targetDosha}
                    </Badge>
                  </div>

                  <p className="text-xs text-ink-muted mt-2 leading-relaxed">
                    {session.focus}
                  </p>

                  <div className="mt-3 pt-2.5 border-t border-surface-border flex items-center justify-between text-[11px]">
                    <span className="text-ink-muted flex items-center gap-1">
                      <Clock className="w-3 h-3 text-teal" /> {session.time}
                    </span>
                    <span className="text-forest font-semibold flex items-center gap-1">
                      <Users className="w-3 h-3 text-teal" /> {session.studentsEnrolled} Students
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right 7 Cols: Student Roster & Adherence Matrix */}
        <div className="lg:col-span-7 space-y-6">
          <Card className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-surface-border">
              <div>
                <h3 className="text-base font-display font-semibold text-ink">Active Student Roster & Circadian Streaks</h3>
                <p className="text-xs text-ink-muted">Tracking individual doshic adherence to prescribed movement</p>
              </div>
              <span className="text-xs text-teal font-semibold flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5" /> 93% Weekly Compliance
              </span>
            </div>

            <div className="divide-y divide-surface-border">
              {students.map((st) => (
                <div key={st.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-ink">{st.name}</p>
                      <Badge variant="neutral" size="sm">{st.dosha}</Badge>
                    </div>
                    <p className="text-xs text-ink-muted leading-relaxed">
                      Prescribed Goal: {st.currentGoal}
                    </p>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="text-right">
                      <div className="flex items-center gap-1 text-forest font-bold text-xs">
                        <Flame className="w-3.5 h-3.5 text-amber-600 fill-amber-600" />
                        <span>{st.streak} Day Streak</span>
                      </div>
                      <span className="text-[10px] text-ink-muted">{st.consistency} on-time logs</span>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        pushToast({
                          variant: 'success',
                          title: 'Routine logged',
                          message: `${st.name}'s ${currentSession.targetDosha}-balancing routine was recorded for today.`,
                        })
                      }
                      className="px-2.5 py-1 text-xs font-medium text-teal hover:bg-surface-base rounded-sm border border-surface-border transition-colors cursor-pointer"
                    >
                      Log Routine
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Dinacharya Asana Routine Blueprint */}
          <Card className="space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-surface-border">
              <span className="text-xs font-semibold uppercase tracking-wider text-ink">Selected Routine Architecture</span>
              <span className="text-xs text-forest font-semibold">{currentSession.title}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 bg-surface-base rounded-sm border border-surface-border space-y-1">
                <span className="text-[10px] font-semibold text-teal uppercase block">Warmup (10m)</span>
                <p className="font-semibold text-ink">Sukshma Vyayama</p>
                <p className="text-ink-muted text-[11px]">Gentle joint rotations with synchronized deep inhalation.</p>
              </div>

              <div className="p-3 bg-surface-highlight/50 rounded-sm border border-mint/40 space-y-1">
                <span className="text-[10px] font-semibold text-forest uppercase block">Peak Flow (35m)</span>
                <p className="font-semibold text-ink">Surya & Trikonasana</p>
                <p className="text-ink-muted text-[11px]">12 cadenced rounds focusing on solar plexus warming.</p>
              </div>

              <div className="p-3 bg-surface-base rounded-sm border border-surface-border space-y-1">
                <span className="text-[10px] font-semibold text-teal uppercase block">Integration (15m)</span>
                <p className="font-semibold text-ink">Nadi Shodhana & Yoga Nidra</p>
                <p className="text-ink-muted text-[11px]">Alternate nostril breathing with psychic body scan.</p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
