// Helpers for the public (no-login) booking flow: contact matching, booking references and manage
// tokens, and the email-ownership code used before a new account may claim earlier guest bookings.
import { createHmac, randomBytes, randomInt, createHash, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';

export const digitsOf = (phone) => String(phone ?? '').replace(/\D/g, '');

/** Same phone number regardless of spaces, dashes or a country-code prefix (compares the last 9 digits). */
export const samePhone = (a, b) => {
  const x = digitsOf(a);
  const y = digitsOf(b);
  return x.length >= 7 && y.length >= 7 && x.slice(-9) === y.slice(-9);
};

// No 0/O/1/I so a reference read aloud or copied by hand is not misread.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newReference = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
export const cleanReference = (ref) => String(ref ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export const newToken = () => randomBytes(24).toString('base64url');
export const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');
export const tokenMatches = (token, storedHash) => {
  if (!token || !storedHash) return false;
  const a = Buffer.from(hashToken(token), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
};

const WINDOW_MS = 15 * 60 * 1000;
const codeFor = (patientId, email, win) => {
  const mac = createHmac('sha256', env.jwtSecret).update(`claim:${patientId}:${String(email).toLowerCase()}:${win}`).digest();
  return String(mac.readUInt32BE(0) % 1_000_000).padStart(6, '0');
};
/** 6-digit code sent to the email on file; valid for the current and previous 15-minute window. */
export const claimCode = (patientId, email, now = Date.now()) => codeFor(patientId, email, Math.floor(now / WINDOW_MS));
export const verifyClaimCode = (patientId, email, code, now = Date.now()) => {
  const win = Math.floor(now / WINDOW_MS);
  const given = String(code ?? '');
  return [win, win - 1].some((w) => {
    const expected = codeFor(patientId, email, w);
    return given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  });
};

/** Only fields safe to show anonymous visitors: no login email, no internal user ids, no leave reasons. */
export const toPublicDoctor = (d) => ({
  id: d.id,
  name: d.user?.name,
  department: d.department ? { id: d.department.id ?? d.department._id, name: d.department.name } : null,
  specialization: d.specialization,
  qualification: d.qualification,
  consultationFee: d.consultationFee,
  slotMinutes: d.slotMinutes,
  schedule: (d.schedule ?? []).map((s) => ({ day: s.day, start: s.start, end: s.end })),
  leaves: (d.leaves ?? []).map((l) => ({ from: l.from, to: l.to })),
});
