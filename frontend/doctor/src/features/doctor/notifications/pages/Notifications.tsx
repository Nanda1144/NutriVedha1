import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  BellRing,
  CheckCheck,
  CheckCircle2,
  Filter,
  Megaphone,
  ShieldCheck,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Select } from '@shared';
import { Badge } from '@shared';
import { EmptyState } from '@shared';
import { DemoNotice, DoctorPageHeader, DoctorStatCard } from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import { useToastStore } from '@shared';
import { formatDateTime } from '../../services/doctorMockData';
import { DoctorNotification, DoctorNotificationCategory } from '../../types';

type ReadFilter = 'ALL' | 'UNREAD' | 'READ';

const CATEGORY_LABELS: Record<DoctorNotificationCategory, string> = {
  APPOINTMENT_REQUEST: 'Appointment request',
  APPOINTMENT_CONFIRMATION: 'Appointment confirmation',
  APPOINTMENT_CANCELLATION: 'Appointment cancellation',
  RESCHEDULE_REQUEST: 'Reschedule request',
  REMINDER: 'Reminder',
  ADMIN_ANNOUNCEMENT: 'Admin announcement',
  VERIFICATION_UPDATE: 'Verification update',
};

const categoryOptions = [
  { value: 'ALL', label: 'All categories' },
  ...(Object.keys(CATEGORY_LABELS) as DoctorNotificationCategory[]).map((key) => ({
    value: key,
    label: CATEGORY_LABELS[key],
  })),
];

export const Notifications: React.FC = () => {
  const navigate = useNavigate();
  const notifications = useDoctorStore((s) => s.notifications);
  const markNotificationRead = useDoctorStore((s) => s.markNotificationRead);
  const markAllNotificationsRead = useDoctorStore((s) => s.markAllNotificationsRead);
  const push = useToastStore((s) => s.push);

  const [readFilter, setReadFilter] = useState<ReadFilter>('ALL');
  const [category, setCategory] = useState<'ALL' | DoctorNotificationCategory>('ALL');

  const filtered = useMemo(
    () =>
      notifications
        .filter((n) => (readFilter === 'ALL' ? true : readFilter === 'UNREAD' ? !n.isRead : n.isRead))
        .filter((n) => (category === 'ALL' ? true : n.category === category))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [notifications, readFilter, category]
  );

  const unread = notifications.filter((n) => !n.isRead).length;
  const announcements = notifications.filter((n) => n.category === 'ADMIN_ANNOUNCEMENT').length;
  const verificationUpdates = notifications.filter((n) => n.category === 'VERIFICATION_UPDATE').length;

  const openNotification = (notification: DoctorNotification) => {
    markNotificationRead(notification.id);
    if (notification.link) navigate(notification.link);
  };

  const markAll = () => {
    markAllNotificationsRead();
    push({ variant: 'success', title: 'All notifications read', message: 'Your clinical inbox has been cleared.' });
  };

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Clinical inbox"
        title="Notifications"
        subtitle="Appointment activity, verification updates and platform announcements in one place."
        actions={
          <Button size="sm" variant="outline" onClick={markAll} disabled={unread === 0} leftIcon={<CheckCheck className="w-3.5 h-3.5" />}>
            Mark all read
          </Button>
        }
      />

      <div className="mb-4">
        <DemoNotice>Notifications are local mock entries. Marking them read does not sync to a server.</DemoNotice>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <DoctorStatCard label="Total" value={notifications.length} icon={Bell} tone="forest" />
        <DoctorStatCard label="Unread" value={unread} icon={BellRing} tone="amber" />
        <DoctorStatCard label="Announcements" value={announcements} icon={Megaphone} tone="teal" />
        <DoctorStatCard label="Verification updates" value={verificationUpdates} icon={ShieldCheck} tone="mint" />
      </div>

      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center rounded-sm border border-surface-border bg-white p-0.5 w-fit">
            {([
              { key: 'ALL', label: `All (${notifications.length})` },
              { key: 'UNREAD', label: `Unread (${unread})` },
              { key: 'READ', label: `Read (${notifications.length - unread})` },
            ] as { key: ReadFilter; label: string }[]).map((item) => (
              <button
                key={item.key}
                onClick={() => setReadFilter(item.key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                  readFilter === item.key ? 'bg-forest text-white' : 'text-ink-muted hover:text-forest'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="w-full sm:max-w-xs flex items-center gap-2">
            <Filter className="w-4 h-4 text-ink-muted shrink-0" />
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value as 'ALL' | DoctorNotificationCategory)}
              options={categoryOptions}
              aria-label="Filter by category"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Bell className="w-8 h-8" />}
            title="No notifications"
            description="You are all caught up for the selected filter."
          />
        ) : (
          <div className="space-y-2">
            {filtered.map((notification) => (
              <div
                key={notification.id}
                role="button"
                tabIndex={0}
                onClick={() => openNotification(notification)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openNotification(notification); } }}
                className={`w-full text-left rounded-sm border p-3 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
                  notification.isRead
                    ? 'border-surface-border bg-white hover:border-teal/40'
                    : 'border-teal/40 bg-surface-highlight/50 hover:bg-surface-highlight'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className={`p-1.5 rounded-sm shrink-0 ${notification.isRead ? 'bg-surface-base text-ink-muted' : 'bg-mint-soft text-forest'}`}>
                      {notification.category === 'ADMIN_ANNOUNCEMENT' ? <Megaphone className="w-4 h-4" /> : notification.category === 'VERIFICATION_UPDATE' ? <ShieldCheck className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-semibold text-ink">{notification.title}</p>
                        <Badge variant="neutral" size="sm">{CATEGORY_LABELS[notification.category]}</Badge>
                        {!notification.isRead && <span className="w-1.5 h-1.5 rounded-full bg-teal" aria-label="Unread" />}
                      </div>
                      <p className="text-[11px] text-ink-muted mt-0.5">{notification.message}</p>
                      <p className="text-[10px] text-ink-muted mt-1">{formatDateTime(notification.createdAt)}</p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {notification.link && <span className="text-[10px] font-medium text-teal">Open</span>}
                    {!notification.isRead && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); markNotificationRead(notification.id); }}
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-ink-muted hover:text-forest cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
