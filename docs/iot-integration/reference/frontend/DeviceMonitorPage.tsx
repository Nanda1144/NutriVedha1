// Destination: frontend/admin/src/pages/DeviceMonitorPage.tsx

import React, { useCallback, useEffect, useState } from 'react';
import { Cpu, Plus, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { Badge, Button, Card } from '@shared';
import { iotService, type DeviceOwnerDevice } from '../services/iotService';

interface Stats {
  totalDevices: number;
  activeDevices: number;
  readings24h: number;
  alerts24h: number;
}

export const DeviceMonitorPage: React.FC = () => {
  const [devices, setDevices] = useState<DeviceOwnerDevice[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(false);
  const [hardwareId, setHardwareId] = useState('');
  const [pairing, setPairing] = useState<{ code: string; expiresAt: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, summary] = await Promise.all([iotService.adminListDevices(), iotService.adminStats()]);
      setDevices(list);
      setStats(summary);
    } catch {
      setError('Could not load devices. Check the IoT service and your admin token.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, [load]);

  const createPairingCode = async () => {
    if (!hardwareId.trim()) return;
    setError(null);
    try {
      const result = await iotService.adminCreatePairingCode(hardwareId.trim());
      setPairing(result);
      setHardwareId('');
    } catch {
      setError('Could not create a pairing code.');
    }
  };

  const revoke = async (id: string) => {
    try {
      await iotService.adminRevokeDevice(id);
      await load();
    } catch {
      setError('Could not revoke the device.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-forest">Connected Devices</h1>
          <p className="text-sm text-ink-muted">Monitor ESP32 health nodes and issue pairing codes.</p>
        </div>
        <Button variant="outline" leftIcon={<RefreshCw className="w-4 h-4" />} onClick={load} isLoading={loading}>
          Refresh
        </Button>
      </div>

      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card><p className="text-xs text-ink-muted">Total devices</p><p className="text-2xl font-semibold text-forest">{stats.totalDevices}</p></Card>
          <Card><p className="text-xs text-ink-muted">Active</p><p className="text-2xl font-semibold text-forest">{stats.activeDevices}</p></Card>
          <Card><p className="text-xs text-ink-muted">Readings (24h)</p><p className="text-2xl font-semibold text-forest">{stats.readings24h}</p></Card>
          <Card><p className="text-xs text-ink-muted">Alerts (24h)</p><p className="text-2xl font-semibold text-forest">{stats.alerts24h}</p></Card>
        </div>
      )}

      <Card className="space-y-3">
        <h2 className="text-lg font-semibold text-forest">Create pairing code</h2>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={hardwareId}
            onChange={(e) => setHardwareId(e.target.value)}
            placeholder="Hardware ID, e.g. esp32-health-node-001"
            className="flex-1 rounded-sm border border-surface-border bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal"
          />
          <Button leftIcon={<Plus className="w-4 h-4" />} onClick={createPairingCode}>
            Generate
          </Button>
        </div>
        {pairing && (
          <div className="rounded-md border border-mint/40 bg-mint-soft p-3 text-sm">
            <p className="font-semibold text-forest">Code: {pairing.code}</p>
            <p className="text-xs text-ink-muted">Expires {new Date(pairing.expiresAt).toLocaleString()}. Share once; it is not stored in plain text.</p>
          </div>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </Card>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-muted border-b border-surface-border">
              <th className="py-2 pr-4">Device</th>
              <th className="py-2 pr-4">Owner</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2 pr-4">Last seen</th>
              <th className="py-2 pr-4">Battery</th>
              <th className="py-2 pr-4">Actions</th>
            </tr>
          </thead>
          <tbody>
            {devices.map((d) => (
              <tr key={d.id} className="border-b border-surface-border/60">
                <td className="py-3 pr-4">
                  <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-teal" />
                    <div>
                      <div className="font-medium text-forest">{d.name}</div>
                      <div className="text-[11px] text-ink-muted">{d.hardwareId}</div>
                    </div>
                  </div>
                </td>
                <td className="py-3 pr-4 text-ink-muted">{d.user?.email ?? '--'}</td>
                <td className="py-3 pr-4">
                  <Badge variant={d.status === 'REVOKED' ? 'danger' : d.online ? 'success' : 'warning'}>
                    <span className="inline-flex items-center gap-1">
                      {d.online ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                      {d.status === 'REVOKED' ? 'Revoked' : d.online ? 'Online' : 'Offline'}
                    </span>
                  </Badge>
                </td>
                <td className="py-3 pr-4 text-ink-muted">{d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : 'Never'}</td>
                <td className="py-3 pr-4 text-ink-muted">{d.lastBatteryPct !== null ? `${d.lastBatteryPct} %` : '--'}</td>
                <td className="py-3 pr-4">
                  <Button size="sm" variant="danger" disabled={d.status === 'REVOKED'} onClick={() => revoke(d.id)}>
                    Revoke
                  </Button>
                </td>
              </tr>
            ))}
            {devices.length === 0 && !loading && (
              <tr>
                <td colSpan={6} className="py-8 text-center text-ink-muted">No devices registered yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
};
