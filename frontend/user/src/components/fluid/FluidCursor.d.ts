import React from 'react';

export interface FluidCursorProps {
  standalone?: boolean;
  palette?: string[];
  rainbow?: boolean;
}

export const FluidCursor: React.FC<FluidCursorProps>;
export default FluidCursor;
