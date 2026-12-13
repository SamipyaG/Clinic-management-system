// Client for the no-login endpoints. Unlike api(), it never redirects to /login on a 401 and only sends the
// patient's token when asked to (booking while signed in), so a stale token cannot break a public page.
import { BASE, ApiError, getToken } from '../api.js';
import { useLoad } from '../hooks.js';

export const pub = async (path, { method = 'GET', body, auth = false } = {}) => {
  const token = auth ? getToken() : null;
  let res;
  try {
    res = await fetch(`${BASE}/public${path}`, {
      method,
      headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Could not reach the clinic server. Check your connection and try again.');
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok) {
    const detail = data?.details && typeof data.details === 'object' ? Object.values(data.details).flat().join('; ') : '';
    throw new ApiError(res.status, [data?.error ?? 'Something went wrong', detail].filter(Boolean).join(' - '), data?.details);
  }
  return data;
};

// One clinic per site: VITE_CLINIC_ID pins it, otherwise the server's first clinic is used.
const FIXED = import.meta.env.VITE_CLINIC_ID;
let clinicPromise = null;
export const loadClinic = () => {
  clinicPromise ??= pub(FIXED ? `/clinics/${FIXED}/info` : '/clinics/default').catch((e) => {
    clinicPromise = null;
    throw e;
  });
  return clinicPromise;
};

export const useClinic = () => {
  const { data, error, loading } = useLoad(loadClinic, []);
  return { clinic: data, error, loading };
};

export const clinicPath = (clinic, rest) => `/clinics/${clinic.id}${rest}`;

// ---- formatting -----------------------------------------------------------------------------------------------
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const at = (dateStr) => new Date(`${dateStr}T00:00:00`);
export const fmtDay = (dateStr) => at(dateStr).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtLongDay = (dateStr) => at(dateStr).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fmtClock = (hhmm) => {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
export const initials = (name = '') => name.replace(/^dr\.?\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
export const doctorName = (name = '') => (/^dr\.?\s/i.test(name) ? name : `Dr ${name}`);

export const dateOffset = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** "Available today at 10:30 AM", "Next: Tue, 14 Jan - 9:00 AM" or a fallback. */
export const availabilityText = (next) => {
  if (!next) return { text: 'No openings in the next 2 weeks', tone: 'bad' };
  if (next.date === dateOffset(0)) return { text: `Available today - ${fmtClock(next.time)}`, tone: 'good' };
  if (next.date === dateOffset(1)) return { text: `Tomorrow - ${fmtClock(next.time)}`, tone: 'good' };
  return { text: `Next: ${fmtDay(next.date)} - ${fmtClock(next.time)}`, tone: 'warn' };
};

/** Download a calendar entry (.ics) for a booking. */
export const downloadIcs = (booking, clinic) => {
  const stamp = (date, hhmm) => `${date.replaceAll('-', '')}T${hhmm.replace(':', '')}00`;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Clinic//Booking//EN', 'BEGIN:VEVENT',
    `UID:${booking.reference}@clinic`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART:${stamp(booking.date, booking.startTime)}`,
    `DTEND:${stamp(booking.date, booking.endTime)}`,
    `SUMMARY:Appointment with ${doctorName(booking.doctor?.name)}`,
    `LOCATION:${[clinic?.name, clinic?.address].filter(Boolean).join(', ').replace(/,/g, '\\,')}`,
    `DESCRIPTION:Booking reference ${booking.reference}`,
    'END:VEVENT', 'END:VCALENDAR',
  ];
  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `appointment-${booking.reference}.ics` });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};
