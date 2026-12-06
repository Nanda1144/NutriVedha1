import React from 'react';

interface BrandLogoProps {
  className?: string;
  alt?: string;
}

/**
 * Canonical NutriVedha brand mark.
 * The image is served from each portal's `public/nutrivedha-logo.png` so the
 * same circular emblem is used in the browser tab and in every portal header.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = 'h-9 w-9',
  alt = 'NutriVedha',
}) => (
  <img
    src="/nutrivedha-logo.png?v=2"
    alt={alt}
    draggable={false}
    className={`${className} object-contain select-none shrink-0`}
  />
);
