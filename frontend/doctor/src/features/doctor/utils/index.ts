import { DoctorProfile, Prescription } from '../types';
import { formatDate } from '../services/doctorMockData';

export const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export const timeToMinutes = (slot: string): number => {
  const match = slot.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return 0;
  let hour = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const meridian = match[3].toUpperCase();
  if (meridian === 'PM' && hour !== 12) hour += 12;
  if (meridian === 'AM' && hour === 12) hour = 0;
  return hour * 60 + minutes;
};

export const minutesTo12h = (minutes: number): string => {
  const hour24 = Math.floor(minutes / 60) % 24;
  const mins = minutes % 60;
  const meridian = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${String(hour12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${meridian}`;
};

export const slotsBetween = (start: string, end: string, slotMinutes: number, breakStart?: string, breakEnd?: string): string[] => {
  const toMin = (value: string) => {
    const [h, m] = value.split(':').map(Number);
    return h * 60 + m;
  };
  const startMin = toMin(start);
  const endMin = toMin(end);
  const breakFrom = breakStart ? toMin(breakStart) : -1;
  const breakTo = breakEnd ? toMin(breakEnd) : -1;
  const result: string[] = [];
  for (let cursor = startMin; cursor + slotMinutes <= endMin; cursor += slotMinutes) {
    const insideBreak = breakFrom >= 0 && breakTo > breakFrom && cursor >= breakFrom && cursor < breakTo;
    if (!insideBreak) result.push(minutesTo12h(cursor));
  }
  return result;
};

export const monthMatrix = (year: number, month: number): { date: string; inMonth: boolean; day: number }[] => {
  const first = new Date(year, month, 1);
  const start = new Date(first);
  start.setDate(first.getDate() - first.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const d = new Date(start);
    d.setDate(start.getDate() + index);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { date: iso, inMonth: d.getMonth() === month, day: d.getDate() };
  });
};

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

export const printPrescription = (prescription: Prescription, doctor: DoctorProfile): void => {
  const win = window.open('', '_blank', 'width=820,height=900');
  if (!win) return;
  const medicines = prescription.medicines
    .map(
      (med, index) => `<tr>
        <td>${index + 1}</td>
        <td><strong>${escapeHtml(med.name)}</strong><br/><span class="muted">${escapeHtml(med.instructions)}</span></td>
        <td>${escapeHtml(med.dosage)}</td>
        <td>${escapeHtml(med.frequency)}</td>
        <td>${escapeHtml(med.duration)}</td>
      </tr>`
    )
    .join('');

  win.document.write(`<!doctype html><html><head><title>${escapeHtml(prescription.reference)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #202820; margin: 0; padding: 40px; background: #fff; }
    .head { display: flex; justify-content: space-between; gap: 24px; border-bottom: 2px solid #174D3A; padding-bottom: 18px; }
    .brand { color: #174D3A; font-size: 26px; font-weight: 700; margin: 0; }
    .muted { color: #566157; font-size: 12px; }
    h1 { font-size: 18px; margin: 24px 0 4px; color: #174D3A; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; font-size: 13px; margin: 16px 0; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; }
    th { background: #F0F3EC; text-align: left; padding: 8px; border: 1px solid #E4E8DF; }
    td { padding: 8px; border: 1px solid #E4E8DF; vertical-align: top; }
    .section { margin-top: 20px; font-size: 13px; line-height: 1.6; }
    .label { font-weight: 700; color: #174D3A; }
    .footer { margin-top: 48px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 12px; color: #566157; }
    .sign { border-top: 1px solid #202820; padding-top: 6px; min-width: 220px; text-align: center; }
    .demo { margin-top: 24px; padding: 8px 12px; border: 1px solid #B8863B; color: #8a6429; font-size: 11px; }
    @media print { body { padding: 24px; } }
  </style></head><body>
    <div class="head">
      <div>
        <p class="brand">NutriVedha</p>
        <p class="muted">Ayurvedic clinical care · Doctor Portal</p>
        <p class="muted" style="margin-top:10px;">${escapeHtml(doctor.fullName)}<br/>${escapeHtml(doctor.qualifications)}<br/>${escapeHtml(doctor.specialization)}<br/>Reg. ${escapeHtml(doctor.registrationNumber)}</p>
      </div>
      <div style="text-align:right;" class="muted">
        <strong style="color:#174D3A;font-size:15px;">${escapeHtml(prescription.reference)}</strong><br/>
        Date: ${escapeHtml(formatDate(prescription.date))}<br/>
        ${escapeHtml(doctor.hospital)}<br/>
        ${escapeHtml(doctor.clinicAddress)}
      </div>
    </div>
    <h1>Prescription</h1>
    <div class="meta">
      <div><span class="muted">Patient</span><br/><strong>${escapeHtml(prescription.patientName)}</strong></div>
      <div><span class="muted">Patient reference</span><br/><strong>${escapeHtml(prescription.patientReference)}</strong></div>
      <div><span class="muted">Consultation</span><br/>${escapeHtml(prescription.consultationRef || '—')}</div>
      <div><span class="muted">Diagnosis</span><br/>${escapeHtml(prescription.diagnosis)}</div>
    </div>
    <table>
      <thead><tr><th style="width:32px;">#</th><th>Medicine</th><th>Dosage</th><th>Frequency</th><th>Duration</th></tr></thead>
      <tbody>${medicines}</tbody>
    </table>
    <div class="section"><span class="label">Advice</span><br/>${escapeHtml(prescription.advice || '—')}</div>
    <div class="section"><span class="label">Follow-up</span><br/>${escapeHtml(prescription.followUp || '—')}</div>
    <div class="demo">Demonstration document generated by the NutriVedha frontend prototype. Not a valid clinical prescription.</div>
    <div class="footer">
      <div>Generated ${escapeHtml(new Date().toLocaleString('en-IN'))}</div>
      <div class="sign">${escapeHtml(doctor.fullName)}<br/>${escapeHtml(doctor.specialization)}</div>
    </div>
  </body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 300);
};
