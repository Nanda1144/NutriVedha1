import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, ArrowLeft, ArrowRight, HeartPulse, Leaf, Ruler, Scale } from 'lucide-react';
import { Card } from '@shared';
import { Input } from '@shared';
import { Select } from '@shared';
import { Button } from '@shared';
import { StepHeader } from './ProfileSetup';
import { useToastStore } from '@shared';
import { userService } from '../services/userService';
import { UserProfile, UserPreferences } from '../types';

const DIETARY = [
  { value: 'Vegetarian', label: 'Vegetarian' },
  { value: 'Vegan', label: 'Vegan' },
  { value: 'Sattvic', label: 'Sattvic (no onion/garlic)' },
  { value: 'Non-Vegetarian', label: 'Non-Vegetarian' },
  { value: 'Ayurvedic-Balanced', label: 'Ayurvedic Balanced' },
];

const GOALS = [
  { value: 'Weight Balance', label: 'Weight Balance' },
  { value: 'Digestive Health', label: 'Digestive Health' },
  { value: 'Stress Relief', label: 'Stress Relief' },
  { value: 'Better Sleep', label: 'Better Sleep' },
  { value: 'Strength & Posture', label: 'Strength & Posture' },
  { value: 'General Wellness', label: 'General Wellness' },
];

const CONDITIONS = ['Diabetes', 'Hypertension', 'Thyroid', 'PCOS', 'Asthma', 'High Cholesterol', 'None'];
const ALLERGY_SUGGESTIONS = ['Peanuts', 'Lactose', 'Gluten', 'Soy', 'Shellfish', 'None'];

export const HealthProfileSetup: React.FC = () => {
  const navigate = useNavigate();
  const pushToast = useToastStore((s) => s.push);

  const [form, setForm] = useState({
    heightCm: 172,
    weightKg: 70,
    dateOfBirth: '1996-01-01',
    gender: 'male',
    dietaryPreference: 'Ayurvedic-Balanced',
    fitnessGoal: 'General Wellness',
    allergies: '',
    conditions: [] as string[],
  });
  const [isSaving, setIsSaving] = useState(false);

  const bmi = form.heightCm > 0 ? +(form.weightKg / Math.pow(form.heightCm / 100, 2)).toFixed(1) : 0;
  const bmiLabel = bmi === 0 ? '—' : bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy range' : bmi < 30 ? 'Overweight' : 'Obese';

  const toggleCondition = (c: string) => {
    setForm((prev) => ({
      ...prev,
      conditions: prev.conditions.includes(c)
        ? prev.conditions.filter((x) => x !== c)
        : c === 'None'
        ? ['None']
        : [...prev.conditions.filter((x) => x !== 'None'), c],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    const allergies = form.allergies.split(',').map((a) => a.trim()).filter(Boolean);
    const conditions = form.conditions.filter((c) => c !== 'None');
    await new Promise((r) => setTimeout(r, 600));
    localStorage.setItem(
      'nv_health_profile',
      JSON.stringify({
        ...form,
        allergies,
        bmi,
        updatedAt: new Date().toISOString(),
      })
    );
    await userService.updateProfile({
      gender: form.gender as UserProfile['gender'],
      dateOfBirth: form.dateOfBirth,
      heightCm: form.heightCm,
      weightKg: form.weightKg,
    });
    await userService.updatePreferences({
      dietaryPreference: form.dietaryPreference as UserPreferences['dietaryPreference'],
      allergies,
      chronicConditions: conditions,
      healthGoals: form.fitnessGoal ? [form.fitnessGoal] : [],
    });
    setIsSaving(false);
    pushToast({ variant: 'success', title: 'Health profile created', message: 'Your personalised dashboard is ready.' });
    navigate('/dashboard');
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-3xl space-y-6">
        <StepHeader current={2} />
        <div className="text-center space-y-2">
          <h1 className="text-2xl font-display font-semibold text-ink">Your health profile</h1>
          <p className="text-sm text-ink-muted">Used to tailor nutrition, fitness and clinical recommendations.</p>
        </div>

        <Card className="p-6 sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-6">
            <section className="space-y-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Body measurements</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Input
                  label="Height (cm)"
                  type="number"
                  min={80}
                  max={250}
                  value={form.heightCm}
                  onChange={(e) => setForm({ ...form, heightCm: Number(e.target.value) })}
                  leftIcon={<Ruler className="w-4 h-4" />}
                />
                <Input
                  label="Weight (kg)"
                  type="number"
                  min={20}
                  max={300}
                  value={form.weightKg}
                  onChange={(e) => setForm({ ...form, weightKg: Number(e.target.value) })}
                  leftIcon={<Scale className="w-4 h-4" />}
                />
                <Input
                  label="Date of Birth"
                  type="date"
                  value={form.dateOfBirth}
                  onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                />
                <Select
                  label="Gender"
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value })}
                  options={[
                    { value: 'male', label: 'Male' },
                    { value: 'female', label: 'Female' },
                    { value: 'other', label: 'Other' },
                  ]}
                />
              </div>
              <div className="flex items-center gap-2 text-xs text-ink-muted">
                <Activity className="w-3.5 h-3.5 text-teal" />
                <span>
                  Body Mass Index: <span className="font-semibold text-ink">{bmi || '—'}</span>
                  {bmi > 0 && <span className="text-teal"> · {bmiLabel}</span>}
                </span>
              </div>
            </section>

            <section className="space-y-4 pt-4 border-t border-surface-border">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Nutrition &amp; goals</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select
                  label="Dietary Preference"
                  value={form.dietaryPreference}
                  onChange={(e) => setForm({ ...form, dietaryPreference: e.target.value })}
                  options={DIETARY}
                />
                <Select
                  label="Primary Fitness Goal"
                  value={form.fitnessGoal}
                  onChange={(e) => setForm({ ...form, fitnessGoal: e.target.value })}
                  options={GOALS}
                />
              </div>
              <Input
                label="Food Allergies"
                value={form.allergies}
                onChange={(e) => setForm({ ...form, allergies: e.target.value })}
                placeholder="e.g. Peanuts, Lactose"
                helperText="Separate multiple allergies with commas."
                leftIcon={<Leaf className="w-4 h-4" />}
              />
              <div className="flex flex-wrap gap-1.5">
                {ALLERGY_SUGGESTIONS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        allergies: prev.allergies.toLowerCase().includes(a.toLowerCase())
                          ? prev.allergies
                          : prev.allergies
                          ? `${prev.allergies}, ${a}`
                          : a,
                      }))
                    }
                    className="px-2.5 py-1 rounded-full bg-surface-highlight border border-surface-border text-[11px] text-forest hover:border-mint transition-colors"
                  >
                    + {a}
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-3 pt-4 border-t border-surface-border">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Existing health conditions</h2>
              <div className="flex flex-wrap gap-2">
                {CONDITIONS.map((c) => {
                  const active = form.conditions.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => toggleCondition(c)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                        active
                          ? 'bg-forest text-white border-forest'
                          : 'bg-white text-ink border-surface-border hover:border-mint'
                      }`}
                    >
                      {active ? '✓ ' : ''}{c}
                    </button>
                  );
                })}
              </div>
              <div className="p-3 rounded-lg bg-surface-highlight border border-surface-border text-[11px] text-ink-muted flex items-start gap-2">
                <HeartPulse className="w-4 h-4 text-teal shrink-0 mt-0.5" />
                <span>This information is stored locally for this demo. In production it will be encrypted and visible only to you and your care team.</span>
              </div>
            </section>

            <div className="pt-2 flex flex-col sm:flex-row justify-between gap-3 border-t border-surface-border">
              <Button type="button" variant="ghost" size="md" onClick={() => navigate('/profile-setup')} leftIcon={<ArrowLeft className="w-4 h-4" />}>
                Back
              </Button>
              <Button type="submit" size="md" isLoading={isSaving} rightIcon={<ArrowRight className="w-4 h-4" />}>
                Finish &amp; Go to Dashboard
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
};
