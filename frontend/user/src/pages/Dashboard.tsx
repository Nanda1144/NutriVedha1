import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Bell,
  BrainCircuit,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock,
  Dumbbell,
  FileText,
  Flame,
  HeartPulse,
  Leaf,
  Package,
  Sparkles,
  Stethoscope,
  UtensilsCrossed,
  Video,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { useAuthStore } from '../store/useAuthStore';
import { useNotificationStore } from '../store/useNotificationStore';
import { useToastStore } from '@shared';
import { MOCK_DIET_PLAN, MOCK_ORDERS, MOCK_REPORTS, MOCK_USER_PROFILE } from '../services/mockData';
import { userService } from '../services/userService';
import { medicalService } from '../services/medicalService';
import { MedicalReport, UserProfile } from '../types';

const TARGETS = { calories: 2000, protein: 120, carbs: 250, fat: 60 };

const RECENT_FITNESS = [
  { title: 'Morning Dinacharya Flow', minutes: 25, kcal: 140, date: 'Today' },
  { title: 'Pitta Cooling Chandra Flow', minutes: 35, kcal: 190, date: 'Yesterday' },
  { title: 'Surya Namaskar · 12 cycles', minutes: 20, kcal: 120, date: '2 days ago' },
];

const WELLNESS = [
  { to: '/ai-health/symptoms', icon: BrainCircuit, title: 'Check symptoms with AI', text: 'Guided assessment in under 2 minutes.' },
  { to: '/nutrition/recipes', icon: UtensilsCrossed, title: 'Try a new recipe', text: 'Use what is already in your kitchen.' },
  { to: '/fitness', icon: Dumbbell, title: 'Move for 20 minutes', text: 'Beginner-friendly yoga and mobility.' },
  { to: '/doctors', icon: Stethoscope, title: 'Talk to a doctor', text: 'Verified practitioners available today.' },
];

const INITIAL_ROUTINE = [
  { id: 1, time: '06:30', title: 'Warm water & breathing', done: true },
  { id: 2, time: '07:30', title: '20-minute yoga flow', done: true },
  { id: 3, time: '12:45', title: 'Balanced lunch', done: false },
  { id: 4, time: '19:30', title: 'Light dinner & wind-down', done: false },
];

export const Dashboard: React.FC = () => {
  const { user } = useAuthStore();
  const { notifications, unreadCount } = useNotificationStore();
  const pushToast = useToastStore((s) => s.push);

  const [routine, setRoutine] = useState(INITIAL_ROUTINE);
  const [profile, setProfile] = useState<UserProfile>(MOCK_USER_PROFILE);
  const [reports, setReports] = useState<MedicalReport[]>(MOCK_REPORTS);

  useEffect(() => {
    let active = true;
    Promise.all([userService.getProfile(), medicalService.getReports()])
      .then(([loadedProfile, loadedReports]) => {
        if (active) {
          setProfile(loadedProfile);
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

  const day = MOCK_DIET_PLAN.weeklyPlan[0];
  const nutrition = useMemo(() => {
    const calories = day.meals.reduce((sum, m) => sum + m.calories, 0);
    return {
      calories,
      protein: Math.round((calories * 0.18) / 4),
      carbs: Math.round((calories * 0.55) / 4),
      fat: Math.round((calories * 0.30) / 9),
    };
  }, [day]);

  const bmi = profile.heightCm && profile.weightKg ? +(profile.weightKg / Math.pow(profile.heightCm / 100, 2)).toFixed(1) : 0;
  const fields = [profile.dateOfBirth, profile.gender, profile.heightCm, profile.weightKg, profile.primaryDosha, profile.bloodGroup];
  const completion = Math.round((fields.filter(Boolean).length / fields.length) * 100);

  const routineDone = routine.filter((r) => r.done).length;
  const routinePercent = Math.round((routineDone / routine.length) * 100);
  const recentOrder = MOCK_ORDERS[0];
  const upcoming = { doctor: 'Dr. Ananya Sharma', specialization: 'Kaya Chikitsa', date: 'Tomorrow', time: '11:00 AM', mode: 'Video Consultation' };
  const weeklyFitnessKcal = RECENT_FITNESS.reduce((s, f) => s + f.kcal, 0);
  const weeklyFitnessMinutes = RECENT_FITNESS.reduce((s, f) => s + f.minutes, 0);

  const toggleRoutine = (id: number) => {
    setRoutine((prev) => prev.map((r) => (r.id === id ? { ...r, done: !r.done } : r)));
  };

  const progress = (value: number, target: number) => Math.min(100, Math.round((value / target) * 100));

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Welcome */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="bg-white rounded-xl border border-surface-border shadow-earth-sm p-5 sm:p-7"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-highlight text-forest text-[11px] font-semibold">
              <Leaf className="w-3.5 h-3.5 text-teal" />
              <span>{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-display font-semibold text-ink">
              Welcome back, {user?.fullName?.split(' ')[0] || 'there'}
            </h1>
            <p className="text-sm text-ink-muted leading-relaxed">
              Here is your health snapshot for today. You have {unreadCount > 0 ? `${unreadCount} new notification${unreadCount > 1 ? 's' : ''}` : 'no new notifications'} and {routine.length - routineDone} activities left in your daily routine.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/ai-health/symptoms"><Button size="md" leftIcon={<BrainCircuit className="w-4 h-4" />}>Start AI Check</Button></Link>
            <Link to="/appointments"><Button size="md" variant="outline" leftIcon={<CalendarDays className="w-4 h-4" />}>Appointments</Button></Link>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-surface-border grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Health profile', value: `${completion}%`, note: 'Complete' },
            { label: 'BMI', value: `${bmi}`, note: bmi < 25 ? 'Healthy range' : 'Review' },
            { label: 'Daily routine', value: `${routinePercent}%`, note: `${routineDone}/${routine.length} done` },
            { label: 'Weekly activity', value: `${weeklyFitnessKcal}`, note: `kcal · ${weeklyFitnessMinutes} min` },
          ].map((s) => (
            <div key={s.label} className="p-3 rounded-lg bg-surface-base border border-surface-border">
              <p className="text-[10px] uppercase tracking-wide text-ink-muted">{s.label}</p>
              <p className="text-base font-semibold text-ink">{s.value}</p>
              <p className="text-[10px] text-teal">{s.note}</p>
            </div>
          ))}
        </div>
      </motion.div>

      {/* Health overview + appointment + profile completion */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-surface-border">
            <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><HeartPulse className="w-4 h-4 text-teal" /> Health overview</p>
            <Link to="/health" className="text-xs text-teal hover:underline">Details</Link>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-ink">{profile.primaryDosha}-{profile.secondaryDosha} constitution</p>
              <p className="text-[11px] text-ink-muted">Blood group {profile.bloodGroup} · {profile.heightCm} cm · {profile.weightKg} kg</p>
            </div>
            <Badge variant="success" size="sm">Stable</Badge>
          </div>
          <div className="space-y-2">
            {[
              { label: 'Energy & vitality', value: 78 },
              { label: 'Digestion', value: 64 },
              { label: 'Sleep quality', value: 58 },
            ].map((m) => (
              <div key={m.label} className="space-y-1">
                <div className="flex justify-between text-[11px]"><span className="text-ink-muted">{m.label}</span><span className="text-ink font-medium">{m.value}%</span></div>
                <div className="h-1.5 rounded-full bg-surface-border overflow-hidden"><div className="h-full bg-mint rounded-full" style={{ width: `${m.value}%` }} /></div>
              </div>
            ))}
          </div>
          <Link to="/health/history"><Button variant="ghost" size="sm" className="w-full text-xs" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>View health history</Button></Link>
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-surface-border">
            <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><CalendarDays className="w-4 h-4 text-teal" /> Upcoming appointment</p>
            <Link to="/appointments" className="text-xs text-teal hover:underline">All</Link>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-surface-highlight flex items-center justify-center"><Stethoscope className="w-5 h-5 text-teal" /></div>
            <div>
              <p className="text-sm font-semibold text-ink">{upcoming.doctor}</p>
              <p className="text-[11px] text-ink-muted">{upcoming.specialization}</p>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-surface-base border border-surface-border text-xs space-y-1.5">
            <div className="flex items-center gap-1.5 text-ink"><Clock className="w-3.5 h-3.5 text-teal" /> {upcoming.date} at {upcoming.time}</div>
            <div className="flex items-center gap-1.5 text-ink-muted"><Video className="w-3.5 h-3.5 text-teal" /> {upcoming.mode}</div>
          </div>
          <Link to="/appointments"><Button size="sm" className="w-full" rightIcon={<ChevronRight className="w-3.5 h-3.5" />}>Manage appointment</Button></Link>
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-surface-border">
            <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><Sparkles className="w-4 h-4 text-teal" /> Profile completion</p>
            <span className="text-sm font-bold text-forest">{completion}%</span>
          </div>
          <div className="h-2 rounded-full bg-surface-border overflow-hidden"><div className="h-full bg-forest rounded-full" style={{ width: `${completion}%` }} /></div>
          <p className="text-xs text-ink-muted leading-relaxed">Adding your allergies and medical history improves the accuracy of your nutrition and AI guidance.</p>
          <div className="space-y-1.5 text-[11px] text-ink-muted">
            <p className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-state-success" /> Basic details complete</p>
            <p className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-state-success" /> Vitals recorded</p>
            <p className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-full border border-surface-border" /> Allergies & conditions</p>
          </div>
          <Link to="/profile"><Button size="sm" variant="outline" className="w-full">Complete profile</Button></Link>
        </Card>
      </div>

      {/* Nutrition + routine */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-surface-border">
            <div>
              <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><UtensilsCrossed className="w-4 h-4 text-teal" /> Today's diet plan</p>
              <p className="text-[11px] text-ink-muted">{day.dayName} · {day.meals.length} meals · {MOCK_DIET_PLAN.targetDosha} balancing</p>
            </div>
            <Link to="/nutrition/planner" className="text-xs text-teal hover:underline">Full plan</Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {day.meals.map((meal) => (
              <div key={meal.id} className="p-3 rounded-lg bg-surface-base border border-surface-border">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-teal">{meal.timeSlot}</span>
                  <span className="text-[10px] text-ink-muted flex items-center gap-1"><Flame className="w-3 h-3 text-teal" /> {meal.calories}</span>
                </div>
                <p className="text-xs font-semibold text-ink mt-1">{meal.name}</p>
                <p className="text-[10px] text-ink-muted mt-0.5 line-clamp-2">{meal.description}</p>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-surface-border space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-ink">Daily nutrition</span>
              <span className="text-ink-muted">{nutrition.calories} / {TARGETS.calories} kcal</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Protein', value: nutrition.protein, target: TARGETS.protein },
                { label: 'Carbs', value: nutrition.carbs, target: TARGETS.carbs },
                { label: 'Fat', value: nutrition.fat, target: TARGETS.fat },
              ].map((m) => (
                <div key={m.label} className="p-2 rounded-lg bg-surface-base border border-surface-border">
                  <div className="flex justify-between text-[10px] text-ink-muted"><span>{m.label}</span><span>{m.value}g</span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-surface-border overflow-hidden"><div className="h-full bg-mint rounded-full" style={{ width: `${progress(m.value, m.target)}%` }} /></div>
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-surface-border">
            <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><Activity className="w-4 h-4 text-teal" /> Daily routine</p>
            <span className="text-xs text-ink-muted">{routineDone}/{routine.length}</span>
          </div>
          <div className="space-y-2">
            {routine.map((r) => (
              <button
                key={r.id}
                onClick={() => toggleRoutine(r.id)}
                className={`w-full flex items-center gap-2.5 p-2.5 rounded-lg border text-left transition-colors ${
                  r.done ? 'bg-surface-base border-surface-border' : 'bg-white border-surface-border hover:border-mint'
                }`}
              >
                <CheckCircle2 className={`w-4 h-4 shrink-0 ${r.done ? 'text-state-success' : 'text-surface-border'}`} />
                <div className="flex-1 min-w-0">
                  <p className={`text-xs font-medium ${r.done ? 'line-through text-ink-muted' : 'text-ink'}`}>{r.title}</p>
                </div>
                <span className="text-[10px] text-ink-muted">{r.time}</span>
              </button>
            ))}
          </div>
          <Link to="/fitness"><Button variant="ghost" size="sm" className="w-full text-xs" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>Open fitness plan</Button></Link>
        </Card>
      </div>

      {/* Fitness summary + reports + order */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-surface-border">
            <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><Dumbbell className="w-4 h-4 text-teal" /> Fitness activity</p>
            <Link to="/fitness" className="text-xs text-teal hover:underline">Open</Link>
          </div>
          {RECENT_FITNESS.map((f) => (
            <div key={f.title} className="flex items-center justify-between gap-2 py-1.5 border-b border-surface-border last:border-0">
              <div className="min-w-0">
                <p className="text-xs font-medium text-ink truncate">{f.title}</p>
                <p className="text-[10px] text-ink-muted">{f.date} · {f.minutes} min</p>
              </div>
              <span className="text-[10px] font-semibold text-teal shrink-0">{f.kcal} kcal</span>
            </div>
          ))}
          <div className="p-2.5 rounded-lg bg-surface-highlight border border-surface-border text-[11px] text-ink-muted flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-teal" /> {weeklyFitnessKcal} kcal burned across recent sessions.
          </div>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-surface-border">
            <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><FileText className="w-4 h-4 text-teal" /> Recent reports</p>
            <Link to="/health/reports" className="text-xs text-teal hover:underline">All</Link>
          </div>
          {reports.length === 0 && <p className="text-xs text-ink-muted py-6 text-center">No reports uploaded yet.</p>}
          {reports.map((r) => (
            <Link key={r.id} to="/health/reports" className="flex items-center gap-2.5 py-1.5 border-b border-surface-border last:border-0 hover:bg-surface-base rounded-md px-1 transition-colors">
              <div className="w-7 h-7 rounded-md bg-surface-highlight flex items-center justify-center shrink-0"><FileText className="w-3.5 h-3.5 text-teal" /></div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-ink truncate">{r.reportTitle}</p>
                <p className="text-[10px] text-ink-muted">{r.dateUploaded}</p>
              </div>
            </Link>
          ))}
          <Link to="/health/reports"><Button variant="outline" size="sm" className="w-full">Upload report</Button></Link>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-surface-border">
            <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><Package className="w-4 h-4 text-teal" /> Recent order</p>
            <Link to="/orders" className="text-xs text-teal hover:underline">All</Link>
          </div>
          {recentOrder && (
            <>
              <div className="flex items-center gap-2.5">
                <img src={recentOrder.items[0].productImage} alt="" className="w-10 h-10 rounded-lg object-cover" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink truncate">{recentOrder.items[0].productTitle}</p>
                  <p className="text-[10px] text-ink-muted">Order #{recentOrder.orderNumber}</p>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <Badge variant="success" size="sm">{recentOrder.orderStatus}</Badge>
                <span className="font-semibold text-forest">₹{recentOrder.finalAmountINR}</span>
              </div>
              <Link to={`/orders/${recentOrder.id}/track`}><Button size="sm" variant="outline" className="w-full">Track delivery</Button></Link>
            </>
          )}
        </Card>
      </div>

      {/* AI shortcut + wellness */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {WELLNESS.map((w) => (
            <Link key={w.to} to={w.to}>
              <Card hoverable className="h-full flex flex-col justify-between">
                <div className="space-y-2.5">
                  <div className="w-9 h-9 rounded-lg bg-surface-highlight flex items-center justify-center"><w.icon className="w-[18px] h-[18px] text-teal" /></div>
                  <p className="text-sm font-semibold text-ink">{w.title}</p>
                  <p className="text-xs text-ink-muted">{w.text}</p>
                </div>
                <span className="mt-3 text-xs font-semibold text-teal inline-flex items-center gap-1">Open <ArrowRight className="w-3.5 h-3.5" /></span>
              </Card>
            </Link>
          ))}
        </div>

        <Card className="space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-surface-border">
            <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><Bell className="w-4 h-4 text-teal" /> Notifications</p>
            <Link to="/notifications" className="text-xs text-teal hover:underline">All</Link>
          </div>
          {(notifications.length > 0 ? notifications : []).slice(0, 3).map((n) => (
            <Link key={n.id} to={n.linkRoute || '/notifications'} className="block p-2.5 rounded-lg hover:bg-surface-base transition-colors">
              <div className="flex items-center gap-2">
                <span className={`w-1.5 h-1.5 rounded-full ${n.isRead ? 'bg-surface-border' : 'bg-teal'}`} />
                <p className="text-xs font-semibold text-ink truncate">{n.title}</p>
              </div>
              <p className="text-[10px] text-ink-muted line-clamp-2 mt-0.5">{n.message}</p>
            </Link>
          ))}
          {notifications.length === 0 && (
            <p className="text-xs text-ink-muted py-6 text-center">No notifications yet.</p>
          )}
          <Link to="/notifications"><Button variant="ghost" size="sm" className="w-full text-xs">View all notifications</Button></Link>
        </Card>
      </div>
    </div>
  );
};
