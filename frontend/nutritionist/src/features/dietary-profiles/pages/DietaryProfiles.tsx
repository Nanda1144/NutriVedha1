import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ClipboardList, FilePlus2, Lock, Search, UserRound } from 'lucide-react';
import { Badge, Button, EmptyState } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import { bmiLabel, calcBmi } from '../../../services/nutritionistMockData';
import {
  AccessBadge,
  Avatar,
  DemoNotice,
  Field,
  PageHeader,
  SectionHeading,
} from '../../../components/NutritionistUI';

export const DietaryProfiles: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const patients = useNutritionistStore((state) => state.patients);
  const profiles = useNutritionistStore((state) => state.dietaryProfiles);

  const requested = searchParams.get('patient');
  const initialId = requested && patients.some((patient) => patient.id === requested) ? requested : patients[0]?.id ?? '';
  const [selectedId, setSelectedId] = useState(initialId);
  const [search, setSearch] = useState('');

  const filteredPatients = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return patients;
    return patients.filter(
      (patient) =>
        patient.name.toLowerCase().includes(query) ||
        patient.referenceId.toLowerCase().includes(query) ||
        patient.nutritionGoal.toLowerCase().includes(query)
    );
  }, [patients, search]);

  const patient = patients.find((item) => item.id === selectedId) ?? patients[0];
  const profile = profiles.find((item) => item.patientId === patient?.id);

  if (!patient || !profile) {
    return <EmptyState title="No dietary profile available" description="Assign a patient to review dietary information." />;
  }

  const bmi = calcBmi(profile.weightKg, profile.heightCm);
  const fullAccess = patient.accessLevel === 'Full access';

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Patient care"
        title="Dietary profile review"
        description="Personal, dietary and goal information that informs personalized nutrition planning."
        icon={<ClipboardList className="w-5 h-5" />}
        actions={
          <Button size="sm" leftIcon={<FilePlus2 className="w-4 h-4" />} onClick={() => navigate(`/diet-plans?patient=${patient.id}&new=1`)}>
            Create diet plan
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6">
        <aside className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search patients…"
              aria-label="Search patients for dietary profile"
              className="w-full rounded-md border border-surface-border bg-white pl-9 pr-3 py-2 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            />
          </div>
          {filteredPatients.length === 0 ? (
            <p className="text-xs text-ink-muted px-1">No patients match this search.</p>
          ) : (
            <ul className="earth-card p-2 max-h-[32rem] overflow-y-auto divide-y divide-surface-border">
              {filteredPatients.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    aria-pressed={item.id === patient.id}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2.5 text-left rounded-md cursor-pointer ${
                      item.id === patient.id ? 'bg-mint-soft/60' : 'hover:bg-surface-base'
                    }`}
                  >
                    <Avatar initials={item.initials} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-ink truncate">{item.name}</span>
                      <span className="block text-[10px] text-ink-muted truncate">{item.referenceId} · {item.nutritionGoal}</span>
                    </span>
                    <AccessBadge level={item.accessLevel} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <div className="space-y-6 min-w-0">
          <section className="earth-card p-5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <Avatar initials={patient.initials} size="lg" />
              <div className="flex-1 min-w-0">
                <h2 className="text-xl font-display font-semibold text-ink">{patient.name}</h2>
                <p className="text-xs text-ink-muted">{patient.referenceId} · {patient.age} yrs · {patient.gender} · {patient.dietaryPreference}</p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <Badge variant="olive">{patient.nutritionGoal}</Badge>
                  <AccessBadge level={patient.accessLevel} />
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => navigate(`/patients/${patient.id}`)}>Open patient</Button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-5 pt-4 border-t border-surface-border">
              <Field label="Height" value={`${profile.heightCm} cm`} />
              <Field label="Weight" value={`${profile.weightKg} kg`} />
              <Field label="BMI" value={`${bmi} · ${bmiLabel(bmi)}`} />
              <Field label="Activity" value={profile.activityLevel} />
            </div>
          </section>

          <section className="earth-card p-5">
            <SectionHeading title="Dietary information" subtitle="Preferences and restrictions for meal planning." />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
              <Field label="Food allergies" value={profile.allergies.join(', ') || 'None reported'} />
              <Field label="Food intolerances" value={profile.intolerances.join(', ') || 'None reported'} />
              <Field label="Food dislikes" value={profile.dislikes.join(', ') || 'None recorded'} />
              <Field label="Dietary restrictions" value={profile.restrictions.join(', ') || 'None recorded'} />
              <Field label="Preferred cuisines" value={profile.preferredCuisines.join(', ')} />
              <Field label="Daily water intake" value={`${profile.waterIntakeLitres} L`} />
              <Field
                label="Meal timings"
                value={`Breakfast ${profile.mealTimings.breakfast} · Lunch ${profile.mealTimings.lunch} · Dinner ${profile.mealTimings.dinner}`}
                className="sm:col-span-2"
              />
            </div>
          </section>

          <section className="earth-card p-5">
            <SectionHeading title="Nutrition goals" subtitle="Goals selected for this patient." />
            <div className="flex flex-wrap gap-1.5 mt-3">
              {profile.goals.map((goal) => (
                <Badge key={goal} variant="olive">{goal}</Badge>
              ))}
            </div>
          </section>

          <section className="earth-card p-5">
            <SectionHeading title="Health-related information" subtitle="Displayed only when authorized for nutrition planning." />
            {fullAccess ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
                <Field label="Existing health conditions" value={profile.healthConditions.join(', ') || 'None reported'} />
                <Field label="Clinician-provided restrictions" value={profile.clinicianRestrictions.join(' ') || 'None'} />
                <Field label="Nutritionist notes" value={profile.notes} className="sm:col-span-2" />
              </div>
            ) : (
              <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-dashed border-surface-border bg-surface-base/60 px-4 py-4">
                <Lock className="w-4 h-4 text-ink-muted shrink-0 mt-0.5" />
                <p className="text-xs text-ink-muted leading-relaxed">
                  Health conditions and clinician restrictions are hidden because this patient has{' '}
                  {patient.accessLevel.toLowerCase()}. The authorized dietary profile remains available for meal
                  planning.
                </p>
              </div>
            )}
          </section>

          <section className="earth-card p-5">
            <SectionHeading title="Profile summary" subtitle="A quick read for the consultation." />
            <p className="text-sm text-ink leading-relaxed mt-3">
              {patient.name} follows a {patient.dietaryPreference.toLowerCase()} pattern with a primary goal of{' '}
              {patient.nutritionGoal.toLowerCase()}. Current BMI is {bmi} ({bmiLabel(bmi)}), activity level is{' '}
              {profile.activityLevel.toLowerCase()}, and daily water intake is {profile.waterIntakeLitres} L.
              {profile.allergies.length > 0 && profile.allergies[0] !== 'None reported'
                ? ` Allergies to note: ${profile.allergies.join(', ')}.`
                : ' No food allergies are recorded.'}
              {profile.intolerances.length > 0 && profile.intolerances[0] !== 'None reported'
                ? ` Intolerances: ${profile.intolerances.join(', ')}.`
                : ''}{' '}
              Preferred cuisines include {profile.preferredCuisines.join(', ')}.
            </p>
            <div className="flex flex-wrap gap-2 mt-4">
              <Button size="sm" onClick={() => navigate(`/diet-plans?patient=${patient.id}&new=1`)}>Create diet plan</Button>
              <Button size="sm" variant="outline" onClick={() => navigate(`/nutrition-tracking?patient=${patient.id}`)}>View nutrition logs</Button>
              <Button size="sm" variant="ghost" leftIcon={<UserRound className="w-4 h-4" />} onClick={() => navigate(`/patients/${patient.id}`)}>Patient profile</Button>
            </div>
          </section>

          <DemoNotice compact>
            Dietary details are demonstration data. Access-limited fields are intentionally hidden to represent
            patient consent.
          </DemoNotice>
        </div>
      </div>
    </div>
  );
};
