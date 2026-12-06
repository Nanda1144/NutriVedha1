import React from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { PublicNavbar } from '../components/navigation/PublicNavbar';
import { PublicFooter } from '../components/navigation/PublicFooter';
import { PageTransition, ToastContainer } from '@shared';
import { FluidBackground } from '../components/fluid/FluidBackground';
import { FluidCursor } from '../components/fluid/FluidCursor';
import { CardHoverEffect } from '../components/motion/CardHoverEffect';
import { usePageFluidTheme } from '../components/fluid/PageFluidTheme';

export const PublicLayout: React.FC = () => {
  const location = useLocation();
  const { isDarkFluidRoute, isWarmFluidRoute, activeTheme } = usePageFluidTheme();
  const isFluidStyledRoute = isDarkFluidRoute || isWarmFluidRoute;

  return (
    <div
      className={`min-h-screen flex flex-col relative ${
        isDarkFluidRoute
          ? 'nv-dark-fluid bg-transparent text-slate-100'
          : isWarmFluidRoute
            ? 'nv-warm-fluid bg-transparent'
            : 'bg-surface-base'
      }`}
      style={
        isFluidStyledRoute
          ? ({
              '--nv-fluid-accent': activeTheme.navbarAccent,
              '--nv-fluid-primary': activeTheme.palette[0],
              '--nv-fluid-cta-bg': activeTheme.navbarCtaBg,
              '--nv-fluid-cta-text': activeTheme.navbarCtaText,
            } as React.CSSProperties)
          : undefined
      }
    >
      {/* WebGL fluid simulation & pointer cursor (dark public pages + warm Login/Signup) */}
      <FluidBackground />
      <FluidCursor />
      <CardHoverEffect />

      {/* Solid Fixed Navigation Bar */}
      <PublicNavbar />

      {/* Main Content Layer above fluid canvas with fixed-header offset */}
      <main className="flex-1 relative z-10 pt-16 sm:pt-[72px]">
        <PageTransition key={location.pathname}>
          <Outlet />
        </PageTransition>
      </main>

      <div className="relative z-10">
        <PublicFooter />
      </div>
      <ToastContainer />
    </div>
  );
};
