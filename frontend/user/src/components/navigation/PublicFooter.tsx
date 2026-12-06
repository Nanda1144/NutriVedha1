import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Sparkles } from 'lucide-react';
import { APP_URLS, BrandLogo } from '@shared';
import { usePageFluidTheme } from '../fluid/PageFluidTheme';

export const PublicFooter: React.FC = () => {
  const { isDarkFluidRoute, activeTheme } = usePageFluidTheme();
  const accent = isDarkFluidRoute ? activeTheme.navbarAccent : undefined;

  return (
    <footer
      className={`pt-14 pb-8 border-t transition-colors duration-300 ${
        isDarkFluidRoute
          ? 'bg-[#080B12]/95 text-slate-200 border-slate-800'
          : 'bg-forest text-surface-base border-forest-light/20'
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-10 pb-12 border-b border-white/10">
          {/* Brand Info */}
          <div className="space-y-4 md:col-span-1">
            <div className="flex items-center gap-2">
              <BrandLogo className="h-9 w-9" />
              <span className="text-lg font-display font-semibold text-white">NutriVedha</span>
            </div>
            <p className="text-xs text-white/70 leading-relaxed">
              Precision Ayurvedic intelligence bridging classical constitutional diagnosis with modern artificial intelligence, encrypted clinical health vaults, and organic farm-to-home herb supply chains.
            </p>
            <div
              className="flex items-center gap-2 text-xs text-mint font-medium"
              style={accent ? { color: accent } : undefined}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>AES-256 Encrypted Records</span>
            </div>
          </div>

          {/* Clinical & AI Services */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-white mb-4">Ayurvedic AI Services</h4>
            <ul className="space-y-2 text-xs text-white/70">
              <li><Link to="/ai-health/screening" className="hover:text-white transition-colors">AI Disease & Symptom Scan</Link></li>
              <li><Link to="/nutrition/planner" className="hover:text-white transition-colors">7-Day Dosha Diet Planner</Link></li>
              <li><Link to="/nutrition/recipes" className="hover:text-white transition-colors">Ayurvedic Recipe Generator</Link></li>
              <li><Link to="/nutrition/food-analysis" className="hover:text-white transition-colors">Food & Herb Intelligence</Link></li>
              <li><Link to="/health/reports" className="hover:text-white transition-colors">Encrypted Medical Vault</Link></li>
            </ul>
          </div>

          {/* Wellness & Commerce */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-white mb-4">Wellness Ecosystem</h4>
            <ul className="space-y-2 text-xs text-white/70">
              <li><Link to="/doctors" className="hover:text-white transition-colors">Find Verified Ayurvedic Doctors</Link></li>
              <li><Link to="/marketplace" className="hover:text-white transition-colors">Organic Herb Marketplace</Link></li>
              <li><Link to="/fitness" className="hover:text-white transition-colors">Circadian Yoga & Fitness</Link></li>
              <li><Link to="/sign-ai" className="hover:text-white transition-colors">Sign Language Health Assist</Link></li>
              <li><Link to="/ai-health/assistant" className="hover:text-white transition-colors">Vaidya AI Assistant</Link></li>
            </ul>
          </div>

          {/* Important Disclaimers & Ethics */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-white mb-4">Clinical Notice</h4>
            <div className="p-3.5 bg-white/5 rounded-sm border border-white/10 text-[11px] text-white/70 leading-relaxed">
              <p className="font-semibold text-white mb-1 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-mint" style={accent ? { color: accent } : undefined} />
                Preventive Health Platform
              </p>
              NutriVedha provides personalized health intelligence for preventive wellness. It is not an automated medical diagnostic tool. In case of acute or emergency conditions, always seek in-person professional medical evaluation.
            </div>
            <div className="mt-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-white mb-3">Partner Portals</h4>
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-white/70">
                <a href={APP_URLS.doctor} target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">Doctor</a>
                <a href={APP_URLS.nutritionist} target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">Nutritionist</a>
                <a href={APP_URLS.trainer} target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">Trainer</a>
                <a href={APP_URLS.farmer} target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">Farmer</a>
                <a href={APP_URLS.delivery} target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">Delivery</a>
                <a href={APP_URLS.admin} target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">Admin</a>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between text-xs text-white/60 gap-3">
          <p>© {new Date().getFullYear()} NutriVedha Systems. Precision in every grain.</p>
          <div className="flex items-center gap-5">
            <Link to="/about" className="hover:text-white">Philosophy</Link>
            <Link to="/developers" className="hover:text-white">Developers</Link>
            <Link to="/contact" className="hover:text-white">Privacy & Contact</Link>
          </div>
        </div>
      </div>
    </footer>
  );
};
