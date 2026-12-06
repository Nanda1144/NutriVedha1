import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Leaf,
  ScanEye,
  UtensilsCrossed,
  Stethoscope,
  Store,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Wind,
  Flame,
  Droplets,
  Sprout,
  Activity,
  HeartPulse,
  Lock,
  Layers
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@shared';
import { Badge } from '@shared';
import { ScrollReveal, StaggerContainer, StaggerItem } from '@shared';
import { AnimatedNumber } from '@shared';

export const Home: React.FC = () => {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [selectedDosha, setSelectedDosha] = useState<'vata' | 'pitta' | 'kapha'>('pitta');

  const doshaProfiles = {
    vata: {
      name: 'Vata (Air & Ether)',
      attributes: 'Light, Cool, Dry, Mobile',
      season: 'Late Autumn & Winter',
      advice: 'Favor warm, unctuous soups, cooked root vegetables, warm sesame oil massage, and grounding circadian routines to soothe restlessness and dry digestion.',
      herbs: 'Ashwagandha, Bala, Cardamom, Licorice',
      element: 'Prana & Movement',
    },
    pitta: {
      name: 'Pitta (Fire & Water)',
      attributes: 'Hot, Sharp, Light, Penetrating',
      season: 'Summer & Early Autumn',
      advice: 'Favor cooling sweet and bitter foods, A2 cow ghee, fresh coconut water, coriander infusions, and moderate physical activity to quell internal heat and acidity.',
      herbs: 'Shatavari, Guduchi, Brahmi, Amalaki',
      element: 'Agni & Transformation',
    },
    kapha: {
      name: 'Kapha (Earth & Water)',
      attributes: 'Heavy, Cold, Moist, Stable',
      season: 'Spring & Wet Seasons',
      advice: 'Favor light, pungent, stimulating spices like fresh ginger, black pepper, and mustard seeds; emphasize vigorous morning movement to clear metabolic stagnation.',
      herbs: 'Trikatu, Tulsi, Guggulu, Pippali',
      element: 'Ojas & Structural Cohesion',
    },
  };

  const faqs = [
    {
      q: 'How does NutriVedha integrate classical Ayurveda with modern clinical AI?',
      a: 'NutriVedha translates validated classical texts (Charaka & Sushruta Samhitas) into structured clinical knowledge graphs. When you record symptoms or dietary habits, our system cross-references dosha imbalances (Prakriti/Vikriti) with Agni metabolism states to provide safe, non-toxic recommendations verified by practicing Ayurvedic Vaidyas.',
    },
    {
      q: 'Are the AI symptom evaluations considered medical prescriptions?',
      a: 'No. NutriVedha is an intelligent preventive healthcare and wellness companion. The AI assists in constitutional analysis, early symptom triaging, and lifestyle rhythm education. For clinical disorders and customized pharmacological preparations, you can directly connect with verified Vaidyas via integrated video consultation.',
    },
    {
      q: 'How is patient medical information kept confidential?',
      a: 'All diagnostic records, pulse charts, and consultation notes are encrypted at rest with AES-256-GCM authenticated encryption. Your records are never sold, shared with advertising aggregators, or processed without explicit consent.',
    },
    {
      q: 'How do you guarantee the purity of herbs in the marketplace?',
      a: 'Every single herb batch is sourced through direct fair-trade partnerships with certified organic farmer collectives in native botanical habitats (e.g. Kolar, Wayanad, Meghalaya). Batches undergo laboratory ICP-MS testing for heavy metals, pesticides, and microbial counts prior to cold-chain dispatch.',
    },
  ];

  return (
    <div className="space-y-24 pb-24 overflow-hidden relative">
      {/* 1. HERO SECTION */}
      <section className="pt-10 sm:pt-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          {/* Left Column: Editorial Headline & Actions */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-7 space-y-6"
          >
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-sm bg-surface-highlight text-xs font-medium text-forest border border-mint/30">
              <Sparkles className="w-3.5 h-3.5 text-teal" />
              <span>Evidence-Informed Ayurvedic Intelligence</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-display font-semibold text-ink leading-[1.12] tracking-tight">
              Precision Healthcare Rooted in <span className="text-forest underline decoration-teal/30 underline-offset-8">Ayurvedic Wisdom</span>.
            </h1>

            <p className="text-base sm:text-lg text-ink-muted max-w-2xl leading-relaxed">
              Understand your biological constitution (Prakriti), harmonize metabolic digestive fire (Agni), and receive daily circadian nutrition crafted to your personal physiological markers.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link to="/signup">
                <Button size="lg" variant="primary" rightIcon={<ArrowRight className="w-4 h-4 ml-1" />}>
                  Discover Your Dosha
                </Button>
              </Link>
              <Link to="/ai-health/screening">
                <Button variant="outline" size="lg" leftIcon={<ScanEye className="w-4 h-4 text-teal" />}>
                  Try 60s Symptom Scan
                </Button>
              </Link>
            </div>

            {/* Proof Numbers with Smooth In-View Countup */}
            <div className="pt-8 grid grid-cols-3 gap-6 border-t border-surface-border">
              <div>
                <p className="text-2xl font-display font-bold text-forest">
                  <AnimatedNumber value={100} suffix="%" />
                </p>
                <p className="text-xs text-ink-muted mt-0.5 font-medium">NPOP & Jaivik Traceable</p>
              </div>
              <div>
                <p className="text-2xl font-display font-bold text-forest">
                  AES-256
                </p>
                <p className="text-xs text-ink-muted mt-0.5 font-medium">Encrypted Medical Vault</p>
              </div>
              <div>
                <p className="text-2xl font-display font-bold text-forest">
                  <AnimatedNumber value={24} suffix="/7" />
                </p>
                <p className="text-xs text-ink-muted mt-0.5 font-medium">AI Clinical Triage</p>
              </div>
            </div>
          </motion.div>

          {/* Right Column: Interactive Constitutional Explorer (Unslop Architectural Card) */}
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-5"
          >
            <div className="bg-white rounded-sm p-6 border border-surface-border shadow-earth-md space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-surface-border">
                <div className="flex items-center gap-2">
                  <Leaf className="w-4 h-4 text-forest" />
                  <span className="text-xs font-semibold uppercase tracking-wider text-ink">Constitutional Explorer</span>
                </div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-teal bg-surface-highlight px-2 py-0.5 rounded-sm">
                  Interactive Preview
                </span>
              </div>

              {/* Dosha Selector Buttons — Crisp Rectangular Tabs */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedDosha('vata')}
                  className={`p-2.5 rounded-sm border text-center transition-colors cursor-pointer ${
                    selectedDosha === 'vata'
                      ? 'bg-teal-soft border-teal text-teal font-semibold'
                      : 'bg-surface-base border-surface-border text-ink hover:border-mint'
                  }`}
                >
                  <Wind className="w-4 h-4 mx-auto mb-1 text-teal" />
                  <span className="text-xs block">Vata</span>
                  <span className="text-[10px] text-ink-muted block">Air / Ether</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedDosha('pitta')}
                  className={`p-2.5 rounded-sm border text-center transition-colors cursor-pointer ${
                    selectedDosha === 'pitta'
                      ? 'bg-amber-50 border-amber-500 text-amber-800 font-semibold'
                      : 'bg-surface-base border-surface-border text-ink hover:border-mint'
                  }`}
                >
                  <Flame className="w-4 h-4 mx-auto mb-1 text-amber-600" />
                  <span className="text-xs block">Pitta</span>
                  <span className="text-[10px] text-ink-muted block">Fire / Water</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedDosha('kapha')}
                  className={`p-2.5 rounded-sm border text-center transition-colors cursor-pointer ${
                    selectedDosha === 'kapha'
                      ? 'bg-mint-soft border-forest text-forest font-semibold'
                      : 'bg-surface-base border-surface-border text-ink hover:border-mint'
                  }`}
                >
                  <Droplets className="w-4 h-4 mx-auto mb-1 text-forest" />
                  <span className="text-xs block">Kapha</span>
                  <span className="text-[10px] text-ink-muted block">Earth / Water</span>
                </button>
              </div>

              {/* Dynamic Constitutional Insights with Smooth Cross-Fade */}
              <AnimatePresence mode="wait">
                <motion.div
                  key={selectedDosha}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2 }}
                  className="p-4 rounded-sm bg-surface-base border border-surface-border space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-ink">{doshaProfiles[selectedDosha].name}</p>
                    <span className="text-[10px] text-ink-muted font-medium">{doshaProfiles[selectedDosha].season}</span>
                  </div>
                  <p className="text-xs text-ink-muted leading-relaxed">
                    {doshaProfiles[selectedDosha].advice}
                  </p>
                  <div className="pt-2 border-t border-surface-border flex items-center justify-between text-[11px]">
                    <span className="text-ink-muted">Synergistic Botanicals:</span>
                    <span className="font-medium text-forest">{doshaProfiles[selectedDosha].herbs}</span>
                  </div>
                </motion.div>
              </AnimatePresence>

              <Link to="/signup" className="block text-center text-xs font-semibold text-teal hover:underline pt-1">
                Complete your personalized Prakriti questionnaire →
              </Link>
            </div>
          </motion.div>
        </div>
      </section>

      {/* 2. PLATFORM ARCHITECTURE PILLARS (Staggered Scroll Reveal) */}
      <section className="bg-surface-base py-20 border-y border-surface-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <ScrollReveal className="text-center max-w-2xl mx-auto space-y-3">
            <span className="text-xs font-semibold uppercase tracking-widest text-teal">Holistic Ecosystem</span>
            <h2 className="text-3xl font-display font-semibold text-ink">Built for End-to-End Health Sovereignty</h2>
            <p className="text-sm text-ink-muted leading-relaxed">
              NutriVedha unifies constitutional assessment, clinical telehealth, daily nutrition, and farm-traceable botanicals into one coherent journey.
            </p>
          </ScrollReveal>

          <StaggerContainer className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <StaggerItem>
              <div className="bg-white rounded-sm p-6 space-y-4 border border-surface-border shadow-earth-sm hover:border-mint transition-colors h-full flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="w-9 h-9 rounded-sm bg-surface-base flex items-center justify-center text-forest border border-surface-border">
                    <ScanEye className="w-4 h-4 text-teal" />
                  </div>
                  <h3 className="text-base font-display font-semibold text-ink">AI Symptom & Pulse Triaging</h3>
                  <p className="text-xs text-ink-muted leading-relaxed">
                    Describe concerns or upload symptom imagery. Our Ayurvedic inference model maps observations to classical Nidana diagnostic principles with fail-safe boundaries.
                  </p>
                </div>
                <div className="pt-3 border-t border-surface-border">
                  <Link to="/ai-health/screening" className="inline-flex items-center text-xs font-semibold text-teal hover:underline gap-1">
                    Explore Symptom Scan <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </StaggerItem>

            <StaggerItem>
              <div className="bg-white rounded-sm p-6 space-y-4 border border-surface-border shadow-earth-sm hover:border-mint transition-colors h-full flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="w-9 h-9 rounded-sm bg-surface-base flex items-center justify-center text-forest border border-surface-border">
                    <UtensilsCrossed className="w-4 h-4 text-teal" />
                  </div>
                  <h3 className="text-base font-display font-semibold text-ink">Circadian Ahara & Dinacharya</h3>
                  <p className="text-xs text-ink-muted leading-relaxed">
                    Nutritional plans attuned to your Agni rhythm and seasonal transitions (*Ritucharya*). Complete with local seasonal alternatives and pantry grocery lists.
                  </p>
                </div>
                <div className="pt-3 border-t border-surface-border">
                  <Link to="/nutrition/planner" className="inline-flex items-center text-xs font-semibold text-teal hover:underline gap-1">
                    View Dietary Philosophy <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </StaggerItem>

            <StaggerItem>
              <div className="bg-white rounded-sm p-6 space-y-4 border border-surface-border shadow-earth-sm hover:border-mint transition-colors h-full flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="w-9 h-9 rounded-sm bg-surface-base flex items-center justify-center text-forest border border-surface-border">
                    <Sprout className="w-4 h-4 text-teal" />
                  </div>
                  <h3 className="text-base font-display font-semibold text-ink">Farm-Gate Herb Traceability</h3>
                  <p className="text-xs text-ink-muted leading-relaxed">
                    Herbs harvested at peak potency from certified organic cultivators. Verified batch-level certificates of analysis and temperature-monitored delivery.
                  </p>
                </div>
                <div className="pt-3 border-t border-surface-border">
                  <Link to="/marketplace" className="inline-flex items-center text-xs font-semibold text-teal hover:underline gap-1">
                    Browse Pure Botanicals <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </StaggerItem>
          </StaggerContainer>
        </div>
      </section>

      {/* 3. FOUR-STEP HEALTHCARE JOURNEY (Numbered Progression) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <ScrollReveal className="text-center max-w-2xl mx-auto space-y-3">
          <span className="text-xs font-semibold uppercase tracking-widest text-teal">Care Methodology</span>
          <h2 className="text-3xl font-display font-semibold text-ink">How NutriVedha Restores Balance</h2>
        </ScrollReveal>

        <StaggerContainer className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            {
              step: '01',
              title: 'Discover Prakriti',
              desc: 'Complete an initial 30-parameter constitutional assessment to establish your lifelong baseline and acute Vikriti imbalance.',
            },
            {
              step: '02',
              title: 'Harmonize Agni',
              desc: 'Adopt daily circadian meal timing and soothing herbal elixirs calibrated to your specific digestive metabolism.',
            },
            {
              step: '03',
              title: 'Clinical Consultation',
              desc: 'Meet verified BAMS Vaidyas through encrypted video calls for pulse interpretation and custom herbal formulations.',
            },
            {
              step: '04',
              title: 'Measure Sustained Vitality',
              desc: 'Track symptom reduction over weeks with encrypted medical records and longitudinal health metrics.',
            },
          ].map((item) => (
            <StaggerItem key={item.step}>
              <div className="bg-white rounded-sm p-6 space-y-3 border border-surface-border shadow-earth-sm h-full">
                <span className="text-2xl font-display font-bold text-teal">{item.step}</span>
                <h4 className="text-base font-semibold text-ink">{item.title}</h4>
                <p className="text-xs text-ink-muted leading-relaxed">{item.desc}</p>
              </div>
            </StaggerItem>
          ))}
        </StaggerContainer>
      </section>

      {/* 4. PRACTITIONER & CLINICAL ENDORSEMENTS */}
      <section className="bg-surface-base py-20 border-y border-surface-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <ScrollReveal className="text-center max-w-2xl mx-auto space-y-2">
            <h3 className="text-2xl sm:text-3xl font-display font-semibold text-ink">Trusted by Patients and Practitioners</h3>
            <p className="text-xs text-ink-muted">Voices from our clinical care network and certified botanical cultivators.</p>
          </ScrollReveal>

          <StaggerContainer className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                name: 'Kavitha Ramachandran',
                role: 'Software Architect, Bengaluru',
                quote: 'The Pitta-pacifying diet completely resolved my afternoon acidity within two weeks. Having meal advice based on simple kitchen herbs rather than generic restrictions made it sustainable.',
              },
              {
                name: 'Dr. Shruti Hegde, BAMS',
                role: 'Senior Ayurvedic Physician, Mysuru',
                quote: 'NutriVedha upholds classical diagnostic principles without compromising on digital privacy. The AES-256 encrypted report vault gives my patients true autonomy over their clinical history.',
              },
              {
                name: 'Mahadev Gowda',
                role: 'Organic Cultivator Collective, Wayanad',
                quote: 'Through the direct farm-gate platform, we supply laboratory-certified organic Ashwagandha and Brahmi directly to patients, ensuring fair pricing and unbroken botanical purity.',
              },
            ].map((t, idx) => (
              <StaggerItem key={idx}>
                <div className="bg-white rounded-sm p-6 space-y-4 border border-surface-border shadow-earth-sm flex flex-col justify-between h-full">
                  <p className="text-xs text-ink italic leading-relaxed">"{t.quote}"</p>
                  <div className="pt-3 border-t border-surface-border">
                    <p className="text-xs font-semibold text-forest">{t.name}</p>
                    <p className="text-[11px] text-ink-muted">{t.role}</p>
                  </div>
                </div>
              </StaggerItem>
            ))}
          </StaggerContainer>
        </div>
      </section>

      {/* 5. FREQUENTLY ASKED QUESTIONS (Smooth Accordion) */}
      <section className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <ScrollReveal className="text-center space-y-2">
          <h3 className="text-2xl sm:text-3xl font-display font-semibold text-ink">Frequently Asked Questions</h3>
          <p className="text-xs text-ink-muted">Clear answers on our clinical technology, privacy safeguards, and sourcing.</p>
        </ScrollReveal>

        <div className="space-y-3">
          {faqs.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <ScrollReveal key={idx} delay={idx * 0.05}>
                <div className="bg-white rounded-sm border border-surface-border overflow-hidden shadow-earth-sm">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full p-4 text-left flex items-center justify-between text-sm font-semibold text-ink hover:bg-surface-base transition-colors cursor-pointer"
                  >
                    <span>{faq.q}</span>
                    {isOpen ? <ChevronUp className="w-4 h-4 text-teal" /> : <ChevronDown className="w-4 h-4 text-ink-muted" />}
                  </button>
                  <AnimatePresence>
                    {isOpen && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <div className="px-4 pb-4 pt-1 text-xs text-ink-muted leading-relaxed border-t border-surface-border">
                          {faq.a}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </ScrollReveal>
            );
          })}
        </div>
      </section>

      {/* 6. HEALTHCARE INVITATION BANNER (Solid Forest Green, Crisp Unslop Geometry) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <ScrollReveal>
          <div className="bg-forest rounded-sm p-8 sm:p-12 text-white text-center space-y-6 shadow-earth-lg border border-forest-light/20">
            <div className="max-w-2xl mx-auto space-y-3">
              <h3 className="text-2xl sm:text-3xl font-display font-semibold text-white">
                Embark on Your Personalized Ayurvedic Journey
              </h3>
              <p className="text-xs sm:text-sm text-surface-base/80 leading-relaxed">
                Create your account in two minutes. Discover your Prakriti, optimize your digestive Agni, and access verified organic botanicals.
              </p>
              <div className="pt-2 flex justify-center">
                <Link to="/signup">
                  <Button variant="secondary" size="lg" className="bg-teal hover:bg-teal-hover text-white">
                    Begin Free Assessment
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </ScrollReveal>
      </section>
    </div>
  );
};
