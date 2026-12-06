import { apiClient, USE_MOCK } from './apiClient';
import { SystemSettings } from '../types';
import { MOCK_SYSTEM_SETTINGS, MOCK_AUDIT_LOGS } from './mockData';
import {
  DEFAULT_FLUID_CONFIG,
  FluidThemeSystemConfig,
  loadStoredFluidConfig,
  saveStoredFluidConfig,
} from '../theme/fluidThemes';

export const adminSettingsService = {
  getSettings: async (): Promise<SystemSettings> => {
    if (USE_MOCK) {
      await new Promise((r) => setTimeout(r, 200));
      return { ...MOCK_SYSTEM_SETTINGS };
    }
    const res = await apiClient.get<SystemSettings>('/admin/settings');
    return res.data;
  },

  updateSettings: async (settings: Partial<SystemSettings>): Promise<SystemSettings> => {
    if (USE_MOCK) {
      await new Promise((r) => setTimeout(r, 400));
      Object.assign(MOCK_SYSTEM_SETTINGS, settings);

      MOCK_AUDIT_LOGS.unshift({
        id: `aud_${Date.now()}`,
        adminId: 'adm_01',
        adminName: 'Dr. Anandamurthy Sharma',
        adminEmail: 'admin@nutrivedha.com',
        action: 'SECURITY_POLICY_UPDATE',
        resource: 'SETTINGS',
        timestamp: new Date().toISOString(),
        ipAddress: '103.21.124.89',
        userAgent: 'Chrome 131',
        status: 'SUCCESS',
        changesSummary: 'Updated platform operational settings and security parameters.',
      });

      return { ...MOCK_SYSTEM_SETTINGS };
    }

    const res = await apiClient.put<SystemSettings>('/admin/settings', settings);
    return res.data;
  },

  toggleMaintenanceMode: async (enabled: boolean, message?: string): Promise<boolean> => {
    if (USE_MOCK) {
      await new Promise((r) => setTimeout(r, 350));
      MOCK_SYSTEM_SETTINGS.maintenanceMode = enabled;
      if (message) MOCK_SYSTEM_SETTINGS.maintenanceMessage = message;

      MOCK_AUDIT_LOGS.unshift({
        id: `aud_${Date.now()}`,
        adminId: 'adm_01',
        adminName: 'Dr. Anandamurthy Sharma',
        adminEmail: 'admin@nutrivedha.com',
        action: 'MAINTENANCE_TOGGLE',
        resource: 'GATEWAY',
        timestamp: new Date().toISOString(),
        ipAddress: '103.21.124.89',
        userAgent: 'Chrome 131',
        status: enabled ? 'WARNING' : 'SUCCESS',
        changesSummary: `Toggled platform maintenance mode: ${enabled ? 'ENABLED' : 'DISABLED'}`,
      });

      return enabled;
    }

    const res = await apiClient.post<{ maintenanceMode: boolean }>('/admin/settings/maintenance', { enabled, message });
    return res.data.maintenanceMode;
  },

  getFluidThemeConfig: async (): Promise<FluidThemeSystemConfig> => {
    if (USE_MOCK) {
      await new Promise((r) => setTimeout(r, 120));
      return loadStoredFluidConfig();
    }
    try {
      const res = await apiClient.get<FluidThemeSystemConfig>('/admin/settings/fluid-themes');
      return saveStoredFluidConfig(res.data);
    } catch {
      return loadStoredFluidConfig();
    }
  },

  saveFluidThemeConfig: async (config: FluidThemeSystemConfig): Promise<FluidThemeSystemConfig> => {
    const saved = saveStoredFluidConfig(config);
    if (USE_MOCK) {
      await new Promise((r) => setTimeout(r, 200));
      MOCK_AUDIT_LOGS.unshift({
        id: `aud_${Date.now()}`,
        adminId: 'adm_01',
        adminName: 'Dr. Anandamurthy Sharma',
        adminEmail: 'admin@nutrivedha.com',
        action: 'CONTENT_PUBLISH',
        resource: 'PUBLIC_FLUID_THEMES',
        timestamp: new Date().toISOString(),
        ipAddress: '103.21.124.89',
        userAgent: 'Chrome 131',
        status: 'SUCCESS',
        changesSummary: `Updated public fluid theme animation config (mode: ${saved.mode}, enabled: ${saved.enabled}).`,
      });
      return saved;
    }

    const res = await apiClient.put<FluidThemeSystemConfig>('/admin/settings/fluid-themes', saved);
    return saveStoredFluidConfig(res.data);
  },

  resetFluidThemeConfig: async (): Promise<FluidThemeSystemConfig> => {
    const reset = saveStoredFluidConfig(DEFAULT_FLUID_CONFIG);
    if (!USE_MOCK) {
      await apiClient.put('/admin/settings/fluid-themes', reset);
    }
    MOCK_AUDIT_LOGS.unshift({
      id: `aud_${Date.now()}`,
      adminId: 'adm_01',
      adminName: 'Dr. Anandamurthy Sharma',
      adminEmail: 'admin@nutrivedha.com',
      action: 'CONTENT_PUBLISH',
      resource: 'PUBLIC_FLUID_THEMES',
      timestamp: new Date().toISOString(),
      ipAddress: '103.21.124.89',
      userAgent: 'Chrome 131',
      status: 'SUCCESS',
      changesSummary: 'Reset public page fluid color animation themes to NutriVedha defaults.',
    });
    return reset;
  },
};
