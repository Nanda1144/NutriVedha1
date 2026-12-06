import React, { useEffect, useMemo, useState } from 'react';
import { Button, Input, Modal, Select, useToastStore } from '@shared';
import { useFitnessStore } from '../store/useFitnessStore';
import { SESSION_TYPES, dateWithOffset } from '../services/fitnessMockData';
import type { FitnessMember, FitnessSession, FitnessTrainer, SessionStatus, SessionType } from '../types';

interface SessionFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  session?: FitnessSession | null;
  members: FitnessMember[];
  trainers: FitnessTrainer[];
  defaultTrainerId?: string;
  lockTrainer?: boolean;
}

interface FormState {
  title: string;
  type: SessionType;
  memberId: string;
  trainerId: string;
  date: string;
  startTime: string;
  durationMinutes: string;
  location: string;
  status: SessionStatus;
  notes: string;
}

const emptyForm = (trainerId: string): FormState => ({
  title: '',
  type: 'Workout',
  memberId: '',
  trainerId,
  date: dateWithOffset(0),
  startTime: '08:00',
  durationMinutes: '60',
  location: 'Strength Floor',
  status: 'Scheduled',
  notes: '',
});

export const SessionFormModal: React.FC<SessionFormModalProps> = ({
  isOpen,
  onClose,
  session,
  members,
  trainers,
  defaultTrainerId,
  lockTrainer = false,
}) => {
  const pushToast = useToastStore((state) => state.push);
  const addSession = useFitnessStore((state) => state.addSession);
  const updateSession = useFitnessStore((state) => state.updateSession);

  const [form, setForm] = useState<FormState>(emptyForm(defaultTrainerId ?? trainers[0]?.id ?? ''));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (session) {
      setForm({
        title: session.title,
        type: session.type,
        memberId: session.memberId ?? '',
        trainerId: session.trainerId,
        date: session.date,
        startTime: session.startTime,
        durationMinutes: String(session.durationMinutes),
        location: session.location,
        status: session.status,
        notes: session.notes,
      });
    } else {
      setForm(emptyForm(defaultTrainerId ?? trainers[0]?.id ?? ''));
    }
    setErrors({});
  }, [isOpen, session, defaultTrainerId, trainers]);

  const memberOptions = useMemo(
    () => [
      { value: '', label: 'No specific member (group / open)' },
      ...members.map((member) => ({ value: member.id, label: `${member.name} (${member.referenceId})` })),
    ],
    [members]
  );

  const trainerOptions = trainers.map((trainer) => ({
    value: trainer.id,
    label: `${trainer.name} - ${trainer.specialization}`,
  }));

  const setField = (key: keyof FormState, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value } as FormState));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.title.trim()) next.title = 'Session title is required.';
    if (!form.trainerId) next.trainerId = 'Select a trainer.';
    if (!form.date) next.date = 'Select a session date.';
    if (!form.startTime) next.startTime = 'Select a start time.';
    if (!form.durationMinutes || Number(form.durationMinutes) < 10)
      next.durationMinutes = 'Duration must be at least 10 minutes.';
    if (!form.location.trim()) next.location = 'Location is required.';
    return next;
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next = validate();
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Check the session form', message: 'Some required details are missing.' });
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      const trainer = trainers.find((item) => item.id === form.trainerId);
      const member = members.find((item) => item.id === form.memberId);
      const payload = {
        title: form.title.trim(),
        type: form.type,
        memberId: member?.id,
        memberName: member?.name,
        trainerId: form.trainerId,
        trainerName: trainer?.name ?? 'Trainer',
        date: form.date,
        startTime: form.startTime,
        durationMinutes: Number(form.durationMinutes),
        location: form.location.trim(),
        status: form.status,
        notes: form.notes.trim(),
      };
      if (session) {
        updateSession(session.id, payload);
        pushToast({ variant: 'success', title: 'Session updated', message: `${payload.title} was updated.` });
      } else {
        addSession(payload);
        pushToast({ variant: 'success', title: 'Session scheduled', message: `${payload.title} was added to the calendar.` });
      }
      setSaving(false);
      onClose();
    }, 400);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={session ? 'Edit session' : 'Schedule session'}
      description="Sessions are stored in local demo state and appear on the training calendar."
      maxWidth="xl"
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input
          label="Session title"
          value={form.title}
          onChange={(event) => setField('title', event.target.value)}
          error={errors.title}
          placeholder="e.g. Lower-body strength session"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            label="Session type"
            value={form.type}
            onChange={(event) => setField('type', event.target.value)}
            options={SESSION_TYPES.map((type) => ({ value: type, label: type }))}
          />
          <Select
            label="Member"
            value={form.memberId}
            onChange={(event) => setField('memberId', event.target.value)}
            options={memberOptions}
          />
          {lockTrainer ? (
            <div>
              <p className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Trainer</p>
              <p className="rounded-sm border border-surface-border bg-surface-base px-3.5 py-2.5 text-sm text-ink">
                {trainers.find((item) => item.id === form.trainerId)?.name ?? 'You'}
              </p>
            </div>
          ) : (
            <Select
              label="Trainer"
              value={form.trainerId}
              onChange={(event) => setField('trainerId', event.target.value)}
              options={trainerOptions}
              error={errors.trainerId}
            />
          )}
          <Select
            label="Status"
            value={form.status}
            onChange={(event) => setField('status', event.target.value)}
            options={['Scheduled', 'Completed', 'Cancelled', 'No Show'].map((status) => ({
              value: status,
              label: status,
            }))}
          />
          <Input
            label="Date"
            type="date"
            value={form.date}
            onChange={(event) => setField('date', event.target.value)}
            error={errors.date}
          />
          <Input
            label="Start time"
            type="time"
            value={form.startTime}
            onChange={(event) => setField('startTime', event.target.value)}
            error={errors.startTime}
          />
          <Input
            label="Duration (minutes)"
            type="number"
            min={10}
            max={180}
            value={form.durationMinutes}
            onChange={(event) => setField('durationMinutes', event.target.value)}
            error={errors.durationMinutes}
          />
          <Input
            label="Location"
            value={form.location}
            onChange={(event) => setField('location', event.target.value)}
            error={errors.location}
          />
        </div>
        <div>
          <label htmlFor="session-notes" className="block text-xs font-semibold text-ink uppercase tracking-wider">
            Notes
          </label>
          <textarea
            id="session-notes"
            rows={3}
            value={form.notes}
            onChange={(event) => setField('notes', event.target.value)}
            className="mt-1.5 w-full rounded-md border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            placeholder="Session focus, equipment required or member-specific instructions."
          />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" isLoading={saving}>
            {session ? 'Save changes' : 'Schedule session'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
