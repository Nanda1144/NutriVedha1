import React from 'react';
import { FluidPageTheme, FluidThemeSystemConfig, PublicFluidPageKey } from '../../theme/fluidThemes';
import { FluidSimulation } from './FluidSimulation';

export interface PageFluidThemeContextValue {
  config: FluidThemeSystemConfig;
  activePageKey: PublicFluidPageKey | null;
  activeTheme: FluidPageTheme;
  isFluidRoute: boolean;
  isWarmFluidRoute: boolean;
  isDarkFluidRoute: boolean;
  isFluidActive: boolean;
  simulationRef: React.MutableRefObject<FluidSimulation | null>;
  registerSimulation: (sim: FluidSimulation | null) => void;
}

export const PageFluidTheme: React.FC<{ children: React.ReactNode }>;
export function usePageFluidTheme(): PageFluidThemeContextValue;
