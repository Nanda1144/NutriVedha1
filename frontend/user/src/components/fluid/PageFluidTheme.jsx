import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import apiClient, { isMockEnabled } from '../../services/apiClient';
import {
  DEFAULT_FLUID_CONFIG,
  DEFAULT_PAGE_THEMES,
  FLUID_THEME_CHANNEL_NAME,
  FLUID_THEME_STORAGE_KEY,
  FLUID_THEME_SYNC_PARAM,
  decodeFluidConfigFromUrl,
  loadStoredFluidConfig,
  matchPublicFluidRoute,
  mergeFluidConfig,
  saveStoredFluidConfig,
} from '../../theme/fluidThemes';

const PageFluidThemeContext = createContext(null);

export const PageFluidTheme = ({ children }) => {
  const location = useLocation();
  const [config, setConfig] = useState(() => {
    if (typeof window !== 'undefined') {
      const fromUrl = decodeFluidConfigFromUrl(window.location.search);
      if (fromUrl) {
        saveStoredFluidConfig(fromUrl);
        return fromUrl;
      }
    }
    return loadStoredFluidConfig();
  });

  // Imperative reference so mousemove/autonomous updates bypass React state re-renders
  const simulationRef = useRef(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const decoded = decodeFluidConfigFromUrl(location.search);
    if (decoded) {
      saveStoredFluidConfig(decoded);
      setConfig(decoded);
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete(FLUID_THEME_SYNC_PARAM);
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      } catch {
        // Ignore URL cleanup error
      }
    }
  }, [location.search]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onStorage = (e) => {
      if (e.key === FLUID_THEME_STORAGE_KEY) {
        setConfig(loadStoredFluidConfig());
      }
    };
    window.addEventListener('storage', onStorage);

    let channel = null;
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel(FLUID_THEME_CHANNEL_NAME);
      channel.onmessage = (event) => {
        if (event?.data?.type === 'FLUID_CONFIG_UPDATED' && event.data.payload) {
          setConfig(mergeFluidConfig(event.data.payload));
        }
      };
    }

    if (!isMockEnabled()) {
      apiClient
        .get('/public/fluid-themes')
        .then((res) => {
          if (res?.data && res.data.pages) {
            const merged = mergeFluidConfig(res.data);
            setConfig(merged);
            saveStoredFluidConfig(merged);
          }
        })
        .catch(() => {
          // Graceful fallback to local configuration
        });
    }

    return () => {
      window.removeEventListener('storage', onStorage);
      if (channel) channel.close();
    };
  }, []);

  const activePageKey = useMemo(
    () => matchPublicFluidRoute(location.pathname),
    [location.pathname]
  );

  const activeTheme = useMemo(() => {
    if (!activePageKey) return DEFAULT_PAGE_THEMES.home;
    return config.pages[activePageKey] || DEFAULT_PAGE_THEMES[activePageKey] || DEFAULT_PAGE_THEMES.home;
  }, [activePageKey, config]);

  const isFluidRoute = Boolean(activePageKey);
  const isWarmFluidRoute = Boolean(isFluidRoute && activeTheme.warm === true);
  const isDarkFluidRoute = Boolean(isFluidRoute && !isWarmFluidRoute);
  const isFluidActive = Boolean(isFluidRoute && config.enabled && activeTheme.enabled !== false);

  const registerSimulation = useCallback((sim) => {
    simulationRef.current = sim;
  }, []);

  const value = useMemo(
    () => ({
      config,
      activePageKey,
      activeTheme,
      isFluidRoute,
      isWarmFluidRoute,
      isDarkFluidRoute,
      isFluidActive,
      simulationRef,
      registerSimulation,
    }),
    [config, activePageKey, activeTheme, isFluidRoute, isWarmFluidRoute, isDarkFluidRoute, isFluidActive, registerSimulation]
  );

  return (
    <PageFluidThemeContext.Provider value={value}>
      {children}
    </PageFluidThemeContext.Provider>
  );
};

export function usePageFluidTheme() {
  const ctx = useContext(PageFluidThemeContext);
  if (!ctx) {
    return {
      config: DEFAULT_FLUID_CONFIG,
      activePageKey: null,
      activeTheme: DEFAULT_PAGE_THEMES.home,
      isFluidRoute: false,
      isWarmFluidRoute: false,
      isDarkFluidRoute: false,
      isFluidActive: false,
      simulationRef: { current: null },
      registerSimulation: () => {},
    };
  }
  return ctx;
}
