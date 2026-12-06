import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  CheckCheck,
  ClipboardList,
  Megaphone,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Badge, Button, EmptyState, useToastStore } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import type { NutritionistNotification } from '../../../types';
import { formatDate } from '../../../services/nutritionistMockData';
import { toDateInputValue } from '../../../utils';
import { DemoNotice, PageHeader, SectionHeading, StatCard } from '../../../components/NutritionistUI';

const ICONS = {
  Assignment: Users,
  Consultation: ClipboardList,
  'Plan Review': Sparkles,
  Progress: TrendingUp,
  Announcement: Megaphone,
  Verification: ShieldCheck,
};

const TYPE_FILTERS = ['All', 'Assignment', 'Consultation', 'Plan Review', 'Progress', 'Announcement', 'Verification'] as const;

const toneFor = (type: NutritionistNotification['type']) => {
  if (type === 'Assignment') return 'bg-forest text-white';
  if (type === 'Consultation') return 'bg-teal text-white';
  if (type === 'Plan Review') return 'bg-mint-soft text-forest';
  if (type === 'Progress') return 'bg-emerald-50 text-emerald-700';
  if (type === 'Verification') return 'bg-amber-50 text-amber-700';
  return 'bg-surface-highlight text-ink-muted';
};

export const Notifications: React.FC = () => {
  const notifications = useNutritionistStore((state) => state.notifications);
  const markNotificationRead = useNutritionistStore((state) => state.markNotificationRead);
  const markAllNotificationsRead = useNutritionistStore((state) => state.markAllNotificationsRead);
  const pushToast = useToastStore((state) => state.push);

  const [typeFilter, setTypeFilter] = useState<(typeof TYPE_FILTERS)[number]>('All');
  const [readFilter, setReadFilter] = useState<'All' | 'Unread' | 'Read'>('All');

  const today = toDateInputValue();
  const unread = notifications.filter((item) => !item.read).length;

  const filtered = useMemo(
    () =>
      notifications.filter((item) => {
        if (typeFilter !== 'All' && item.type !== typeFilter) return false;
        if (readFilter === 'Unread' && item.read) return false;
        if (readFilter === 'Read' && !item.read) return false;
        return true;
      }),
    [notifications, typeFilter, readFilter]
  );

  const handleMarkAll = () => {
    markAllNotificationsRead();
    pushToast({ variant: 'success', title: 'All notifications marked read', message: 'Your notification list is now clear.' });
  };

  const handleMarkOne = (notification: NutritionistNotification) => {
    markNotificationRead(notification.id);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account"
        title="Notifications"
        description="In-app assignments, consultation reminders, plan review requests and progress alerts."
        icon={<Bell className="w-5 h-5" />}
        actions={
          <Button size="sm" variant="outline" leftIcon={<CheckCheck className="w-4 h-4" />} onClick={handleMarkAll} disabled={unread === 0}>
            Mark all as read
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Total notifications" value={notifications.length} icon={<Bell className="w-5 h-5" />} />
        <StatCard label="Unread" value={unread} icon={<Sparkles className="w-5 h-5" />} tone={unread > 0 ? 'warning' : 'mint'} hint={unread === 0 ? 'You are all caught up' : 'Requires attention'} />
        <StatCard label="Received today" value={notifications.filter((item) => item.createdAt === today).length} icon={<ClipboardList className="w-5 h-5" />} tone="teal" />
      </div>

      <div className="earth-card p-4 flex flex-col lg:flex-row gap-3 lg:items-center">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter notifications by type">
          {TYPE_FILTERS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTypeFilter(item)}
              aria-pressed={typeFilter === item}
              className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium cursor-pointer ${
                typeFilter === item ? 'bg-forest text-white' : 'bg-surface-base text-ink-muted hover:text-forest'
              }`}
            >
              {item}
            </button>
          ))}
        </div>
        <div className="lg:ml-auto flex items-center gap-1.5">
          {(['All', 'Unread', 'Read'] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setReadFilter(item)}
              aria-pressed={readFilter === item}
              className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium cursor-pointer border ${
                readFilter === item ? 'border-forest text-forest bg-white' : 'border-surface-border text-ink-muted bg-white hover:text-forest'
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Bell className="w-8 h-8" />}
          title="No notifications here"
          description={unread === 0 ? 'You have read every notification in this demo workspace.' : 'No notifications match the selected filters.'}
        />
      ) : (
        <div className="earth-card overflow-hidden">
          <div className="px-5 pt-5">
            <SectionHeading title="Notification feed" subtitle={`${filtered.length} item${filtered.length === 1 ? '' : 's'} shown`} />
          </div>
          <ul className="mt-4 divide-y divide-surface-border">
            {filtered.map((notification) => {
              const Icon = ICONS[notification.type];
              return (
                <li key={notification.id} className={`px-5 py-3.5 flex items-start gap-3 ${notification.read ? 'bg-white' : 'bg-surface-base/70'}`}>
                  <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${toneFor(notification.type)}`}>
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-ink">{notification.title}</p>
                      <Badge variant={notification.read ? 'neutral' : 'olive'} size="sm">{notification.type}</Badge>
                      {!notification.read && <span className="w-1.5 h-1.5 rounded-full bg-teal" aria-label="Unread" />}
                    </div>
                    <p className="text-xs text-ink-muted mt-1">{notification.message}</p>
                    <p className="text-[10px] text-ink-muted mt-1">{formatDate(notification.createdAt)}</p>
                  </div>
                  {!notification.read ? (
                    <Button size="sm" variant="ghost" onClick={() => handleMarkOne(notification)}>Mark read</Button>
                  ) : (
                    <span className="text-[10px] text-ink-muted shrink-0 pt-1.5">Read</span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <p className="text-[11px] text-ink-muted">
          Need fewer alerts?{' '}
          <Link to="/settings" className="text-forest font-semibold underline underline-offset-2">Update notification preferences</Link>.
        </p>
        <p className="text-[11px] text-ink-muted">Notifications are in-app only; no email or SMS is sent.</p>
      </div>

      <DemoNotice compact>
        Notifications are generated from mock demo events. Marking read changes local state only and does not affect any
        real account.
      </DemoNotice>
    </div>
  );
};
