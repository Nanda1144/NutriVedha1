export interface FluidSimulationOptions {
  mode?: string;
  cursorRainbow?: boolean;
  flowSpeed?: number;
  fluidIntensity?: number;
  curlStrength?: number;
  splashForce?: number;
  dyeDissipation?: number;
  velocityDissipation?: number;
  useContainerSize?: boolean;
  palette?: string[];
}

export class FluidSimulation {
  readonly backend: 'webgl' | 'canvas2d';
  constructor(canvas: HTMLCanvasElement, initialOptions?: FluidSimulationOptions);
  emitPointerMove(normX: number, normY: number, vx: number, vy: number, speedFactor?: number): void;
  emitHoverSwirl(normX: number, normY: number): void;
  splashAt(normX: number, normY: number, options?: { force?: number; lobes?: number; palette?: string[] }): void;
  setOptions(next?: Partial<FluidSimulationOptions>): void;
  setPaused(paused: boolean): void;
  resize(): void;
  destroy(): void;
}
