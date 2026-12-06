import React, { useState } from 'react';
import {
  Sprout,
  Calendar,
  Truck,
  Plus,
  CheckCircle2,
  MapPin
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { useToastStore } from '@shared';

export const FarmerWorkspace: React.FC = () => {
  const [selectedLot, setSelectedLot] = useState<number>(1);
  const pushToast = useToastStore((s) => s.push);

  const harvestLots = [
    {
      id: 1,
      botanicalName: 'Withania somnifera (Ashwagandha)',
      commonName: 'Nagori Grade-A Ashwagandha Root',
      lotNumber: 'LOT-KER-2026-88',
      harvestDate: '14 Nov 2026',
      farmLocation: 'Wayanad Agro-Forestry Reserve (Altitude: 920m)',
      certStatus: 'NPOP & Jaivik Bharat Certified',
      bioactiveYield: 'Withanolides: 5.4% (Standard: >2.5%)',
      moistureContent: '6.8% (Target < 8.0%)',
      purityTest: 'ICP-MS Heavy Metal Clear (Lead < 0.1 ppm, Mercury ND)',
      status: 'Ready for Cold-Chain Dispatch',
      batchWeight: '450 kg',
    },
    {
      id: 2,
      botanicalName: 'Curcuma longa (Lakadong Turmeric)',
      commonName: 'Jaintia Hills High-Curcumin Rhizome',
      lotNumber: 'LOT-MEG-2026-14',
      harvestDate: '08 Nov 2026',
      farmLocation: 'Jaintia Hills Terrace Cooperative, Meghalaya',
      certStatus: 'Jaivik Bharat Certified',
      bioactiveYield: 'Curcuminoid: 7.9% (Standard: 3-5%)',
      moistureContent: '7.2%',
      purityTest: 'Aflatoxin & Microbial Clear',
      status: 'Solar Dehydration Final Phase',
      batchWeight: '820 kg',
    },
    {
      id: 3,
      botanicalName: 'Bacopa monnieri (Brahmi)',
      commonName: 'Wetland Harvested Brahmi Herb',
      lotNumber: 'LOT-KER-2026-03',
      harvestDate: '22 Nov 2026',
      farmLocation: 'Periyar River Basin Organics, Kerala',
      certStatus: 'NPOP In-Conversion (Year 3)',
      bioactiveYield: 'Bacosides A & B: 8.2%',
      moistureContent: '9.1%',
      purityTest: 'Laboratory ICP-MS in Progress',
      status: 'Quality Quarantine',
      batchWeight: '200 kg',
    },
  ];

  const currentLot = harvestLots.find(l => l.id === selectedLot) || harvestLots[0];

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Header Banner — Crisp Geometric Unslop Architecture */}
      <div className="bg-white rounded-sm p-6 border border-surface-border shadow-earth-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-sm bg-forest text-white flex items-center justify-center shadow-earth-sm">
            <Sprout className="w-5 h-5 text-mint-light" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-display font-semibold text-ink">Organic Cultivator Hub</h1>
              <span className="px-2 py-0.5 rounded-sm bg-surface-highlight text-forest text-[11px] font-semibold border border-mint/40">
                FPO Reg: KA-FPO-4482
              </span>
            </div>
            <p className="text-xs text-ink-muted mt-0.5">
              Mahadev Gowda • Wayanad Botanical Collective • 3 Certified Organic Parcels (42 Acres)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            leftIcon={<Plus className="w-3.5 h-3.5 text-mint-light" />}
            onClick={() =>
              pushToast({
                variant: 'info',
                title: 'New harvest lot',
                message: 'Lot registration is a demo action in this frontend phase.',
              })
            }
          >
            Register New Harvest Lot
          </Button>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left 5 Cols: Harvest Lots List */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Active Harvest Lots</h2>
            <span className="text-[11px] text-teal font-medium">Autumn 2026 Season</span>
          </div>

          <div className="space-y-2.5">
            {harvestLots.map((lot) => {
              const isSelected = lot.id === selectedLot;
              return (
                <div
                  key={lot.id}
                  onClick={() => setSelectedLot(lot.id)}
                  className={`p-4 rounded-sm border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-white border-forest shadow-earth-sm'
                      : 'bg-white border-surface-border hover:border-mint'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">{lot.commonName}</p>
                      <p className="text-[11px] text-ink-muted italic">{lot.botanicalName}</p>
                    </div>
                    <span className="text-[10px] font-semibold text-forest bg-surface-highlight px-2 py-0.5 rounded-sm border border-mint/30">
                      {lot.batchWeight}
                    </span>
                  </div>

                  <p className="text-xs text-forest font-medium mt-2">
                    {lot.bioactiveYield}
                  </p>

                  <div className="mt-3 pt-2.5 border-t border-surface-border flex items-center justify-between text-[11px]">
                    <span className="text-ink-muted flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-teal" /> {lot.harvestDate}
                    </span>
                    <span className="text-teal font-semibold">
                      {lot.lotNumber}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right 7 Cols: Botanical Lot Dossier */}
        <div className="lg:col-span-7 space-y-6">
          <Card className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-surface-border">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-display font-semibold text-ink">{currentLot.commonName}</h3>
                  <Badge variant="success" size="sm">{currentLot.certStatus}</Badge>
                </div>
                <p className="text-xs text-ink-muted mt-0.5">
                  Lot: {currentLot.lotNumber} • Harvested {currentLot.harvestDate}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Truck className="w-3.5 h-3.5" />}
                  onClick={() =>
                    pushToast({
                      variant: 'success',
                      title: 'Dispatch scheduled',
                      message: `${currentLot.lotNumber} is queued for cold-chain pickup.`,
                    })
                  }
                >
                  Dispatch to Cold Hub
                </Button>
              </div>
            </div>

            {/* Farm Origin & Soil Data */}
            <div className="p-3.5 bg-surface-base rounded-sm border border-surface-border space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                <MapPin className="w-4 h-4 text-forest" />
                <span>Geographical Provenance & Agrarian Soil Health</span>
              </div>
              <p className="text-xs text-ink-muted leading-relaxed">
                Cultivated on bio-diverse Western Ghats red loamy soil, enriched with cow dung, neem cake, and Jeevamrutha bio-fertilizers. Zero synthetic pesticide residue.
              </p>
              <div className="pt-2 border-t border-surface-border flex items-center justify-between text-[11px] text-ink-muted">
                <span>Location: {currentLot.farmLocation}</span>
                <span className="text-forest font-semibold">Moisture: {currentLot.moistureContent}</span>
              </div>
            </div>

            {/* Certified Lab ICP-MS Testing Analysis */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-ink">Lab Purity & Assay (ICP-MS)</span>
                <span className="text-[11px] text-forest font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 text-forest" /> NABL Accredited Certificate
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 bg-white rounded-sm border border-surface-border space-y-1">
                  <span className="text-[10px] text-ink-muted block uppercase">Lead (Pb)</span>
                  <span className="font-semibold text-forest">&lt; 0.10 ppm</span>
                  <span className="text-[10px] text-ink-muted block">Ayush Limit: 10 ppm</span>
                </div>
                <div className="p-3 bg-white rounded-sm border border-surface-border space-y-1">
                  <span className="text-[10px] text-ink-muted block uppercase">Mercury (Hg)</span>
                  <span className="font-semibold text-forest">Not Detected (ND)</span>
                  <span className="text-[10px] text-ink-muted block">Ayush Limit: 1 ppm</span>
                </div>
                <div className="p-3 bg-white rounded-sm border border-surface-border space-y-1">
                  <span className="text-[10px] text-ink-muted block uppercase">Arsenic (As)</span>
                  <span className="font-semibold text-forest">&lt; 0.15 ppm</span>
                  <span className="text-[10px] text-ink-muted block">Ayush Limit: 3 ppm</span>
                </div>
              </div>
            </div>

            {/* Fair-Trade Farm Gate Settlement */}
            <div className="p-3.5 bg-surface-highlight/40 rounded-sm border border-mint/40 flex items-center justify-between text-xs">
              <div>
                <p className="font-semibold text-forest">Direct Cooperative Payout Rate</p>
                <p className="text-ink-muted text-[11px]">Fair-trade minimum + 25% organic regenerative premium</p>
              </div>
              <div className="text-right">
                <p className="text-base font-display font-bold text-forest">₹680 / kg</p>
                <p className="text-[10px] text-ink-muted">Settled directly via UPI escrow</p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
