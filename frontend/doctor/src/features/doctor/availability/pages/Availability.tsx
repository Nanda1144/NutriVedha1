import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Coffee,
  Pencil,
  Plus,
  Power,
  Trash2,
  CalendarOff,
  Timer,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Input } from '@shared';
import { Select } from '@shared';
import { Modal } from '@shared';
import { Badge } from '@shared';
import { EmptyState } from '@shared';
import {
  ConfirmDialog,
  DemoNotice,
  DoctorPageHeader,
  SectionHeading,
  DetailRow,
} from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import { useToastStore } from '@shared';
import { AvailabilitySlot, ConsultationMode } from '../../types';
import { DAYS_OF_WEEK, dateWithOffset, formatDate } from '../../services/doctorMockData';
import { monthMatrix, slotsBetween } from '../../utils';

type ViewMode = 'week' | 'day' | 'month';

const MODE_OPTIONS = [
  { value: 'Video', label: 'Video consultation' },
  { value: 'In-Clinic', label: 'In-clinic visit' },
  { value: 'Chat', label: 'Chat consultation' },
];

const emptyForm = {
  day: 'Monday',
  start: '09:00',
  end: '13:00',
  breakStart: '',
  breakEnd: '',
  mode: 'Video' as ConsultationMode,
  slotMinutes: '30',
  active: true,
};

export const Availability: React.FC = () => {
  const availability = useDoctorStore((s) => s.availability);
  const leaves = useDoctorStore((s) => s.leaves);
  const addAvailability = useDoctorStore((s) => s.addAvailability);
  const updateAvailability = useDoctorStore((s) => s.updateAvailability);
  const removeAvailability = useDoctorStore((s) => s.removeAvailability);
  const toggleAvailability = useDoctorStore((s) => s.toggleAvailability);
  const addLeave = useDoctorStore((s) => s.addLeave);
  const removeLeave = useDoctorStore((s) => s.removeLeave);
  const push = useToastStore((s) => s.push);

  const [view, setView] = useState<ViewMode>('week');
  const [selectedDay, setSelectedDay] = useState<string>(
    new Date().toLocaleDateString('en-IN', { weekday: 'long' })
  );
  const [monthOffset, setMonthOffset] = useState(0);
  const [selectedDate, setSelectedDate] = useState(dateWithOffset(0));
  const [slotModalOpen, setSlotModalOpen] = useState(false);
  const [editingSlot, setEditingSlot] = useState<AvailabilitySlot | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState('');
  const [deleteSlot, setDeleteSlot] = useState<AvailabilitySlot | null>(null);
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ date: dateWithOffset(7), reason: '' });
  const [deleteLeaveId, setDeleteLeaveId] = useState<string | null>(null);

  const today = dateWithOffset(0);
  const slotsForDay = (day: string) => availability.filter((s) => s.day === day);

  const totalSlots = useMemo(
    () =>
      availability.reduce(
        (sum, slot) => sum + (slot.active ? slotsBetween(slot.start, slot.end, slot.slotMinutes, slot.breakStart, slot.breakEnd).length : 0),
        0
      ),
    [availability]
  );

  const upcomingLeaves = leaves.filter((l) => l.date >= today).sort((a, b) => a.date.localeCompare(b.date));

  const openAdd = (day?: string) => {
    setEditingSlot(null);
    setForm({ ...emptyForm, day: day || selectedDay });
    setFormError('');
    setSlotModalOpen(true);
  };

  const openEdit = (slot: AvailabilitySlot) => {
    setEditingSlot(slot);
    setForm({
      day: slot.day,
      start: slot.start,
      end: slot.end,
      breakStart: slot.breakStart || '',
      breakEnd: slot.breakEnd || '',
      mode: slot.mode,
      slotMinutes: String(slot.slotMinutes),
      active: slot.active,
    });
    setFormError('');
    setSlotModalOpen(true);
  };

  const handleSaveSlot = () => {
    if (!form.start || !form.end || form.start >= form.end) {
      setFormError('End time must be after start time.');
      return;
    }
    const slotMinutes = Number(form.slotMinutes);
    if (!slotMinutes || slotMinutes < 5) {
      setFormError('Slot duration must be at least 5 minutes.');
      return;
    }
    if (form.breakStart || form.breakEnd) {
      if (!form.breakStart || !form.breakEnd || form.breakStart >= form.breakEnd) {
        setFormError('Provide both break times, with the break ending after it starts.');
        return;
      }
      if (form.breakStart < form.start || form.breakEnd > form.end) {
        setFormError('Break time must fall within the working window.');
        return;
      }
    }
    const payload = {
      day: form.day,
      start: form.start,
      end: form.end,
      breakStart: form.breakStart || undefined,
      breakEnd: form.breakEnd || undefined,
      mode: form.mode,
      slotMinutes,
      active: form.active,
    };
    if (editingSlot) {
      updateAvailability({ ...editingSlot, ...payload });
      push({ variant: 'success', title: 'Slot updated', message: `${form.day} availability has been updated.` });
    } else {
      addAvailability(payload);
      push({ variant: 'success', title: 'Slot added', message: `New ${form.mode} availability added for ${form.day}.` });
    }
    setSlotModalOpen(false);
  };

  const handleDeleteSlot = () => {
    if (!deleteSlot) return;
    removeAvailability(deleteSlot.id);
    push({ variant: 'success', title: 'Slot removed', message: `${deleteSlot.day} ${deleteSlot.start}–${deleteSlot.end} has been deleted.` });
    setDeleteSlot(null);
  };

  const handleAddLeave = () => {
    if (!leaveForm.date) {
      push({ variant: 'warning', title: 'Select a date', message: 'Choose the date you will be unavailable.' });
      return;
    }
    if (!leaveForm.reason.trim()) {
      push({ variant: 'warning', title: 'Add a reason', message: 'A short reason helps patients understand availability.' });
      return;
    }
    addLeave(leaveForm.date, leaveForm.reason.trim());
    setLeaveModalOpen(false);
    setLeaveForm({ date: dateWithOffset(7), reason: '' });
    push({ variant: 'success', title: 'Leave added', message: `${formatDate(leaveForm.date)} is now blocked in the demo schedule.` });
  };

  const monthDate = new Date();
  monthDate.setMonth(monthDate.getMonth() + monthOffset);
  const matrix = monthMatrix(monthDate.getFullYear(), monthDate.getMonth());
  const selectedWeekday = new Date(`${selectedDate}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' });
  const selectedDateLeave = leaves.find((l) => l.date === selectedDate);

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Practice schedule"
        title="Availability & schedule"
        subtitle="Set consultation windows, breaks, modes and planned leave. Booked appointments remain unaffected."
        actions={
          <>
            <Button variant="outline" size="sm" leftIcon={<CalendarOff className="w-3.5 h-3.5" />} onClick={() => setLeaveModalOpen(true)}>
              Block leave
            </Button>
            <Button size="sm" leftIcon={<Plus className="w-3.5 h-3.5" />} onClick={() => openAdd()}>
              Add availability
            </Button>
          </>
        }
      />

      <div className="mb-4">
        <DemoNotice>
          Availability changes are saved in browser memory for this demonstration. Appointment conflicts are not automatically detected.
        </DemoNotice>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <div className="earth-card p-4">
          <p className="text-[11px] uppercase tracking-wider font-semibold text-ink-muted">Working days</p>
          <p className="text-2xl font-display font-semibold text-ink mt-1">{new Set(availability.map((s) => s.day)).size}</p>
        </div>
        <div className="earth-card p-4">
          <p className="text-[11px] uppercase tracking-wider font-semibold text-ink-muted">Weekly slots</p>
          <p className="text-2xl font-display font-semibold text-ink mt-1">{totalSlots}</p>
        </div>
        <div className="earth-card p-4">
          <p className="text-[11px] uppercase tracking-wider font-semibold text-ink-muted">Active windows</p>
          <p className="text-2xl font-display font-semibold text-ink mt-1">{availability.filter((s) => s.active).length}</p>
        </div>
        <div className="earth-card p-4">
          <p className="text-[11px] uppercase tracking-wider font-semibold text-ink-muted">Upcoming leave</p>
          <p className="text-2xl font-display font-semibold text-ink mt-1">{upcomingLeaves.length}</p>
        </div>
      </div>

      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div className="flex items-center rounded-sm border border-surface-border bg-white p-0.5 w-fit">
            {(['week', 'day', 'month'] as ViewMode[]).map((mode) => (
              <button
                key={mode}
                onClick={() => setView(mode)}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm capitalize transition-colors cursor-pointer ${
                  view === mode ? 'bg-forest text-white' : 'text-ink-muted hover:text-forest'
                }`}
              >
                {mode} view
              </button>
            ))}
          </div>
          {view === 'month' && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setMonthOffset((v) => v - 1)}
                className="p-1.5 rounded-sm border border-surface-border hover:bg-surface-base cursor-pointer"
                aria-label="Previous month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-semibold text-ink min-w-[130px] text-center">
                {monthDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
              </span>
              <button
                onClick={() => setMonthOffset((v) => v + 1)}
                className="p-1.5 rounded-sm border border-surface-border hover:bg-surface-base cursor-pointer"
                aria-label="Next month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {view === 'week' && (
          <div className="overflow-x-auto">
            <div className="grid grid-cols-7 gap-2 min-w-[760px]">
              {DAYS_OF_WEEK.map((day) => {
                const daySlots = slotsForDay(day);
                const isToday = day === new Date().toLocaleDateString('en-IN', { weekday: 'long' });
                return (
                  <div key={day} className={`rounded-sm border ${isToday ? 'border-teal/50 bg-surface-highlight/30' : 'border-surface-border'} p-2`}>
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <p className="text-[11px] font-semibold text-ink">{day.slice(0, 3)}</p>
                        {isToday && <p className="text-[9px] text-teal font-medium">Today</p>}
                      </div>
                      <button
                        onClick={() => openAdd(day)}
                        className="p-1 rounded-sm text-teal hover:bg-surface-base cursor-pointer"
                        aria-label={`Add availability for ${day}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {daySlots.length === 0 ? (
                        <p className="text-[10px] text-ink-muted py-4 text-center">No slots</p>
                      ) : (
                        daySlots.map((slot) => {
                          const count = slotsBetween(slot.start, slot.end, slot.slotMinutes, slot.breakStart, slot.breakEnd).length;
                          return (
                            <div
                              key={slot.id}
                              className={`rounded-sm border p-1.5 text-[10px] ${
                                slot.active ? 'bg-white border-surface-border' : 'bg-surface-base border-surface-border opacity-60'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-semibold text-ink">{slot.start}–{slot.end}</span>
                                <span className={`w-1.5 h-1.5 rounded-full ${slot.active ? 'bg-state-success' : 'bg-ink-muted'}`} />
                              </div>
                              <p className="text-ink-muted mt-0.5">{slot.mode} · {count} slots</p>
                              {slot.breakStart && slot.breakEnd && (
                                <p className="text-ink-muted">Break {slot.breakStart}–{slot.breakEnd}</p>
                              )}
                              <div className="flex items-center gap-1 mt-1.5">
                                <button onClick={() => openEdit(slot)} className="p-0.5 rounded-sm text-teal hover:bg-surface-base cursor-pointer" aria-label="Edit slot">
                                  <Pencil className="w-3 h-3" />
                                </button>
                                <button onClick={() => toggleAvailability(slot.id)} className="p-0.5 rounded-sm text-ink-muted hover:bg-surface-base cursor-pointer" aria-label="Toggle slot">
                                  <Power className="w-3 h-3" />
                                </button>
                                <button onClick={() => setDeleteSlot(slot)} className="p-0.5 rounded-sm text-state-error hover:bg-red-50 cursor-pointer" aria-label="Delete slot">
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {view === 'day' && (
          <div>
            <div className="flex flex-wrap gap-1.5 mb-4">
              {DAYS_OF_WEEK.map((day) => (
                <button
                  key={day}
                  onClick={() => setSelectedDay(day)}
                  className={`px-3 py-1.5 rounded-sm border text-xs font-medium transition-colors cursor-pointer ${
                    selectedDay === day ? 'bg-forest text-white border-forest' : 'bg-white text-ink-muted border-surface-border hover:border-mint'
                  }`}
                >
                  {day}
                </button>
              ))}
            </div>
            <SectionHeading
              title={`${selectedDay} availability`}
              subtitle={`${slotsForDay(selectedDay).filter((s) => s.active).length} active window(s)`}
              actions={
                <Button size="sm" variant="outline" leftIcon={<Plus className="w-3.5 h-3.5" />} onClick={() => openAdd(selectedDay)}>
                  Add
                </Button>
              }
            />
            {slotsForDay(selectedDay).length === 0 ? (
              <EmptyState
                icon={<Clock3 className="w-7 h-7" />}
                title="No availability for this day"
                description="Add a consultation window so patients can book this day."
                actionLabel="Add availability"
                onAction={() => openAdd(selectedDay)}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {slotsForDay(selectedDay).map((slot) => {
                  const slots = slotsBetween(slot.start, slot.end, slot.slotMinutes, slot.breakStart, slot.breakEnd);
                  return (
                    <div key={slot.id} className={`rounded-sm border p-3 ${slot.active ? 'border-surface-border bg-white' : 'border-surface-border bg-surface-base/60'}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-ink">{slot.start} – {slot.end}</p>
                          <div className="flex items-center gap-1.5 mt-1">
                            <Badge variant={slot.active ? 'success' : 'neutral'} size="sm">{slot.active ? 'Active' : 'Inactive'}</Badge>
                            <Badge variant="olive" size="sm">{slot.mode}</Badge>
                            <Badge variant="neutral" size="sm">{slot.slotMinutes} min</Badge>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button onClick={() => toggleAvailability(slot.id)} className="p-1 rounded-sm text-ink-muted hover:bg-surface-base cursor-pointer" aria-label="Toggle slot">
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          <button onClick={() => openEdit(slot)} className="p-1 rounded-sm text-teal hover:bg-surface-base cursor-pointer" aria-label="Edit slot">
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button onClick={() => setDeleteSlot(slot)} className="p-1 rounded-sm text-state-error hover:bg-red-50 cursor-pointer" aria-label="Delete slot">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {slot.breakStart && slot.breakEnd && (
                        <p className="text-[11px] text-ink-muted mt-2 flex items-center gap-1">
                          <Coffee className="w-3 h-3" /> Break {slot.breakStart}–{slot.breakEnd}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-1">
                        {slots.length === 0 ? (
                          <span className="text-[10px] text-ink-muted">No bookable slots generated.</span>
                        ) : (
                          slots.slice(0, 8).map((time) => (
                            <span key={time} className="px-1.5 py-0.5 rounded-sm bg-surface-base border border-surface-border text-[10px] text-ink-muted">
                              {time}
                            </span>
                          ))
                        )}
                        {slots.length > 8 && <span className="text-[10px] text-ink-muted">+{slots.length - 8} more</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {view === 'month' && (
          <div>
            <div className="grid grid-cols-7 gap-1 mb-1">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="text-center text-[10px] font-semibold uppercase tracking-wider text-ink-muted py-1">{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {matrix.map((cell) => {
                const weekday = new Date(`${cell.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' });
                const hasSlots = slotsForDay(weekday).some((s) => s.active);
                const leave = leaves.find((l) => l.date === cell.date);
                const selected = cell.date === selectedDate;
                return (
                  <button
                    key={cell.date}
                    onClick={() => setSelectedDate(cell.date)}
                    className={`min-h-[64px] rounded-sm border p-1.5 text-left transition-colors cursor-pointer ${
                      selected ? 'border-teal bg-surface-highlight/60' : 'border-surface-border hover:bg-surface-base'
                    } ${cell.inMonth ? '' : 'opacity-40'}`}
                  >
                    <span className={`text-[11px] font-semibold ${cell.date === today ? 'text-teal' : 'text-ink'}`}>{cell.day}</span>
                    <div className="mt-1 space-y-0.5">
                      {leave ? (
                        <span className="block text-[9px] text-state-error truncate">Leave</span>
                      ) : hasSlots ? (
                        <span className="block text-[9px] text-state-success truncate">Available</span>
                      ) : (
                        <span className="block text-[9px] text-ink-muted truncate">—</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 rounded-sm border border-surface-border p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-ink">{formatDate(selectedDate)} · {selectedWeekday}</p>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    {selectedDateLeave ? `Leave blocked — ${selectedDateLeave.reason}` : `${slotsForDay(selectedWeekday).length} recurring window(s)`}
                  </p>
                </div>
                {!selectedDateLeave && (
                  <Button size="sm" variant="outline" leftIcon={<Plus className="w-3 h-3" />} onClick={() => {
                    setSelectedDay(selectedWeekday);
                    setView('day');
                  }}>
                    Manage day
                  </Button>
                )}
              </div>
              {!selectedDateLeave && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {slotsForDay(selectedWeekday).map((slot) => (
                    <span key={slot.id} className="px-2 py-1 rounded-sm bg-surface-base border border-surface-border text-[10px] text-ink-muted">
                      {slot.start}–{slot.end} · {slot.mode}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mt-4">
        <Card className="xl:col-span-2">
          <SectionHeading
            title="Planned leave & blocked dates"
            subtitle="Patients cannot request appointments on these dates in this demo"
            actions={
              <Button size="sm" variant="outline" leftIcon={<CalendarOff className="w-3.5 h-3.5" />} onClick={() => setLeaveModalOpen(true)}>
                Block a date
              </Button>
            }
          />
          {leaves.length === 0 ? (
            <EmptyState
              icon={<CalendarOff className="w-7 h-7" />}
              title="No leave scheduled"
              description="Block dates when you are unavailable for consultations."
              actionLabel="Block leave"
              onAction={() => setLeaveModalOpen(true)}
            />
          ) : (
            <div className="divide-y divide-surface-border/70">
              {[...leaves].sort((a, b) => a.date.localeCompare(b.date)).map((leave) => (
                <div key={leave.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="p-1.5 rounded-sm bg-red-50 text-state-error">
                      <CalendarOff className="w-3.5 h-3.5" />
                    </span>
                    <div>
                      <p className="text-xs font-medium text-ink">{formatDate(leave.date)}</p>
                      <p className="text-[11px] text-ink-muted">{leave.reason}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setDeleteLeaveId(leave.id)}
                    className="p-1.5 rounded-sm text-state-error hover:bg-red-50 cursor-pointer"
                    aria-label="Remove leave"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <SectionHeading title="Weekly pattern" subtitle="Recurring consultation windows" />
          <div className="space-y-2">
            {DAYS_OF_WEEK.map((day) => {
              const daySlots = slotsForDay(day);
              return (
                <div key={day} className="flex items-center justify-between text-xs">
                  <span className="text-ink-muted">{day}</span>
                  {daySlots.length === 0 ? (
                    <span className="text-[10px] text-ink-muted">No availability</span>
                  ) : (
                    <span className="font-medium text-ink flex items-center gap-1">
                      <Timer className="w-3 h-3 text-teal" />
                      {daySlots.filter((s) => s.active).length}/{daySlots.length} active
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <Modal
        isOpen={slotModalOpen}
        onClose={() => setSlotModalOpen(false)}
        title={editingSlot ? 'Edit availability' : 'Add availability'}
        description="Recurring weekly consultation window. Breaks are excluded from bookable slots."
        maxWidth="xl"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label="Day"
            value={form.day}
            onChange={(e) => setForm({ ...form, day: e.target.value })}
            options={DAYS_OF_WEEK.map((d) => ({ value: d, label: d }))}
          />
          <Select
            label="Consultation mode"
            value={form.mode}
            onChange={(e) => setForm({ ...form, mode: e.target.value as ConsultationMode })}
            options={MODE_OPTIONS}
          />
          <Input label="Start time" type="time" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
          <Input label="End time" type="time" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
          <Input label="Break start (optional)" type="time" value={form.breakStart} onChange={(e) => setForm({ ...form, breakStart: e.target.value })} />
          <Input label="Break end (optional)" type="time" value={form.breakEnd} onChange={(e) => setForm({ ...form, breakEnd: e.target.value })} />
          <Input label="Slot duration (minutes)" type="number" min={5} step={5} value={form.slotMinutes} onChange={(e) => setForm({ ...form, slotMinutes: e.target.value })} />
          <div className="flex items-end">
            <label className="flex items-center gap-2 text-xs text-ink cursor-pointer pb-2.5">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
              Active and bookable
            </label>
          </div>
        </div>
        {formError && <p className="text-xs text-state-error font-medium mt-2">{formError}</p>}
        <div className="mt-3 rounded-sm bg-surface-base border border-surface-border p-2.5 text-[11px] text-ink-muted flex items-center gap-1.5">
          <Clock3 className="w-3.5 h-3.5 text-teal" />
          {slotsBetween(form.start, form.end, Number(form.slotMinutes) || 30, form.breakStart || undefined, form.breakEnd || undefined).length} bookable slots will be generated.
        </div>
        <div className="flex justify-end gap-2 mt-4">
          <Button variant="outline" onClick={() => setSlotModalOpen(false)}>Cancel</Button>
          <Button onClick={handleSaveSlot}>{editingSlot ? 'Save changes' : 'Add availability'}</Button>
        </div>
      </Modal>

      <Modal
        isOpen={leaveModalOpen}
        onClose={() => setLeaveModalOpen(false)}
        title="Block a date"
        description="Mark a date as unavailable for consultations."
        maxWidth="md"
      >
        <div className="space-y-3">
          <Input label="Date" type="date" value={leaveForm.date} onChange={(e) => setLeaveForm({ ...leaveForm, date: e.target.value })} />
          <Input label="Reason" value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} placeholder="E.g. Conference, personal leave" />
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => setLeaveModalOpen(false)}>Cancel</Button>
            <Button onClick={handleAddLeave}>Block date</Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={!!deleteSlot}
        title="Delete availability?"
        description="This removes the recurring window from the demonstration schedule."
        confirmLabel="Delete"
        variant="danger"
        onCancel={() => setDeleteSlot(null)}
        onConfirm={handleDeleteSlot}
      >
        {deleteSlot && (
          <DetailRow label="Window" value={`${deleteSlot.day} · ${deleteSlot.start}–${deleteSlot.end}`} />
        )}
      </ConfirmDialog>

      <ConfirmDialog
        isOpen={!!deleteLeaveId}
        title="Remove blocked date?"
        description="The date will be available again in the demonstration schedule."
        confirmLabel="Remove"
        variant="danger"
        onCancel={() => setDeleteLeaveId(null)}
        onConfirm={() => {
          if (deleteLeaveId) {
            removeLeave(deleteLeaveId);
            push({ variant: 'success', title: 'Leave removed', message: 'The date is no longer blocked.' });
          }
          setDeleteLeaveId(null);
        }}
      />
    </div>
  );
};
