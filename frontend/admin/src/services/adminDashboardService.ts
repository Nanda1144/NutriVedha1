import { apiClient, USE_MOCK } from './apiClient';
import {
  DashboardOverview,
  RegistrationTrendPoint,
  RevenueTrendPoint,
  AdminOrder,
  AuditLog,
  MicroserviceStatus
} from '../types';
import {
  MOCK_DASHBOARD_OVERVIEW,
  MOCK_REGISTRATION_TRENDS,
  MOCK_REVENUE_TRENDS,
  MOCK_ORDERS,
  MOCK_AUDIT_LOGS,
  MOCK_MICROSERVICES
} from './mockData';

const buildRegistrationSeries = (days: number): RegistrationTrendPoint[] => {
  if (days <= 7) return [...MOCK_REGISTRATION_TRENDS];
  const series: RegistrationTrendPoint[] = [];
  const anchor = new Date(2026, 10, 22);
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = new Date(anchor);
    date.setDate(date.getDate() - i);
    const total = 52 + Math.round(26 * Math.sin((days - i) / 3.2)) + ((days - i) * 7) % 29;
    series.push({
      date: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      total,
      active: Math.round(total * 0.9),
    });
  }
  return series;
};

const buildRevenueSeries = (days: number): RevenueTrendPoint[] => {
  if (days <= 7) return [...MOCK_REVENUE_TRENDS];
  const series: RevenueTrendPoint[] = [];
  const anchor = new Date(2026, 10, 22);
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = new Date(anchor);
    date.setDate(date.getDate() - i);
    const orders = 28 + Math.round(30 * Math.sin((days - i) / 4.5)) + ((days - i) * 3) % 21;
    series.push({
      date: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      revenue: orders * (1050 + ((days - i) * 37) % 420),
      orders,
    });
  }
  return series;
};

export const adminDashboardService = {
  getOverviewMetrics: async (): Promise<DashboardOverview> => {
    if (USE_MOCK) {
      await new Promise((r) => setTimeout(r, 300));
      return { ...MOCK_DASHBOARD_OVERVIEW };
    }
    const res = await apiClient.get<DashboardOverview>('/admin/dashboard/metrics');
    return res.data;
  },

  getRegistrationTrends: async (days: number = 7): Promise<RegistrationTrendPoint[]> => {
    if (USE_MOCK) {
      await new Promise((r) => setTimeout(r, 300));
      return buildRegistrationSeries(days);
    }
    const res = await apiClient.get<RegistrationTrendPoint[]>(`/admin/dashboard/registration-trends?days=${days}`);
    return res.data;
  },

  getRevenueTrends: async (days: number = 7): Promise<RevenueTrendPoint[]> => {
    if (USE_MOCK) {
      await new Promise((r) => setTimeout(r, 300));
      return buildRevenueSeries(days);
    }
    const res = await apiClient.get<RevenueTrendPoint[]>(`/admin/dashboard/revenue-trends?days=${days}`);
    return res.data;
  },

  getRecentOrders: async (limit: number = 5): Promise<AdminOrder[]> => {
    if (USE_MOCK) {
      await new Promise((r) => setTimeout(r, 200));
      return MOCK_ORDERS.slice(0, limit);
    }
    const res = await apiClient.get<AdminOrder[]>(`/admin/orders?limit=${limit}`);
    return res.data;
  },

  getRecentAuditEvents: async (limit: number = 5): Promise<AuditLog[]> => {
    if (USE_MOCK) {
      await new Promise((r) => setTimeout(r, 200));
      return MOCK_AUDIT_LOGS.slice(0, limit);
    }
    const res = await apiClient.get<AuditLog[]>(`/admin/audit-logs?limit=${limit}`);
    return res.data;
  },

  getServicesHealthSummary: async (): Promise<MicroserviceStatus[]> => {
    if (USE_MOCK) {
      await new Promise((r) => setTimeout(r, 200));
      return [...MOCK_MICROSERVICES];
    }
    const res = await apiClient.get<MicroserviceStatus[]>('/admin/monitoring/services');
    return res.data;
  },
};
