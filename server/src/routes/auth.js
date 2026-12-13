import { Router } from 'express';
import { z } from 'zod';
import { User } from '../models/User.js';
import { audit } from '../models/AuditLog.js';
import { authenticate, signToken } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler, badRequest, conflict, notFound, unauthorized } from '../utils/errors.js';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { Clinic } from '../models/Clinic.js';
import { Patient } from '../models/Patient.js';
import { generatePatientId } from './patients.js';
import { claimCode, samePhone, verifyClaimCode } from '../services/guest.js';
import { deliver } from '../services/providers.js';

const router = Router();

const registerSchema = z.object({
  clinicId: z.string().optional(),
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(120),
  phone: z.string().trim().min(7).max(20).regex(/^[+\d][\d\s\-()]{5,}$/, 'Enter a valid phone number'),
  password: z.string().min(8).max(128),
  code: z.string().regex(/^\d{6}$/).optional(),
});

/**
 * Patient self-registration (optional: guests can book without it). If earlier guest bookings exist for the same
 * email and phone, the new account may only take them over after proving it owns that email with a 6-digit code,
 * so nobody can read someone else's history just by knowing their phone number.
 */
router.post(
  '/register',
  rateLimit({ windowMs: 15 * 60 * 1000, limit: Number(process.env.REGISTER_LIMIT ?? 10), message: { error: 'Too many attempts. Please try again later.' } }),
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const { clinicId, name, email, phone, password, code } = req.body;
    if (clinicId && !mongoose.isValidObjectId(clinicId)) throw notFound('Clinic not found');
    const clinic = clinicId ? await Clinic.findById(clinicId) : await Clinic.findOne().sort('createdAt');
    if (!clinic) throw notFound('Clinic not found');
    if (await User.exists({ email })) throw conflict('An account with this email already exists. Please sign in.');

    const unlinked = await Patient.find({ clinic: clinic._id, email, $or: [{ user: { $exists: false } }, { user: null }] }).sort('createdAt');
    const claimable = unlinked.find((p) => samePhone(p.phone, phone));
    if (claimable) {
      if (!code) {
        try {
          await deliver({
            channel: 'email',
            to: email,
            subject: 'Your verification code',
            body: `Your code is ${claimCode(claimable.id, email)}. Enter it to link your earlier bookings to your new account. It expires in about 15 minutes.`,
          });
        } catch (err) {
          console.error('verification code delivery failed', err.message);
        }
        return res.status(202).json({ verify: true, message: 'We sent a 6-digit code to your email. Enter it to finish creating your account.' });
      }
      if (!verifyClaimCode(claimable.id, email, code)) throw badRequest('That code is invalid or has expired. Please request a new one.');
    }

    let user;
    try {
      user = await User.create({
        clinic: clinic._id, organization: clinic.organization, name, email, phone, role: 'patient', passwordHash: await User.hashPassword(password),
      });
    } catch (err) {
      if (err.code === 11000) throw conflict('An account with this email already exists. Please sign in.');
      throw err;
    }
    if (claimable) {
      claimable.user = user.id;
      await claimable.save();
    } else {
      await Patient.create({ clinic: clinic._id, user: user.id, name, phone, email, patientId: await generatePatientId(clinic._id) });
    }
    req.user = user;
    audit(req, 'auth.register', 'User', user.id, { linkedGuestRecord: Boolean(claimable) });
    res.status(201).json({ token: signToken(user), user });
  }),
);

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

router.post(
  '/login',
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const user = await User.findOne({ email: req.body.email }).select('+passwordHash');
    // Same error for unknown user and wrong password: no account enumeration.
    if (!user || !user.active || !(await user.verifyPassword(req.body.password))) {
      throw unauthorized('Invalid email or password');
    }
    user.lastLoginAt = new Date();
    await user.save();
    req.user = user;
    audit(req, 'auth.login', 'User', user.id);
    res.json({ token: signToken(user), user });
  }),
);

const passwordSchema = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8) });

router.post(
  '/change-password',
  authenticate,
  validate(passwordSchema),
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user.id).select('+passwordHash');
    if (!(await user.verifyPassword(req.body.currentPassword))) throw unauthorized('Current password is wrong');
    if (req.body.currentPassword === req.body.newPassword) throw badRequest('Choose a different password');
    user.passwordHash = await User.hashPassword(req.body.newPassword);
    await user.save();
    audit(req, 'auth.change_password', 'User', user.id);
    res.json({ ok: true });
  }),
);

router.get('/me', authenticate, (req, res) => res.json({ user: req.user }));

export default router;
