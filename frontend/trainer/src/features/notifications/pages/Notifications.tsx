import React, { useMemo, useState } from 'react';
import { Bell, CheckCheck, Inbox, Search } from 'lucide-react';
import { Button, EmptyState } from '@shared';
import { useFitnessStore } from '../../../store/useFitnessStore';
import type { FitnessNotification, FitnessNotificationType } from '../../../types';
import { formatDateTime } from '../../../services/fitnessMockData';
import { PageHeader } from '../../../components/FitnessUI';

const TYPES: FitnessNotificationType[] = [
  'Assignment',
  'Session',
  'Membership',
  'Progress',
  'Announcement',
  'Verification',
];

const typeTone: Record<FitnessNotificationType, string> = {
  Assignment: 'bg-mint-soft text-forest',
  Session: 'bg-blue-50 text-blue-700',
  Membership: 'bg-amber-50 text-amber-700',
  Progress: 'bg-teal/10 text-teal',
  Announcement: 'bg-surface-highlight text-ink-muted',
  Verification: 'bg-purple-50 text-purple-700',
};

const NotificationItem: React.FC<{
  notification: FitnessNotification;
  onRead: () => void;
}> = ({ notification, onRead }) => (
  <article
    className={`rounded-lg border p-4 flex flex-col sm:flex-row sm:items-start gap-3 ${
      notification.read ? 'border-surface-border bg-white' : 'border-teal/30 bg-surface-highlight'
    }`}
  >
    <div className="w-9 h-9 rounded-lg bg-white border border-surface-border flex items-center justify-center shrink-0">
      <Bell className={`w-4 h-4 ${notification.read ? 'text-ink-muted' : 'text-teal'}`} />
    </div>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${typeTone[notification.type]}`}>{notification.type}</span>
        {!notification.read && <span className="rounded-full bg-forest px-2 py-0.5 text-[10px] font-medium text-white">New</span>}
        <span className="text-[10px] text-ink-muted ml-auto">{formatDateTime(notification.createdAt)}</span>
      </div>
      <p className="text-sm font-semibold text-ink mt-1.5">{notification.title}</p>
      <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">{notification.message}</p>
    </div>
    {!notification.read && (
      <button
        type="button"
        onClick={onRead}
        className="shrink-0 self-start rounded-md border border-surface-border bg-white px-2.5 py-1.5 text-[11px] font-medium text-ink-muted hover:text-forest cursor-pointer"
      >
        Mark read
      </button>
    )}
  </article>
);

export const Notifications: React.FC = () => {
  const notifications = useFitnessStore((state) => state.notifications);
  const markNotificationRead = useFitnessStore((state) => state.markNotificationRead);
  const markAllNotificationsRead = useFitnessStore((state) => state.markAllNotificationsRead);

  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [state, setState] = useState<'all' | 'unread' | 'read'>('all');

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return notifications
      .filter((notification) => {
        const matchesSearch =
          !query ||
          notification.title.toLowerCase().includes(query) ||
          notification.message.toLowerCase().includes(query);
        const matchesState =
          state === 'all' || (state === 'unread' ? !notification.read : notification.read);
        return matchesSearch && matchesState && (type === 'all' || notification.type === type);
      })
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }, [notifications, search, type, state]);

  const unread = notifications.filter((notification) => !notification.read).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Communication"
        title="Notifications"
        description="Session reminders, member assignments, membership renewals and studio announcements."
        icon={<Bell className="w-5 h-5" />}
        actions={
          <Button size="sm" variant="outline" leftIcon={<CheckCheck className="w-4 h-4" />} onClick={markAllNotificationsRead} disabled={unread === 0}>
            Mark all read
          </Button>
        }
      />

      <div className="earth-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search notifications..."
              aria-label="Search notifications"
              className="w-full rounded-md border border-surface-border bg-white pl-9 pr-3 py-2 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            />
          </div>
          <select value={type} onChange={(event) => setType(event.target.value)} aria-label="Filter by notification type" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
            <option value="all">All types</option>
            {TYPES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <div className="flex items-center gap-1.5">
            {([
              ['all', 'All'],
              ['unread', `Unread (${unread})`],
              ['read', 'Read'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setState(value)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  state === value ? 'bg-forest text-white' : 'bg-white border border-surface-border text-ink-muted hover:text-forest'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="text-[11px] text-ink-muted">{filtered.length} notification{filtered.length === 1 ? '' : 's'} shown</p>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Inbox className="w-8 h-8" />}
          title="No notifications match these filters"
          description="Try a different filter or clear the search to see all notifications."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((notification) => (
            <NotificationItem
              key={notification.id}
              notification={notification}
              onRead={() => markNotificationRead(notification.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
};
