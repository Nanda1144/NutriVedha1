import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  ShoppingBag,
  IndianRupee,
  Activity,
  ArrowUpRight,
  TrendingUp,
  Clock,
  ArrowRight,
  Stethoscope,
  Apple,
  Dumbbell,
  Store,
  Truck,
  CalendarClock,
  UserCheck,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Select } from '../components/common/Select';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { adminDashboardService } from '../services/adminDashboardService';
import { useAdminGovernanceStore } from '../store/useAdminGovernanceStore';
import {
  DashboardOverview,
  RegistrationTrendPoint,
  RevenueTrendPoint,
  AdminOrder,
  AuditLog,
  ProviderKind,
} from '../types';

const PROVIDER_ROUTES: Record<ProviderKind, { label: string; path: string; icon: React.ComponentType<{ className?: string }> }> = {
  DOCTOR: { label: 'Doctor', path: '/admin/doctors', icon: Stethoscope },
  NUTRITIONIST: { label: 'Nutritionist', path: '/admin/nutritionists', icon: Apple },
  FITNESS_PARTNER: { label: 'Fitness Partner', path: '/admin/fitness-partners', icon: Dumbbell },
  SELLER: { label: 'Seller', path: '/admin/sellers', icon: Store },
  DELIVERY_PARTNER: { label: 'Delivery Partner', path: '/admin/delivery-partners', icon: Truck },
};

const CHART_COLORS = ['#174D3A', '#286B50', '#75A987', '#C98A2E', '#3A8299'];

export const Dashboard: React.FC = () => {
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [regTrends, setRegTrends] = useState<RegistrationTrendPoint[]>([]);
  const [revTrends, setRevTrends] = useState<RevenueTrendPoint[]>([]);
  const [recentOrders, setRecentOrders] = useState<AdminOrder[]>([]);
  const [recentAudit, setRecentAudit] = useState<AuditLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [range, setRange] = useState('7');

  const { providers, appointments } = useAdminGovernanceStore();

  useEffect(() => {
    let active = true;
    const loadData = async () => {
      setIsLoading(true);
      try {
        const days = Number(range);
        const [ov, reg, rev, ord, aud] = await Promise.all([
          adminDashboardService.getOverviewMetrics(),
          adminDashboardService.getRegistrationTrends(days),
          adminDashboardService.getRevenueTrends(days),
          adminDashboardService.getRecentOrders(5),
          adminDashboardService.getRecentAuditEvents(5),
        ]);
        if (!active) return;
        setOverview(ov);
        setRegTrends(reg);
        setRevTrends(rev);
        setRecentOrders(ord);
        setRecentAudit(aud);
      } catch (e) {
        console.error('Failed to load dashboard data', e);
      } finally {
        if (active) setIsLoading(false);
      }
    };
    loadData();
    return () => {
      active = false;
    };
  }, [range]);

  const pendingProviders = useMemo(() => providers.filter((p) => p.status === 'PENDING'), [providers]);
  const approvedProviders = useMemo(() => providers.filter((p) => p.status === 'APPROVED'), [providers]);
  const pendingAppointments = useMemo(() => appointments.filter((a) => a.status === 'PENDING'), [appointments]);

  const appointmentModes = useMemo(() => {
    const counts: Record<string, number> = { VIDEO: 0, CLINIC: 0, CHAT: 0 };
    appointments.forEach((a) => {
      counts[a.mode] = (counts[a.mode] || 0) + 1;
    });
    return [
      { name: 'Video', value: counts.VIDEO },
      { name: 'Clinic', value: counts.CLINIC },
      { name: 'Chat', value: counts.CHAT },
    ];
  }, [appointments]);

  if (isLoading || !overview) {
    return (
      <div className="py-20">
        <LoadingSpinner size="lg" text="Aggregating platform telemetry..." />
      </div>
    );
  }

  const statCards = [
    {
      title: 'Registered Members',
      value: overview.totalUsers.toLocaleString(),
      subtext: `+${overview.newRegistrationsToday} today · ${overview.userGrowthPct}% MoM`,
      icon: Users,
      path: '/admin/users',
    },
    {
      title: 'Active Providers',
      value: approvedProviders.length.toLocaleString(),
      subtext: `${pendingProviders.length} awaiting verification`,
      icon: UserCheck,
      path: '/admin/doctors',
    },
    {
      title: 'Appointments',
      value: appointments.length.toLocaleString(),
      subtext: `${pendingAppointments.length} awaiting confirmation`,
      icon: CalendarClock,
      path: '/admin/appointments',
    },
    {
      title: 'Total Orders',
      value: overview.totalOrders.toLocaleString(),
      subtext: `${overview.pendingOrders} pending dispatch`,
      icon: ShoppingBag,
      path: '/admin/orders',
    },
    {
      title: 'Gross Revenue',
      value: `₹${(overview.totalRevenue / 100000).toFixed(2)}L`,
      subtext: `+${overview.revenueGrowthPct}% vs prior period`,
      icon: IndianRupee,
      path: '/admin/analytics',
    },
    {
      title: 'System Uptime',
      value: `${overview.systemHealthScore}%`,
      subtext: `${overview.activeServicesCount}/${overview.totalServicesCount} services healthy`,
      icon: Activity,
      path: '/admin/monitoring',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-3 border-b border-surface-border">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest">Dashboard</h1>
          <p className="text-xs text-ink-muted mt-1 max-w-2xl">
            A live overview of members, providers, appointments, commerce and platform health.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="success">All systems nominal</Badge>
          <div className="w-36">
            <Select
              value={range}
              onChange={(e) => setRange(e.target.value)}
              options={[
                { value: '7', label: 'Last 7 days' },
                { value: '30', label: 'Last 30 days' },
                { value: '90', label: 'Last 90 days' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link key={card.title} to={card.path} className="block">
              <Card hoverable className="p-4 space-y-3 h-full">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-ink-muted uppercase tracking-wider">
                    {card.title}
                  </span>
                  <div className="p-2 rounded-lg bg-teal-soft text-forest">
                    <Icon className="w-4 h-4" />
                  </div>
                </div>
                <div>
                  <p className="text-2xl font-bold text-ink tracking-tight">{card.value}</p>
                  <p className="text-[11px] text-ink-muted mt-1 flex items-center gap-1">
                    <TrendingUp className="w-3 h-3 text-state-success" />
                    <span>{card.subtext}</span>
                  </p>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-5 lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-ink">Member Registrations</h3>
              <p className="text-xs text-ink-muted">New patient sign-ups across the selected window</p>
            </div>
            <Link to="/admin/analytics" className="text-xs text-forest font-semibold hover:underline flex items-center gap-1">
              <span>Analytics</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={regTrends}>
                <defs>
                  <linearGradient id="colorTotal" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#286B50" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#286B50" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E4E8DF" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#566157' }} />
                <YAxis tick={{ fontSize: 11, fill: '#566157' }} />
                <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', borderRadius: '10px', border: '1px solid #E4E8DF', fontSize: '12px' }} />
                <Area type="monotone" dataKey="total" stroke="#286B50" strokeWidth={2} fillOpacity={1} fill="url(#colorTotal)" name="Registrations" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-ink">Appointment Modes</h3>
            <p className="text-xs text-ink-muted">Channel split across all bookings</p>
          </div>
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={appointmentModes} dataKey="value" nameKey="name" innerRadius={45} outerRadius={70} paddingAngle={3}>
                  {appointmentModes.map((_, index) => (
                    <Cell key={index} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', borderRadius: '10px', border: '1px solid #E4E8DF', fontSize: '12px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-1.5">
            {appointmentModes.map((mode, index) => (
              <div key={mode.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-ink-muted">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }} />
                  {mode.name}
                </span>
                <span className="font-semibold text-ink">{mode.value}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-ink">Commerce Revenue (₹)</h3>
              <p className="text-xs text-ink-muted">Gross herbal apothecary sales volume</p>
            </div>
            <Link to="/admin/orders" className="text-xs text-forest font-semibold hover:underline flex items-center gap-1">
              <span>Orders</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revTrends}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E4E8DF" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#566157' }} />
                <YAxis tick={{ fontSize: 11, fill: '#566157' }} />
                <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', borderRadius: '10px', border: '1px solid #E4E8DF', fontSize: '12px' }} />
                <Bar dataKey="revenue" fill="#75A987" radius={[4, 4, 0, 0]} name="Revenue (₹)" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Pending approvals */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-ink">Pending Verification Queue</h3>
            <Badge variant="warning">{pendingProviders.length} providers</Badge>
          </div>
          {pendingProviders.length === 0 ? (
            <p className="text-xs text-ink-muted py-6 text-center">No provider applications awaiting review.</p>
          ) : (
            <div className="divide-y divide-surface-border">
              {pendingProviders.slice(0, 5).map((provider) => {
                const meta = PROVIDER_ROUTES[provider.kind];
                const Icon = meta.icon;
                return (
                  <div key={provider.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-teal-soft text-forest flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink truncate">{provider.fullName}</p>
                        <p className="text-[11px] text-ink-muted truncate">{meta.label} · {provider.city}</p>
                      </div>
                    </div>
                    <Link to={meta.path} className="text-[11px] font-semibold text-forest hover:underline shrink-0">
                      Review
                    </Link>
                  </div>
                );
              })}
            </div>
          )}
          <Link to="/admin/appointments" className="flex items-center justify-between pt-3 border-t border-surface-border text-xs">
            <span className="text-ink-muted">Appointments awaiting confirmation</span>
            <span className="font-semibold text-forest flex items-center gap-1">
              {pendingAppointments.length} <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </Link>
        </Card>
      </div>

      {/* Lower split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-ink">Latest Orders</h3>
            <Link to="/admin/orders" className="text-xs text-forest font-semibold hover:underline flex items-center gap-1">
              <span>All orders</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-surface-border">
            {recentOrders.map((order) => (
              <div key={order.id} className="py-3 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold text-ink">{order.orderNumber}</p>
                  <p className="text-ink-muted">{order.customerName} · {order.items.length} items</p>
                </div>
                <div className="text-right space-y-1">
                  <p className="font-bold text-ink">₹{order.totalAmount}</p>
                  <Badge variant={order.status === 'DELIVERED' ? 'success' : order.status === 'SHIPPED' ? 'info' : 'warning'} size="sm">
                    {order.status}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-ink">Recent Audit Events</h3>
            <Link to="/admin/audit-logs" className="text-xs text-forest font-semibold hover:underline flex items-center gap-1">
              <span>Full trail</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-surface-border">
            {recentAudit.map((log) => (
              <div key={log.id} className="py-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-forest">{log.adminName}</span>
                  <span className="text-[10px] text-ink-muted">
                    {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className="text-ink/90">{log.changesSummary}</p>
                <p className="text-[10px] text-ink-muted font-mono">{log.action} · {log.ipAddress}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="flex items-center justify-end gap-1 text-[11px] text-ink-muted">
        <Clock className="w-3.5 h-3.5" />
        <span>Telemetry refreshed just now</span>
      </div>
    </div>
  );
};
