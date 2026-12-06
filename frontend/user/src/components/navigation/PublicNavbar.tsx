import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X, ArrowRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { BrandLogo, Button } from '@shared';
import { useAuthStore } from '../../store/useAuthStore';
import { usePageFluidTheme } from '../fluid/PageFluidTheme';

export const PublicNavbar: React.FC = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const { isAuthenticated, user } = useAuthStore();
  const { isDarkFluidRoute, activeTheme } = usePageFluidTheme();

  const navLinks = [
    { label: 'Home', path: '/' },
    { label: 'About', path: '/about' },
    { label: 'Services', path: '/services' },
    { label: 'Developers', path: '/developers' },
    { label: 'Contact', path: '/contact' },
  ];

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  };

  // Solid, visually stable navigation bar (no fluid animation or gradient inside navbar)
  const navBg = isDarkFluidRoute ? activeTheme.navbarBg || '#080B12' : '#174D3A';
  const navBorder = isDarkFluidRoute ? activeTheme.navbarBorder || '#1E293B' : '#0F3527';
  const navAccent = isDarkFluidRoute ? activeTheme.navbarAccent : '#93BE9F';
  const navCtaBg = isDarkFluidRoute ? activeTheme.navbarCtaBg : '#FFFFFF';
  const navCtaText = isDarkFluidRoute ? activeTheme.navbarCtaText : '#174D3A';

  return (
    <header
      data-nv-navbar="true"
      className="fixed top-0 left-0 right-0 z-50 border-b shadow-earth-sm transition-colors duration-300"
      style={{ backgroundColor: navBg, borderColor: navBorder }}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-[72px] flex items-center justify-between">
        {/* Brand Logo */}
        <Link to="/" className="flex items-center gap-2.5 group">
          <BrandLogo className="h-9 w-9 sm:h-10 sm:w-10" />
          <div>
            <span className="text-lg font-display font-semibold text-white tracking-tight">NutriVedha</span>
            <span
              className="block text-[10px] uppercase tracking-wider font-medium opacity-90"
              style={{ color: navAccent }}
            >
              Ayurvedic Intelligence
            </span>
          </div>
        </Link>

        {/* Desktop Navigation */}
        <nav className="hidden md:flex items-center gap-8" aria-label="Main navigation">
          {navLinks.map((link) => (
            <Link
              key={link.path}
              to={link.path}
              className={`text-xs font-medium uppercase tracking-wider transition-colors relative py-1 ${
                isActive(link.path)
                  ? 'text-white font-semibold'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              {link.label}
              {isActive(link.path) && (
                <motion.div
                  layoutId="activePublicNav"
                  className="absolute bottom-0 left-0 right-0 h-0.5"
                  style={{ backgroundColor: navAccent }}
                  transition={{ duration: 0.2 }}
                />
              )}
            </Link>
          ))}
        </nav>

        {/* CTA Actions */}
        <div className="hidden md:flex items-center gap-3">
          {isAuthenticated ? (
            <Link to="/dashboard">
              <Button
                size="sm"
                variant="primary"
                className="!border-0 font-semibold hover:opacity-95"
                style={{ backgroundColor: navCtaBg, color: navCtaText }}
                rightIcon={<ArrowRight className="w-3.5 h-3.5 ml-1" />}
              >
                Workspace ({user?.fullName.split(' ')[0]})
              </Button>
            </Link>
          ) : (
            <>
              <Link to="/login">
                <Button
                  variant="outline"
                  size="sm"
                  className="!bg-white/5 !text-white !border-white/20 hover:!bg-white/10"
                >
                  Sign In
                </Button>
              </Link>
              <Link to="/signup">
                <Button
                  size="sm"
                  variant="primary"
                  className="!border-0 font-semibold hover:opacity-95"
                  style={{ backgroundColor: navCtaBg, color: navCtaText }}
                >
                  Get Started
                </Button>
              </Link>
            </>
          )}
        </div>

        {/* Mobile Menu Toggle */}
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="md:hidden p-2 rounded-sm text-white hover:bg-white/10 transition-colors cursor-pointer"
          aria-label="Toggle navigation menu"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Drawer with smooth enter/exit */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className={`md:hidden border-b px-4 pt-3 pb-6 space-y-2 overflow-hidden shadow-earth-md ${
              isDarkFluidRoute
                ? 'bg-[#0D1220] border-slate-800 text-slate-100'
                : 'bg-white border-surface-border text-ink'
            }`}
          >
            {navLinks.map((link) => (
              <Link
                key={link.path}
                to={link.path}
                onClick={() => setMobileMenuOpen(false)}
                className={`block px-3 py-2 rounded-sm text-xs font-medium uppercase tracking-wider ${
                  isDarkFluidRoute
                    ? isActive(link.path)
                      ? 'bg-[#151B2A] text-white font-semibold'
                      : 'text-slate-300 hover:bg-[#111827]'
                    : isActive(link.path)
                      ? 'bg-surface-highlight text-forest font-semibold'
                      : 'text-ink hover:bg-surface-base'
                }`}
                style={isDarkFluidRoute && isActive(link.path) ? { color: navAccent } : undefined}
              >
                {link.label}
              </Link>
            ))}
            <div
              className={`pt-3 border-t flex flex-col gap-2 ${
                isDarkFluidRoute ? 'border-slate-800' : 'border-surface-border'
              }`}
            >
              {isAuthenticated ? (
                <Link to="/dashboard" onClick={() => setMobileMenuOpen(false)}>
                  <Button
                    className="w-full"
                    style={{ backgroundColor: navCtaBg, color: navCtaText }}
                  >
                    Open User Dashboard
                  </Button>
                </Link>
              ) : (
                <>
                  <Link to="/login" onClick={() => setMobileMenuOpen(false)}>
                    <Button
                      variant="outline"
                      className={`w-full ${
                        isDarkFluidRoute ? '!bg-[#111827] !text-white !border-slate-700' : ''
                      }`}
                    >
                      Sign In
                    </Button>
                  </Link>
                  <Link to="/signup" onClick={() => setMobileMenuOpen(false)}>
                    <Button
                      className="w-full"
                      style={{ backgroundColor: navCtaBg, color: navCtaText }}
                    >
                      Create Free Account
                    </Button>
                  </Link>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
};
