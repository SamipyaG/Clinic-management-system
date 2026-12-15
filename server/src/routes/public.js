import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { z } from 'zod';
import { env } from '../config/env.js';
import { Clinic } from '../models/Clinic.js';
import { Department } from '../models/Department.js';
import { Doctor } from '../models/Doctor.js';
import { Patient } from '../models/Patient.js';
import { Appointment } from '../models/Appointment.js';
import { ServiceItem } from '../models/Purchase.js';
import { User } from '../models/User.js';
import { AuditLog } from '../models/AuditLog.js';
import { validate } from '../middleware/validate.js';
import { displayState } from '../services/queueService.js';
import { bookAppointment, cancelAppointment, rescheduleAppointment } from '../services/appointments.js';
import { getDoctorSlots } from '../services/availability.js';
import { cancelPending, notifyAppointment, onAppointmentBooked, scheduleReminders } from '../services/notifications.js';
import { emitClinic } from '../services/realtime.js';
import {
  cleanReference, hashToken, newReference, newToken, samePhone, toPublicDoctor, tokenMatches,
} from '../services/guest.js';
import { generatePatientId } from './patients.js';
import { addDays, dateKey, toHHMM, toMinutes } from '../utils/time.js';
import { HttpError, asyncHandler, badRequest, notFound } from '../utils/errors.js';

// Everything here is reachable without logging in. Rules: read-only catalogue data is limited to fields that
// are safe to publish, and no endpoint ever returns patient records. A booking can only be looked up or changed
// with its manage token (from the confirmation link) or the booking reference plus the phone number used.
const router = Router();
router.use(rateLimit({ windowMs: 60_000, limit: 120 }));

const BOOKING_HORIZON_DAYS = 60;
const MAX_ACTIVE_BOOKINGS = 5;
const bookingLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: Number(process.env.PUBLIC_BOOKING_LIMIT ?? 8),
  message: { error: 'Too many booking attempts. Please try again later.' },
});
const manageLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: Number(process.env.PUBLIC_MANAGE_LIMIT ?? 30),
  message: { error: 'Too many attempts. Please try again later.' },
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// ---- waiting-room screen (unchanged): token numbers and doctor names only ----------------------------------
router.get('/queue-display/:clinicId', asyncHandler(async (req, res) => {
  const doctors = await Doctor.find({ clinic: req.params.clinicId, active: true }).populate('user', 'name');
  const boards = await Promise.all(
    doctors.map(async (d) => ({ ...(await displayState(d.clinic, d._id)), name: d.user?.name })),
  );
  res.json(boards);
}));

// ---- helpers -----------------------------------------------------------------------------------------------
const publicClinic = (c) => ({
  id: c.id, name: c.name, address: c.address, phone: c.phone, email: c.email, currency: c.currency, workingHours: c.workingHours,
  profile: c.profile?.toObject ? c.profile.toObject() : (c.profile ?? {}),
});

const loadClinic = async (id) => {
  if (!mongoose.isValidObjectId(id)) throw notFound('Clinic not found');
  const clinic = await Clinic.findById(id);
  if (!clinic) throw notFound('Clinic not found');
  return clinic;
};

/** Dates a visitor may look at or book: today up to the booking horizon. */
const assertBookableDate = (date) => {
  const today = dateKey(new Date());
  if (Number.isNaN(new Date(`${date}T00:00:00`).getTime())) throw badRequest('Invalid date');
  if (date < today) throw badRequest('Please choose today or a later date');
  if (date > addDays(today, BOOKING_HORIZON_DAYS)) throw badRequest(`Bookings open up to ${BOOKING_HORIZON_DAYS} days ahead`);
};

const loadDoctor = async (clinicId, id) => {
  if (!mongoose.isValidObjectId(id)) throw notFound('Doctor not found');
  const doctor = await Doctor.findOne({ _id: id, clinic: clinicId, active: true })
    .populate('user', 'name')
    .populate('department', 'name');
  if (!doctor) throw notFound('Doctor not found');
  return doctor;
};

const slotView = (slots) => slots.map((s) => ({ startTime: toHHMM(s.start), endTime: toHHMM(s.end) }));

/** First day within two weeks that still has a free slot, so the UI can say "Next available: Tue 10:30". */
const nextAvailable = async (doctor) => {
  const today = dateKey(new Date());
  const workDays = new Set(doctor.schedule.map((s) => s.day));
  for (let i = 0; i < 14; i += 1) {
    const date = addDays(today, i);
    if (!workDays.has(new Date(`${date}T00:00:00`).getDay())) continue;
    const { slots } = await getDoctorSlots(doctor._id, doctor.clinic, date);
    if (slots.length) return { date, time: toHHMM(slots[0].start) };
  }
  return null;
};

const withAvailability = async (doctor) => ({ ...toPublicDoctor(doctor), nextAvailable: await nextAvailable(doctor) });

const clock = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Booking summary shown back to the person who holds the reference. */
const summary = async (appt) => {
  const doctor = await Doctor.findById(appt.doctor).populate('user', 'name').populate('department', 'name');
  const patient = appt.populated('patient') ? appt.patient : await Patient.findById(appt.patient).select('name');
  return {
    reference: appt.reference,
    status: appt.status,
    date: appt.date,
    startTime: clock(appt.start),
    endTime: clock(appt.end),
    reason: appt.reason,
    patientName: patient?.name,
    doctor: doctor ? toPublicDoctor(doctor) : null,
  };
};

/** A signed-in patient booking through the public pages is treated as themselves, not as a guest. */
const optionalPatient = async (req, clinicId) => {
  const header = req.headers.authorization ?? '';
  if (!header.startsWith('Bearer ')) return null;
  try {
    const payload = jwt.verify(header.slice(7), env.jwtSecret);
    const user = await User.findById(payload.sub);
    if (!user?.active || user.role !== 'patient') return null;
    const patient = await Patient.findOne({ user: user._id });
    return patient && String(patient.clinic) === String(clinicId) ? patient : null;
  } catch {
    return null;
  }
};

/**
 * Reuse the guest's earlier patient record when phone and email agree, otherwise create one without a login.
 * Existing records are never overwritten (an email is only filled in when the record had none).
 */
const findOrCreateGuest = async (clinicId, { name, phone, email }) => {
  const candidates = await Patient.find({ clinic: clinicId, $or: [{ phone }, { email }] }).limit(25);
  const match = candidates.find((p) => samePhone(p.phone, phone) && (!p.email || p.email === email));
  if (match) {
    if (!match.email) {
      match.email = email;
      await match.save();
    }
    return { patient: match, created: false };
  }
  const patient = await Patient.create({
    clinic: clinicId, name, phone, email, patientId: await generatePatientId(clinicId), notes: 'Created from online booking',
  });
  return { patient, created: true };
};

// ---- read-only catalogue ------------------------------------------------------------------------------------
router.get('/clinics/default', asyncHandler(async (_req, res) => {
  const clinic = await Clinic.findOne().sort('createdAt');
  if (!clinic) throw notFound('No clinic is set up yet');
  res.json(publicClinic(clinic));
}));

router.get('/clinics/:clinicId/info', asyncHandler(async (req, res) => {
  res.json(publicClinic(await loadClinic(req.params.clinicId)));
}));

router.get('/clinics/:clinicId/departments', asyncHandler(async (req, res) => {
  const clinic = await loadClinic(req.params.clinicId);
  const list = await Department.find({ clinic: clinic._id, active: true }).sort('name');
  res.json(list.map((d) => ({ id: d.id, name: d.name, description: d.description })));
}));

router.get('/clinics/:clinicId/doctors', asyncHandler(async (req, res) => {
  const clinic = await loadClinic(req.params.clinicId);
  const filter = { clinic: clinic._id, active: true };
  if (req.query.department && mongoose.isValidObjectId(req.query.department)) filter.department = req.query.department;
  const doctors = await Doctor.find(filter).populate('user', 'name').populate('department', 'name');
  res.json(await Promise.all(doctors.map(withAvailability)));
}));

router.get('/clinics/:clinicId/doctors/:id', asyncHandler(async (req, res) => {
  const clinic = await loadClinic(req.params.clinicId);
  res.json(await withAvailability(await loadDoctor(clinic._id, req.params.id)));
}));

router.get('/clinics/:clinicId/doctors/:id/slots', validate(z.object({ date: dateStr }), 'query'), asyncHandler(async (req, res) => {
  const clinic = await loadClinic(req.params.clinicId);
  assertBookableDate(req.query.date);
  const doctor = await loadDoctor(clinic._id, req.params.id);
  const { slots } = await getDoctorSlots(doctor._id, clinic._id, req.query.date);
  res.json(slotView(slots));
}));

router.get('/clinics/:clinicId/services', asyncHandler(async (req, res) => {
  const clinic = await loadClinic(req.params.clinicId);
  const items = await ServiceItem.find({ clinic: clinic._id, active: true }).sort('category name');
  res.json(items.map((s) => ({ id: s.id, name: s.name, category: s.category, price: s.price })));
}));

// ---- guest booking -------------------------------------------------------------------------------------------
const bookSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(7).max(20).regex(/^[+\d][\d\s\-()]{5,}$/, 'Enter a valid phone number'),
  email: z.string().trim().toLowerCase().email().max(120),
  doctor: z.string(),
  date: dateStr,
  time: hhmm,
  reason: z.string().trim().max(500).optional(),
  consent: z.literal(true, { errorMap: () => ({ message: 'Please accept to continue' }) }),
  website: z.string().max(200).optional(), // honeypot: real visitors never see or fill this
});

router.post('/clinics/:clinicId/appointments', bookingLimiter, validate(bookSchema), asyncHandler(async (req, res) => {
  const clinic = await loadClinic(req.params.clinicId);
  const { name, phone, email, doctor: doctorId, date, time, reason, website } = req.body;
  if (website) {
    // Bot trap: look successful, create nothing.
    return res.status(201).json({ reference: newReference(), manageToken: newToken() });
  }
  assertBookableDate(date);
  const doctor = await loadDoctor(clinic._id, doctorId);

  const account = await optionalPatient(req, clinic._id);
  const guest = account ? { patient: account, created: false } : await findOrCreateGuest(clinic._id, { name, phone, email });
  const { patient } = guest;

  try {
    const open = await Appointment.countDocuments({
      patient: patient._id, status: { $in: ['booked', 'confirmed'] }, start: { $gt: new Date() },
    });
    if (open >= MAX_ACTIVE_BOOKINGS) {
      throw new HttpError(429, `You already have ${MAX_ACTIVE_BOOKINGS} upcoming bookings. Please cancel one or call the clinic.`);
    }
    const reference = newReference();
    const token = newToken();
    const appt = await bookAppointment({
      clinic: clinic._id,
      patient: patient._id,
      doctor: doctor._id,
      date,
      startMinutes: toMinutes(time),
      reason,
      source: account ? 'portal' : 'online',
      reference,
      manageToken: hashToken(token),
    });
    AuditLog.create({
      clinic: clinic._id, actor: account?.user, action: 'public.appointment.create', entity: 'Appointment', entityId: appt.id, ip: req.ip,
    }).catch((err) => console.error('audit failed', err.message));
    await onAppointmentBooked(appt);
    emitClinic(clinic._id, 'appointment:changed', { action: 'created', id: appt.id, date });
    res.status(201).json({ reference, manageToken: token, appointment: await summary(appt) });
  } catch (err) {
    // Do not leave an empty patient record behind when the booking itself failed (e.g. slot just taken).
    if (guest.created) await Patient.deleteOne({ _id: patient._id }).catch(() => {});
    throw err;
  }
}));

// ---- manage a booking without an account -----------------------------------------------------------------------
const manageSchema = z.object({
  reference: z.string().min(6).max(20),
  token: z.string().max(100).optional(),
  phone: z.string().max(20).optional(),
});

/** Same "not found" for a wrong reference and a wrong secret, so references cannot be probed. */
const loadManaged = async ({ reference, token, phone }) => {
  const appt = await Appointment.findOne({ reference: cleanReference(reference) }).select('+manageToken').populate('patient', 'name phone');
  const ok = appt && (tokenMatches(token, appt.manageToken) || (phone && samePhone(phone, appt.patient?.phone)));
  if (!ok) throw notFound('We could not find a booking with those details');
  return appt;
};

const CHANGEABLE = ['booked', 'confirmed'];

router.post('/bookings/lookup', manageLimiter, validate(manageSchema), asyncHandler(async (req, res) => {
  res.json(await summary(await loadManaged(req.body)));
}));

router.post('/bookings/cancel', manageLimiter, validate(manageSchema.extend({ reason: z.string().max(300).optional() })), asyncHandler(async (req, res) => {
  const appt = await loadManaged(req.body);
  if (!CHANGEABLE.includes(appt.status)) throw new HttpError(409, `This booking is already ${appt.status.replace('_', ' ')}`);
  const done = await cancelAppointment(appt.id, appt.clinic, req.body.reason ?? 'Cancelled by patient online');
  await cancelPending(done.id);
  await notifyAppointment(done, 'appointment_cancelled');
  emitClinic(appt.clinic, 'appointment:changed', { action: 'cancelled', id: done.id });
  res.json(await summary(done));
}));

router.post('/bookings/reschedule', manageLimiter, validate(manageSchema.extend({ date: dateStr, time: hhmm })), asyncHandler(async (req, res) => {
  const appt = await loadManaged(req.body);
  if (!CHANGEABLE.includes(appt.status)) throw new HttpError(409, `This booking is already ${appt.status.replace('_', ' ')}`);
  assertBookableDate(req.body.date);
  const { reference, manageToken, source } = appt;
  const next = await rescheduleAppointment(appt.id, appt.clinic, { date: req.body.date, startMinutes: toMinutes(req.body.time) });
  // The reference and secret move to the new appointment so the same link keeps working.
  await Appointment.updateOne({ _id: appt._id }, { $unset: { reference: 1, manageToken: 1 } });
  await Appointment.updateOne({ _id: next._id }, { $set: { reference, manageToken, source } });
  next.reference = reference;
  await cancelPending(appt.id);
  await notifyAppointment(next, 'appointment_rescheduled');
  await scheduleReminders(next);
  emitClinic(appt.clinic, 'appointment:changed', { action: 'rescheduled', id: next.id });
  res.json(await summary(next));
}));

export default router;
