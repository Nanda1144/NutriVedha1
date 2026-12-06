import React, { useState } from 'react';
import {
  Truck,
  MapPin,
  Clock,
  CheckCircle2,
  ThermometerSnowflake,
  Phone,
  KeyRound
} from 'lucide-react';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

export const DeliveryWorkspace: React.FC = () => {
  const [activeStop, setActiveStop] = useState<number>(1);
  const [otpInput, setOtpInput] = useState('');
  const [deliveredStatus, setDeliveredStatus] = useState(false);

  const routeStops = [
    {
      id: 1,
      orderNumber: 'NV-2026-88192',
      customerName: 'Pavan Verma',
      address: 'Plot 42, 12th Main, HAL 2nd Stage, Indiranagar, Bengaluru',
      phone: '+91 98450 12345',
      items: 'Organic Ashwagandha Root (500g) + Kamadudha Ras (30 Tabs)',
      tempRequirement: '18°C – 22°C Cold-Chain',
      currentTemp: '20.2°C (Optimal)',
      eta: '12:30 PM (Next Stop)',
      status: 'Out for Delivery',
      distance: '1.4 km away',
    },
    {
      id: 2,
      orderNumber: 'NV-2026-88195',
      customerName: 'Kavitha Ramachandran',
      address: '7th Cross, 4th Block, Koramangala, Bengaluru',
      phone: '+91 97401 56789',
      items: 'Lakadong Turmeric Powder (250g) + Shatavari Ghrutam (200ml)',
      tempRequirement: 'Ambient (< 25°C)',
      currentTemp: '21.0°C',
      eta: '02:15 PM',
      status: 'Scheduled',
      distance: '5.8 km away',
    },
    {
      id: 3,
      orderNumber: 'NV-2026-88201',
      customerName: 'Dr. Ananya Sharma Clinic',
      address: '15th Cross, 3rd Block East, Jayanagar, Bengaluru',
      phone: '+91 94480 34567',
      items: 'Clinical Dispensary Batch: Avipattikar Churna (5kg Bulk)',
      tempRequirement: '18°C – 22°C Cold-Chain',
      currentTemp: '20.4°C',
      eta: '04:00 PM',
      status: 'Scheduled',
      distance: '11.2 km away',
    },
  ];

  const currentDelivery = routeStops.find(s => s.id === activeStop) || routeStops[0];

  const handleConfirmDelivery = (e: React.FormEvent) => {
    e.preventDefault();
    if (otpInput.length >= 4) {
      setDeliveredStatus(true);
    }
  };

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Header Banner — Crisp Geometric Unslop Architecture */}
      <div id="overview" className="scroll-mt-20 bg-white rounded-sm p-6 border border-surface-border shadow-earth-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-sm bg-forest text-white flex items-center justify-center shadow-earth-sm">
            <Truck className="w-5 h-5 text-mint-light" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-display font-semibold text-ink">Logistics & Cold-Chain Dispatch</h1>
              <span className="px-2 py-0.5 rounded-sm bg-surface-highlight text-forest text-[11px] font-semibold border border-mint/40">
                Route #BLR-SOUTH-04
              </span>
            </div>
            <p className="text-xs text-ink-muted mt-0.5">
              Vikram Singh • Electric Transit Van #KA-05-EV-8821 • 3 Deliveries Assigned
            </p>
          </div>
        </div>

        {/* Live Thermal Sensor Status */}
        <div className="flex items-center gap-3 p-2.5 rounded-sm bg-surface-base border border-surface-border">
          <ThermometerSnowflake className="w-4 h-4 text-teal" />
          <div>
            <span className="text-[10px] text-ink-muted uppercase block font-semibold">Cargo Bay Temp</span>
            <span className="text-xs font-bold text-forest">20.4°C (Safe 18–22°C)</span>
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left 5 Cols: Route Manifest */}
        <div id="route-manifest" className="scroll-mt-20 lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Delivery Route Manifest</h2>
            <span className="text-[11px] text-teal font-medium">Live GPS Active</span>
          </div>

          <div className="space-y-2.5">
            {routeStops.map((stop) => {
              const isSelected = stop.id === activeStop;
              return (
                <div
                  key={stop.id}
                  onClick={() => {
                    setActiveStop(stop.id);
                    setDeliveredStatus(false);
                    setOtpInput('');
                  }}
                  className={`p-4 rounded-sm border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-white border-forest shadow-earth-sm'
                      : 'bg-white border-surface-border hover:border-mint'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">{stop.customerName}</p>
                      <p className="text-[11px] text-ink-muted">{stop.orderNumber}</p>
                    </div>
                    <span className="text-[10px] font-semibold text-forest bg-surface-highlight px-2 py-0.5 rounded-sm border border-mint/30">
                      {stop.distance}
                    </span>
                  </div>

                  <p className="text-xs text-ink-muted mt-2 line-clamp-1">
                    {stop.address}
                  </p>

                  <div className="mt-3 pt-2.5 border-t border-surface-border flex items-center justify-between text-[11px]">
                    <span className="text-forest font-semibold flex items-center gap-1">
                      <Clock className="w-3 h-3 text-teal" /> ETA: {stop.eta}
                    </span>
                    <span className="text-teal font-semibold">
                      {stop.currentTemp}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right 7 Cols: Active Stop Dossier & Handshake */}
        <div id="active-stop" className="scroll-mt-20 lg:col-span-7 space-y-6">
          <Card className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-surface-border">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-display font-semibold text-ink">{currentDelivery.customerName}</h3>
                  <Badge variant="forest" size="sm">{currentDelivery.status}</Badge>
                </div>
                <p className="text-xs text-ink-muted mt-0.5">
                  Order #{currentDelivery.orderNumber}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <a
                  href={`tel:${currentDelivery.phone}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-surface-border text-xs font-medium text-ink hover:bg-surface-base"
                >
                  <Phone className="w-3.5 h-3.5 text-teal" /> Call Recipient
                </a>
              </div>
            </div>

            {/* Address */}
            <div className="p-3.5 bg-surface-base rounded-sm border border-surface-border space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 text-xs">
                  <MapPin className="w-4 h-4 text-forest shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-ink">Delivery Destination</span>
                    <p className="text-ink-muted mt-0.5">{currentDelivery.address}</p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-teal shrink-0">{currentDelivery.distance}</span>
              </div>
            </div>

            {/* Package Contents */}
            <div className="p-3.5 bg-surface-base rounded-sm border border-surface-border space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-ink">Botanical Parcel Manifest</span>
                <span className="text-teal font-semibold">{currentDelivery.tempRequirement}</span>
              </div>
              <p className="text-ink-muted leading-relaxed">
                {currentDelivery.items}
              </p>
              <div className="pt-2 border-t border-surface-border flex items-center justify-between text-[11px] text-ink-muted">
                <span>Real-Time Sensor Log: Verified within limits</span>
                <span className="text-forest font-semibold">Sensor ID: SENS-KA-449</span>
              </div>
            </div>

            {/* Confirmation & OTP Handshake Form */}
            <div id="handshake" className="scroll-mt-20 pt-3 border-t border-surface-border space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-ink">Delivery Handshake & OTP</span>
                <span className="text-[11px] text-ink-muted">Ask recipient for 4-digit code</span>
              </div>

              {deliveredStatus ? (
                <div className="p-4 bg-emerald-50 rounded-sm border border-emerald-200 text-center space-y-2">
                  <CheckCircle2 className="w-6 h-6 text-forest mx-auto" />
                  <p className="text-sm font-semibold text-forest">Delivery Successfully Confirmed</p>
                  <p className="text-xs text-ink-muted">Digital receipt and cold-chain certificate sent to patient via SMS/Email.</p>
                </div>
              ) : (
                <form onSubmit={handleConfirmDelivery} className="flex items-center gap-3">
                  <div className="relative flex-1">
                    <KeyRound className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                    <input
                      type="text"
                      maxLength={6}
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value)}
                      placeholder="Enter 4-digit OTP (e.g. 8492)"
                      className="w-full pl-9 pr-3 py-2 bg-surface-base rounded-sm border border-surface-border text-xs text-ink placeholder-ink-muted/80 focus:outline-none focus:border-teal"
                    />
                  </div>
                  <Button type="submit" size="sm" variant="primary" disabled={otpInput.length < 4}>
                    Confirm & Close Stop
                  </Button>
                </form>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
