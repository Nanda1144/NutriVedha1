import React, { useState } from 'react';
import {
  Dumbbell,
  Sparkles,
  Flame,
  CheckCircle2,
  Clock,
  TrendingUp,
  Plus,
  Play
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { Modal } from '@shared';
import { Input } from '@shared';
import { MOCK_WORKOUTS, MOCK_ASANAS } from '../services/mockData';
import { Workout, YogaAsana } from '../types';
import { useToastStore } from '@shared';

type Difficulty = 'All' | YogaAsana['difficulty'];

interface ActivityLog {
  id: string;
  title: string;
  durationMinutes: number;
  caloriesBurned: number;
  date: string;
}

export const FitnessYoga: React.FC = () => {
  const [workouts] = useState<Workout[]>(MOCK_WORKOUTS);
  const [asanas] = useState<YogaAsana[]>(MOCK_ASANAS);
  const [activeTab, setActiveTab] = useState<'workouts' | 'asanas'>('workouts');
  const [selectedAsana, setSelectedAsana] = useState<YogaAsana | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>('All');

  // Log Workout Modal State
  const [isLogOpen, setIsLogOpen] = useState(false);
  const [logTitle, setLogTitle] = useState('Morning Dinacharya Surya Flow');
  const [duration, setDuration] = useState('25');
  const [loggedStreak, setLoggedStreak] = useState(7);
  const [history, setHistory] = useState<ActivityLog[]>([
    { id: 'log-1', title: 'Pitta Cooling Flow', durationMinutes: 30, caloriesBurned: 95, date: 'Yesterday' },
    { id: 'log-2', title: 'Pranayama & Meditation', durationMinutes: 15, caloriesBurned: 30, date: '2 days ago' },
    { id: 'log-3', title: 'Vata Balancing Yoga', durationMinutes: 25, caloriesBurned: 80, date: '3 days ago' },
  ]);

  const pushToast = useToastStore((s) => s.push);

  const filteredAsanas = asanas.filter((a) => difficulty === 'All' || a.difficulty === difficulty);
  const weeklyCalories = history.reduce((sum, log) => sum + log.caloriesBurned, 0);
  const weeklyMinutes = history.reduce((sum, log) => sum + log.durationMinutes, 0);

  const openLogFor = (workout?: Workout) => {
    if (workout) {
      setLogTitle(workout.title);
      setDuration(String(workout.durationMinutes));
    }
    setIsLogOpen(true);
  };

  const handleLogSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Number(duration) || 0;
    const nextStreak = loggedStreak + 1;
    const matchedWorkout = workouts.find((w) => w.title === logTitle);
    const calories = matchedWorkout
      ? Math.round((matchedWorkout.caloriesBurnEstimate / Math.max(matchedWorkout.durationMinutes, 1)) * mins)
      : Math.round(mins * 4);

    setLoggedStreak(nextStreak);
    setHistory((prev) => [
      {
        id: `log_${Date.now()}`,
        title: logTitle,
        durationMinutes: mins,
        caloriesBurned: calories,
        date: 'Today',
      },
      ...prev,
    ]);
    setIsLogOpen(false);
    pushToast({
      variant: 'success',
      title: 'Session logged',
      message: `${logTitle} • ${mins} mins • ~${calories} kcal. Streak now ${nextStreak} days.`,
    });
  };

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      {/* Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs text-forest font-semibold mb-1">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Circadian Movement & Yoga Therapy</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold text-charcoal">Fitness, Prana & Yoga Regimens</h1>
          <p className="text-xs text-warm-brown mt-0.5">Gentle, restorative sequences engineered to balance bio-energetic doshas without triggering oxidative fatigue.</p>
        </div>

        <Button onClick={() => openLogFor()} leftIcon={<Plus className="w-4 h-4" />}>
          Log Activity
        </Button>
      </div>

      {/* Streak & Stats Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4 space-y-1 bg-white">
          <span className="text-[11px] font-semibold text-warm-brown">Daily Streak</span>
          <p className="text-2xl font-serif font-bold text-forest">{loggedStreak} Days Active</p>
          <span className="text-[10px] text-olive font-medium">Longest streak: 21 days</span>
        </Card>

        <Card className="p-4 space-y-1 bg-white">
          <span className="text-[11px] font-semibold text-warm-brown">Total Completed</span>
          <p className="text-2xl font-serif font-bold text-charcoal">42 Sessions</p>
          <span className="text-[10px] text-warm-brown">Vata-Pitta calibrated</span>
        </Card>

        <Card className="p-4 space-y-1 bg-white">
          <span className="text-[11px] font-semibold text-warm-brown">Est. Metabolic Agni Burn</span>
          <p className="text-2xl font-serif font-bold text-forest">{weeklyCalories} kcal</p>
          <span className="text-[10px] text-warm-brown">Across {weeklyMinutes} logged minutes</span>
        </Card>
      </div>

      {/* Toggle View */}
      <div className="flex border-b border-soft-beige gap-6 text-xs font-semibold">
        <button
          onClick={() => setActiveTab('workouts')}
          className={`pb-3 transition-colors ${activeTab === 'workouts' ? 'text-forest border-b-2 border-forest font-bold' : 'text-warm-brown'}`}
        >
          Curated Routines
        </button>
        <button
          onClick={() => setActiveTab('asanas')}
          className={`pb-3 transition-colors ${activeTab === 'asanas' ? 'text-forest border-b-2 border-forest font-bold' : 'text-warm-brown'}`}
        >
          Classical Yoga Asana Library
        </button>
      </div>

      {/* Workouts List */}
      {activeTab === 'workouts' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {workouts.map((w) => (
            <Card key={w.id} className="p-5 space-y-3 bg-white flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Badge variant="forest" size="sm">{w.category}</Badge>
                  <span className="text-[11px] text-warm-brown">{w.intensity} Intensity</span>
                </div>
                <h3 className="text-base font-serif font-semibold text-charcoal">{w.title}</h3>
                <p className="text-xs text-warm-brown">Target Goal: {w.targetGoal}</p>

                <div className="pt-2 text-xs text-warm-brown space-y-1">
                  <p className="font-semibold text-charcoal text-[11px]">Included Asanas:</p>
                  <p className="text-[11px] text-warm-brown line-clamp-1">{w.asanasIncluded.join(' • ')}</p>
                </div>
              </div>

              <div className="pt-3 border-t border-soft-beige flex items-center justify-between text-xs text-warm-brown">
                <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {w.durationMinutes} mins</span>
                <span className="flex items-center gap-1"><Flame className="w-3.5 h-3.5 text-forest" /> ~{w.caloriesBurnEstimate} kcal</span>
                <Button size="sm" onClick={() => openLogFor(w)} leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}>
                  Mark Done
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Asana Library List */}
      {activeTab === 'asanas' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(['All', 'Beginner', 'Intermediate', 'Advanced'] as Difficulty[]).map((level) => (
              <button
                key={level}
                onClick={() => setDifficulty(level)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  difficulty === level ? 'bg-forest text-ivory' : 'bg-cream text-charcoal hover:bg-soft-beige'
                }`}
              >
                {level === 'All' ? 'All Levels' : level}
              </button>
            ))}
            <span className="ml-auto text-[11px] text-warm-brown">{filteredAsanas.length} asanas</span>
          </div>

          {filteredAsanas.length === 0 ? (
            <Card className="p-8 text-center bg-white">
              <p className="text-sm font-semibold text-charcoal">No asanas at this level yet.</p>
              <p className="text-xs text-warm-brown mt-1">Try selecting a different difficulty filter.</p>
            </Card>
          ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredAsanas.map((a) => (
            <Card
              key={a.id}
              hoverable
              onClick={() => setSelectedAsana(a)}
              className="p-5 cursor-pointer bg-white space-y-3 flex flex-col justify-between"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Badge variant="sand" size="sm">{a.difficulty}</Badge>
                  <span className="text-xs text-warm-brown">{a.durationMinutes} mins</span>
                </div>
                <h3 className="text-base font-serif font-semibold text-charcoal">{a.sanskritName}</h3>
                <p className="text-xs text-olive font-medium">{a.englishName}</p>
                <p className="text-xs text-warm-brown line-clamp-2 leading-relaxed">{a.primaryBenefit}</p>
              </div>

              <div className="pt-2 border-t border-soft-beige flex justify-end">
                <span className="text-xs text-forest font-semibold">Inspect Steps →</span>
              </div>
            </Card>
          ))}
        </div>
          )}
        </div>
      )}

      {/* Activity History */}
      <div className="space-y-3">
        <h2 className="text-lg font-serif font-bold text-charcoal flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-teal" /> Recent Activity History
        </h2>
        <Card className="p-0 overflow-hidden bg-white">
          {history.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-semibold text-charcoal">No sessions logged yet.</p>
              <p className="text-xs text-warm-brown mt-1">Log your first movement session to start your streak.</p>
            </div>
          ) : (
            <ul className="divide-y divide-soft-beige">
              {history.map((log) => (
                <li key={log.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-lg bg-surface-highlight flex items-center justify-center shrink-0">
                      <Dumbbell className="w-[18px] h-[18px] text-teal" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-charcoal truncate">{log.title}</p>
                      <p className="text-[11px] text-warm-brown">{log.date} • {log.durationMinutes} mins</p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-forest shrink-0 flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5" /> {log.caloriesBurned} kcal
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Asana Details Modal */}
      {selectedAsana && (
        <Modal
          isOpen={!!selectedAsana}
          onClose={() => setSelectedAsana(null)}
          title={`${selectedAsana.sanskritName} (${selectedAsana.englishName})`}
          description={`Difficulty: ${selectedAsana.difficulty} • Duration: ${selectedAsana.durationMinutes} minutes`}
          maxWidth="lg"
        >
          <div className="space-y-4 text-xs text-charcoal">
            <img
              src={selectedAsana.imageUrl}
              alt={selectedAsana.englishName}
              className="w-full h-44 object-cover rounded-xl border border-soft-beige"
            />
            <p className="leading-relaxed">{selectedAsana.primaryBenefit}</p>
            <div className="space-y-2">
              <h4 className="font-bold text-forest uppercase tracking-wider text-[11px]">Execution Steps</h4>
              <ol className="space-y-1.5 list-decimal list-inside text-warm-brown">
                {selectedAsana.steps.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ol>
            </div>
            {selectedAsana.contraindications.length > 0 && (
              <div className="p-3 bg-state-error/10 border border-state-error/30 rounded-xl text-[#A9443D] space-y-1">
                <h5 className="font-bold text-[10px] uppercase tracking-wider">Contraindications / Caution</h5>
                <p>{selectedAsana.contraindications.join(', ')}</p>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Log Activity Modal */}
      <Modal isOpen={isLogOpen} onClose={() => setIsLogOpen(false)} title="Log Completed Health Movement">
        <form onSubmit={handleLogSubmit} className="space-y-4">
          <Input
            label="Workout / Routine Name"
            required
            value={logTitle}
            onChange={(e) => setLogTitle(e.target.value)}
          />
          <Input
            label="Duration (Minutes)"
            type="number"
            required
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />
          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setIsLogOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Log Session
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
