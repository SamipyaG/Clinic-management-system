// Integration tests for the public (no-login) booking API. Needs a local MongoDB; uses its own throwaway database.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.PUBLIC_BOOKING_LIMIT = '1000';
process.env.PUBLIC_MANAGE_LIMIT = '1000';
process.env.REGISTER_LIMIT = '1000';
const URI = process.env.TEST_MONGO_URI ?? 'mongodb://127.0.0.1:27017/clinic_test_public';

const { createApp } = await import('../src/app.js');
const { Clinic } = await import('../src/models/Clinic.js');
const { Department } = await import('../src/models/Department.js');
const { Doctor } = await import('../src/models/Doctor.js');
const { User } = await import('../src/models/User.js');
const { Patient } = await import('../src/models/Patient.js');
const { Appointment } = await import('../src/models/Appointment.js');
const { ServiceItem } = await import('../src/models/Purchase.js');
const { claimCode, samePhone, verifyClaimCode, newReference, tokenMatches, hashToken, newToken } = await import('../src/services/guest.js');
const { addDays, dateKey } = await import('../src/utils/time.js');

let server;
let base;
let clinic;
let doctor;
const tomorrow = addDays(dateKey(new Date()), 1);
const in2 = addDays(dateKey(new Date()), 2);

const call = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text };
};

const guest = (over = {}) => ({
  name: 'Test Guest', phone: '9800000001', email: 'guest1@example.com', doctor: undefined, date: tomorrow, time: '09:00', consent: true, ...over,
});
const book = (over) => call(`/public/clinics/${clinic.id}/appointments`, { method: 'POST', body: guest({ doctor: doctor.id, ...over }) });

before(async () => {
  await mongoose.connect(URI);
  await mongoose.connection.dropDatabase();
  await Promise.all([Clinic, Department, Doctor, User, Patient, Appointment, ServiceItem].map((m) => m.syncIndexes()));
  clinic = await Clinic.create({ name: 'Test Clinic', address: '1 Test Road', phone: '01-000000' });
  const dept = await Department.create({ clinic: clinic.id, name: 'General' });
  const docUser = await User.create({ clinic: clinic.id, name: 'Asha Rai', email: 'doc.secret@example.com', role: 'doctor', passwordHash: 'x', phone: '9811111111' });
  doctor = await Doctor.create({
    clinic: clinic.id, user: docUser.id, department: dept.id, specialization: 'GP', consultationFee: 50000, slotMinutes: 30,
    schedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, start: '09:00', end: '12:00', breaks: [] })),
    leaves: [{ from: '2099-01-01', to: '2099-01-02', reason: 'private medical leave' }],
  });
  await ServiceItem.create({ clinic: clinic.id, name: 'ECG', category: 'procedure', price: 80000 });
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('helpers: phone matching, tokens, claim codes', () => {
  assert.ok(samePhone('+977 9800000001', '9800000001'));
  assert.ok(!samePhone('9800000001', '9800000002'));
  assert.ok(!samePhone('123', '123'));
  assert.match(newReference(), /^[A-HJ-NP-Z2-9]{8}$/);
  const t = newToken();
  assert.ok(tokenMatches(t, hashToken(t)));
  assert.ok(!tokenMatches('other', hashToken(t)));
  const code = claimCode('p1', 'A@x.com');
  assert.ok(verifyClaimCode('p1', 'a@x.com', code));
  assert.ok(!verifyClaimCode('p2', 'a@x.com', code));
  assert.ok(!verifyClaimCode('p1', 'a@x.com', code, Date.now() + 40 * 60 * 1000), 'code expires');
});

test('public catalogue works without login and leaks no private data', async () => {
  const doctors = await call(`/public/clinics/${clinic.id}/doctors`);
  assert.equal(doctors.status, 200);
  assert.equal(doctors.body.length, 1);
  assert.equal(doctors.body[0].name, 'Asha Rai');
  assert.ok(doctors.body[0].nextAvailable, 'next available is computed');
  for (const secret of ['doc.secret@example.com', '9811111111', 'private medical leave', 'passwordHash']) {
    assert.ok(!doctors.text.includes(secret), `leaked ${secret}`);
  }
  const services = await call(`/public/clinics/${clinic.id}/services`);
  assert.deepEqual(services.body.map((s) => s.name), ['ECG']);
  assert.equal((await call(`/public/clinics/${clinic.id}/departments`)).body[0].name, 'General');
  assert.equal((await call('/public/clinics/default')).body.id, clinic.id);
});

test('slots: listed for a valid date, rejected for the past and beyond the horizon', async () => {
  const ok = await call(`/public/clinics/${clinic.id}/doctors/${doctor.id}/slots?date=${tomorrow}`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body[0].startTime, '09:00');
  assert.deepEqual(Object.keys(ok.body[0]).sort(), ['endTime', 'startTime']);
  assert.equal((await call(`/public/clinics/${clinic.id}/doctors/${doctor.id}/slots?date=2020-01-01`)).status, 400);
  assert.equal((await call(`/public/clinics/${clinic.id}/doctors/${doctor.id}/slots?date=${addDays(dateKey(new Date()), 200)}`)).status, 400);
});

test('guest booking creates a login-less patient, then reuses it; patient data is never returned', async () => {
  const first = await book();
  assert.equal(first.status, 201);
  assert.match(first.body.reference, /^[A-Z2-9]{8}$/);
  assert.ok(first.body.manageToken);
  assert.ok(!first.text.includes('9800000001'), 'phone must not be echoed back');
  const p = await Patient.findOne({ clinic: clinic.id, email: 'guest1@example.com' });
  assert.ok(p && !p.user, 'guest patient has no login');

  const second = await book({ time: '09:30' });
  assert.equal(second.status, 201);
  assert.equal(await Patient.countDocuments({ email: 'guest1@example.com' }), 1, 'same contact reuses the record');
  const appt = await Appointment.findOne({ reference: first.body.reference });
  assert.equal(appt.source, 'online');
});

test('double booking returns 409 and leaves no orphan patient', async () => {
  const clash = await book({ name: 'Other Person', phone: '9800000002', email: 'other@example.com', time: '09:00' });
  assert.equal(clash.status, 409);
  assert.equal(await Patient.countDocuments({ email: 'other@example.com' }), 0);
});

test('validation: consent required, bad phone/email/date rejected, honeypot creates nothing', async () => {
  assert.equal((await book({ consent: false, time: '10:00' })).status, 400);
  assert.equal((await book({ phone: 'abc', time: '10:00' })).status, 400);
  assert.equal((await book({ email: 'nope', time: '10:00' })).status, 400);
  assert.equal((await book({ date: '2020-01-01', time: '10:00' })).status, 400);
  const before = await Appointment.countDocuments();
  const bot = await book({ name: 'Bot', email: 'bot@example.com', phone: '9800000009', time: '10:00', website: 'http://spam' });
  assert.equal(bot.status, 201);
  assert.equal(await Patient.countDocuments({ email: 'bot@example.com' }), 0);
  assert.equal(await Appointment.countDocuments(), before);
});

test('manage a booking by token or by reference + phone; wrong secrets get 404', async () => {
  const b = await book({ name: 'Manage Me', phone: '9800000003', email: 'manage@example.com', time: '10:30' });
  const { reference, manageToken } = b.body;

  assert.equal((await call('/public/bookings/lookup', { method: 'POST', body: { reference, token: manageToken } })).status, 200);
  const byPhone = await call('/public/bookings/lookup', { method: 'POST', body: { reference: reference.toLowerCase(), phone: '+977 98-0000-0003' } });
  assert.equal(byPhone.body.date, tomorrow);
  assert.equal((await call('/public/bookings/lookup', { method: 'POST', body: { reference, token: 'wrong' } })).status, 404);
  assert.equal((await call('/public/bookings/lookup', { method: 'POST', body: { reference, phone: '9800000999' } })).status, 404);
  assert.equal((await call('/public/bookings/lookup', { method: 'POST', body: { reference: 'ZZZZZZZZ', token: manageToken } })).status, 404);

  const moved = await call('/public/bookings/reschedule', { method: 'POST', body: { reference, token: manageToken, date: in2, time: '11:00' } });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.date, in2);
  assert.equal(moved.body.reference, reference, 'same reference keeps working');
  const patient = await Patient.findOne({ email: 'manage@example.com' });
  const old = await Appointment.findOne({ patient: patient.id, date: tomorrow, status: 'rescheduled' });
  assert.equal(old.reference, undefined, 'old appointment gives up the reference');

  const cancelled = await call('/public/bookings/cancel', { method: 'POST', body: { reference, token: manageToken } });
  assert.equal(cancelled.body.status, 'cancelled');
  assert.equal((await call('/public/bookings/cancel', { method: 'POST', body: { reference, token: manageToken } })).status, 409);
  // the freed slot can be booked again
  assert.equal((await book({ name: 'Next', phone: '9800000004', email: 'next@example.com', date: in2, time: '11:00' })).status, 201);
});

test('registration: plain sign-up works; claiming guest bookings needs the emailed code', async () => {
  const plain = await call('/auth/register', { method: 'POST', body: { clinicId: clinic.id, name: 'New Person', email: 'new@example.com', phone: '9800000005', password: 'longenough1' } });
  assert.equal(plain.status, 201);
  assert.equal(plain.body.user.role, 'patient');
  assert.ok(plain.body.token);
  assert.equal(plain.text.includes('passwordHash'), false);
  assert.equal((await call('/auth/register', { method: 'POST', body: { clinicId: clinic.id, name: 'Dup', email: 'new@example.com', phone: '9800000005', password: 'longenough1' } })).status, 409);
  assert.equal((await call('/auth/register', { method: 'POST', body: { clinicId: clinic.id, name: 'Weak', email: 'weak@example.com', phone: '9800000006', password: 'short' } })).status, 400);

  // guest1 booked earlier without an account; now registers with the same email + phone
  const body = { clinicId: clinic.id, name: 'Test Guest', email: 'guest1@example.com', phone: '+977 9800000001', password: 'longenough1' };
  const first = await call('/auth/register', { method: 'POST', body });
  assert.equal(first.status, 202, 'code required before taking over earlier bookings');
  assert.equal(first.body.verify, true);
  assert.equal(await User.countDocuments({ email: 'guest1@example.com' }), 0, 'no account yet');

  const patient = await Patient.findOne({ email: 'guest1@example.com' });
  const right = claimCode(patient.id, 'guest1@example.com');
  const wrong = await call('/auth/register', { method: 'POST', body: { ...body, code: right === '123456' ? '654321' : '123456' } });
  assert.equal(wrong.status, 400);
  assert.equal(await User.countDocuments({ email: 'guest1@example.com' }), 0);

  const ok = await call('/auth/register', { method: 'POST', body: { ...body, code: right } });
  assert.equal(ok.status, 201);
  const linked = await Patient.findById(patient.id);
  assert.equal(String(linked.user), String(ok.body.user.id ?? ok.body.user._id));

  const mine = await call('/portal/appointments', { token: ok.body.token });
  assert.equal(mine.status, 200);
  assert.ok(mine.body.length >= 2, 'earlier guest bookings appear in the portal history');
});

test('a signed-in patient booking on the public page is linked to their own record', async () => {
  const login = await call('/auth/login', { method: 'POST', body: { email: 'new@example.com', password: 'longenough1' } });
  const res = await call(`/public/clinics/${clinic.id}/appointments`, {
    method: 'POST', token: login.body.token, body: guest({ doctor: doctor.id, name: 'ignored', phone: '9800000005', email: 'new@example.com', time: '11:30' }),
  });
  assert.equal(res.status, 201);
  const appt = await Appointment.findOne({ reference: res.body.reference });
  const patient = await Patient.findById(appt.patient);
  assert.equal(patient.email, 'new@example.com');
  assert.ok(patient.user, 'linked to the account');
  assert.equal(appt.source, 'portal');
});

test('unknown clinic/doctor ids give 404, not a crash', async () => {
  assert.equal((await call('/public/clinics/not-an-id/doctors')).status, 404);
  assert.equal((await call(`/public/clinics/${clinic.id}/doctors/${new mongoose.Types.ObjectId()}`)).status, 404);
});

test('admin edits the landing-page profile and the public clinic endpoint serves it', async () => {
  await User.create({ clinic: clinic.id, name: 'Admin', email: 'admin@example.com', role: 'clinic_admin', passwordHash: await User.hashPassword('adminpass123') });
  const login = await call('/auth/login', { method: 'POST', body: { email: 'admin@example.com', password: 'adminpass123' } });
  const profile = {
    tagline: 'Care for all', about: 'About text', established: 2009,
    founder: { name: 'Dr Founder', title: 'Founder', bio: 'Bio', message: 'Hello' },
    stats: [{ value: '15+', label: 'Years' }], facilities: [{ title: 'Lab', text: 'Tests' }], hours: [{ days: 'Mon-Fri', time: '9-5' }],
  };
  assert.equal((await call('/admin/clinic', { method: 'PATCH', token: login.body.token, body: { name: 'Anand Clinic', profile } })).status, 200);
  const pub = await call('/public/clinics/default');
  assert.equal(pub.body.name, 'Anand Clinic');
  assert.equal(pub.body.profile.founder.name, 'Dr Founder');
  assert.equal(pub.body.profile.stats[0].value, '15+');
  // not public data, never exposed here
  assert.equal(pub.text.includes('notificationChannels'), false);
  // validation + permissions
  assert.equal((await call('/admin/clinic', { method: 'PATCH', token: login.body.token, body: { profile: { established: 1500 } } })).status, 400);
  assert.equal((await call('/admin/clinic', { method: 'PATCH', body: { name: 'Hacked' } })).status, 401);
  const patient = await call('/auth/login', { method: 'POST', body: { email: 'new@example.com', password: 'longenough1' } });
  assert.equal((await call('/admin/clinic', { method: 'PATCH', token: patient.body.token, body: { name: 'Hacked' } })).status, 403);
});
