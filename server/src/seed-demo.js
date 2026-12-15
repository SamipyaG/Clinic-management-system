// Adds realistic demo data (doctors, services, patients, appointments) to the first clinic so the public site and
// staff screens have something to show. Safe to re-run: existing records are skipped, nothing is deleted.
// Usage: npm run seed:demo   (optional: DEMO_PASSWORD=... for the demo staff logins)
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { Clinic } from './models/Clinic.js';
import { Department } from './models/Department.js';
import { Doctor } from './models/Doctor.js';
import { User } from './models/User.js';
import { Patient } from './models/Patient.js';
import { Appointment } from './models/Appointment.js';
import { ServiceItem } from './models/Purchase.js';
import { generatePatientId } from './routes/patients.js';
import { bookAppointment } from './services/appointments.js';
import { getDoctorSlots } from './services/availability.js';
import { newReference, newToken, hashToken } from './services/guest.js';
import { addDays, dateKey } from './utils/time.js';

const password = process.env.DEMO_PASSWORD ?? 'Demo@12345';
await mongoose.connect(env.mongoUri);
const clinic = await Clinic.findOne().sort('createdAt');
if (!clinic) {
  console.error('No clinic found. Run `ADMIN_PASSWORD=... npm run seed` first.');
  process.exit(1);
}
const PROFILE = {
  tagline: 'Caring for Kathmandu families, one visit at a time',
  about:
    'Anand Clinic began as a two-room practice in Lazimpat and has grown into a trusted multi-specialty family clinic. '
    + 'We combine experienced doctors, modern diagnostics and a warm, unhurried approach so every patient feels heard. '
    + 'From newborn vaccinations to heart check-ups, you can find the right doctor, see real prices and book in minutes.',
  mission: 'To make good medical care easy to reach, clearly priced and delivered with kindness.',
  vision: 'A healthier community where nobody delays seeing a doctor because it feels complicated or costly.',
  established: 2009,
  emergencyPhone: '9801000000',
  founder: {
    name: 'Dr Anand Prasad Pandey',
    title: 'Founder & Chief Medical Officer',
    bio: 'Dr Pandey trained in internal medicine and spent a decade in district hospitals before opening Anand Clinic in 2009. '
      + 'He still sees patients every week and personally reviews the clinic\'s care standards.',
    message: 'I started this clinic because I saw how often people waited too long to get help. '
      + 'Our promise is simple: listen first, explain clearly, and treat every family the way we would treat our own.',
  },
  stats: [
    { value: '15+', label: 'Years of care' },
    { value: '40,000+', label: 'Patients served' },
    { value: '6', label: 'Specialist doctors' },
    { value: '98%', label: 'Patient satisfaction' },
  ],
  highlights: [
    { title: 'Book in minutes', text: 'See live availability and reserve a time online without creating an account.' },
    { title: 'Clear, fair prices', text: 'Consultation fees and procedure prices are published, so there are no surprises at the counter.' },
    { title: 'Experienced doctors', text: 'Qualified specialists across six departments, all under one roof.' },
    { title: 'Your records, your way', text: 'Optionally create an account to keep prescriptions, lab reports and visit history together.' },
  ],
  facilities: [
    { title: 'Diagnostic laboratory', text: 'Routine and specialised blood tests with reports ready the same day.' },
    { title: 'In-house pharmacy', text: 'Prescribed medicines available on site, checked for expiry and stock.' },
    { title: 'ECG & echocardiography', text: 'Heart screening with a consultant cardiologist.' },
    { title: 'Ultrasound', text: 'Abdominal and obstetric scans in a comfortable, private room.' },
    { title: 'Child-friendly care', text: 'Vaccinations and paediatric check-ups in a calm, play-friendly space.' },
    { title: 'Minor procedures', text: 'Dressings, suturing and plaster application without the hospital queue.' },
  ],
  testimonials: [
    { name: 'Sarita A., Imadol', text: 'Booked online at night and was seen the next morning. The doctor actually explained everything. Rare these days.' },
    { name: 'Ramesh P., Kalanki', text: 'Prices were clear before I came, and the waiting time was short. I now bring my whole family here.' },
    { name: 'Pooja M., Kirtipur', text: 'Friendly staff and a very clean clinic. My daughter was not scared at all during her vaccination.' },
  ],
  hours: [
    { days: 'Sunday - Thursday', time: '9:00 AM - 4:00 PM' },
    { days: 'Friday', time: '9:00 AM - 1:00 PM' },
    { days: 'Saturday', time: 'Closed (emergencies only)' },
  ],
};
await Clinic.updateOne(
  { _id: clinic._id },
  { $set: {
    name: 'Anand Clinic',
    address: clinic.address ?? 'Lazimpat, Kathmandu',
    phone: clinic.phone ?? '01-4412345',
    email: clinic.email ?? 'info@anandclinic.example',
    ...(!clinic.profile?.about && { profile: PROFILE }),
  } },
);

const added = { departments: 0, doctors: 0, services: 0, patients: 0, appointments: 0 };

// ---- departments --------------------------------------------------------------------------------------------
const DEPTS = {};
for (const [name, description] of [
  ['General Medicine', 'Check-ups, fever, infections and long-term conditions'],
  ['Pediatrics', 'Care for babies, children and teenagers'],
  ['Gynecology', "Women's health, pregnancy care and family planning"],
  ['Orthopedics', 'Bones, joints, sports injuries and back pain'],
  ['Dermatology', 'Skin, hair and nail conditions'],
  ['Cardiology', 'Heart health, blood pressure and ECG'],
]) {
  let d = await Department.findOne({ clinic: clinic._id, name });
  if (!d) { d = await Department.create({ clinic: clinic._id, name, description }); added.departments += 1; }
  DEPTS[name] = d;
}

// ---- doctors (fee in minor units: 80000 = NPR 800.00) ---------------------------------------------------------
const weekdays = [0, 1, 2, 3, 4]; // Sun-Thu working week in Nepal; Friday half day
const sched = (days, start, end, breakStart = '13:00', breakEnd = '14:00') =>
  days.map((day) => ({ day, start, end, breaks: end > breakEnd && start < breakStart ? [{ start: breakStart, end: breakEnd }] : [] }));

const DOCTORS = [
  { name: 'Dr Anita Sharma', email: 'anita.sharma@mainclinic.example', dept: 'General Medicine', spec: 'Family physician', qual: 'MBBS, MD (General Practice)', fee: 80000, slot: 20, schedule: sched([...weekdays, 5], '09:00', '16:00') },
  { name: 'Dr Rajesh Karki', email: 'rajesh.karki@mainclinic.example', dept: 'Cardiology', spec: 'Consultant cardiologist', qual: 'MBBS, MD, DM (Cardiology)', fee: 150000, slot: 30, schedule: sched([0, 2, 4], '10:00', '15:00') },
  { name: 'Dr Sunita Thapa', email: 'sunita.thapa@mainclinic.example', dept: 'Pediatrics', spec: 'Pediatrician', qual: 'MBBS, MD (Pediatrics)', fee: 100000, slot: 20, schedule: sched([0, 1, 3, 4], '09:30', '14:30') },
  { name: 'Dr Prakash Adhikari', email: 'prakash.adhikari@mainclinic.example', dept: 'Orthopedics', spec: 'Orthopedic surgeon', qual: 'MBBS, MS (Orthopedics)', fee: 120000, slot: 30, schedule: sched([1, 2, 3], '11:00', '17:00') },
  { name: 'Dr Mina Gurung', email: 'mina.gurung@mainclinic.example', dept: 'Gynecology', spec: 'Obstetrician & gynecologist', qual: 'MBBS, MD (OB/GYN)', fee: 120000, slot: 30, schedule: sched([0, 1, 2, 3, 4], '10:00', '14:00') },
  { name: 'Dr Bikash Shrestha', email: 'bikash.shrestha@mainclinic.example', dept: 'Dermatology', spec: 'Dermatologist', qual: 'MBBS, MD (Dermatology)', fee: 100000, slot: 15, schedule: sched([2, 3, 4, 5], '12:00', '18:00', '15:00', '15:30') },
];

const doctorDocs = [];
for (const d of DOCTORS) {
  let user = await User.findOne({ email: d.email });
  if (!user) {
    user = await User.create({
      clinic: clinic._id, organization: clinic.organization, name: d.name, email: d.email, role: 'doctor',
      phone: `98${Math.floor(10000000 + Math.random() * 89999999)}`, passwordHash: await User.hashPassword(password),
    });
  }
  let doc = await Doctor.findOne({ user: user._id });
  if (!doc) {
    doc = await Doctor.create({
      clinic: clinic._id, user: user._id, department: DEPTS[d.dept]._id, specialization: d.spec, qualification: d.qual,
      consultationFee: d.fee, slotMinutes: d.slot, maxDailyAppointments: 0, schedule: d.schedule,
    });
    added.doctors += 1;
  }
  doctorDocs.push(doc);
}

if (!(await User.exists({ email: 'reception@mainclinic.example' }))) {
  await User.create({
    clinic: clinic._id, organization: clinic.organization, name: 'Kabita Basnet', email: 'reception@mainclinic.example',
    role: 'receptionist', passwordHash: await User.hashPassword(password),
  });
}

// ---- services (price list) --------------------------------------------------------------------------------------
for (const [name, category, price] of [
  ['General consultation follow-up', 'service', 50000],
  ['ECG (12 lead)', 'procedure', 60000],
  ['Echocardiogram', 'procedure', 250000],
  ['Blood pressure & sugar check', 'service', 15000],
  ['Wound dressing', 'procedure', 30000],
  ['Suturing (minor)', 'procedure', 80000],
  ['Plaster / cast application', 'procedure', 200000],
  ['Nebulization', 'procedure', 40000],
  ['Child vaccination (per dose)', 'service', 50000],
  ['Ultrasound (abdomen)', 'procedure', 180000],
  ['Pap smear', 'procedure', 120000],
  ['Health check-up package', 'service', 450000],
]) {
  if (!(await ServiceItem.exists({ clinic: clinic._id, name }))) {
    await ServiceItem.create({ clinic: clinic._id, name, category, price });
    added.services += 1;
  }
}

// ---- patients --------------------------------------------------------------------------------------------------
const PATIENTS = [
  ['Sita Gurung', 'female', '1991-04-12', '9841234501', 'sita.gurung@example.com', 'Baneshwor, Kathmandu', 'O+', ['Penicillin']],
  ['Ramesh Poudel', 'male', '1978-09-03', '9851234502', 'ramesh.poudel@example.com', 'Kalanki, Kathmandu', 'B+', []],
  ['Anjali Rai', 'female', '1999-01-25', '9861234503', 'anjali.rai@example.com', 'Patan, Lalitpur', 'A+', []],
  ['Hari Bahadur Thapa', 'male', '1957-06-18', '9841234504', null, 'Bhaktapur', 'AB+', ['Dust']],
  ['Pooja Maharjan', 'female', '1988-11-30', '9801234505', 'pooja.maharjan@example.com', 'Kirtipur', 'O-', []],
  ['Suman Tamang', 'male', '2016-03-09', '9818234506', null, 'Budhanilkantha', 'B+', []],
  ['Gita Koirala', 'female', '1969-12-02', '9841234507', 'gita.koirala@example.com', 'Chabahil, Kathmandu', 'A-', ['Sulfa drugs']],
  ['Nabin Shrestha', 'male', '1995-07-21', '9851234508', 'nabin.shrestha@example.com', 'Thamel, Kathmandu', 'O+', []],
  ['Kamala Basnet', 'female', '1983-02-14', '9861234509', null, 'Tokha', 'B-', []],
  ['Dipesh Lama', 'male', '2003-08-05', '9803234510', 'dipesh.lama@example.com', 'Boudha, Kathmandu', 'A+', []],
  ['Sarita Adhikari', 'female', '1975-05-27', '9841234511', 'sarita.adhikari@example.com', 'Imadol, Lalitpur', 'AB-', []],
  ['Bishnu Prasad Ghimire', 'male', '1962-10-10', '9851234512', null, 'Balaju, Kathmandu', 'O+', ['Aspirin']],
];
const patientDocs = [];
for (const [name, gender, dob, phone, email, address, bloodGroup, allergies] of PATIENTS) {
  let p = await Patient.findOne({ clinic: clinic._id, phone });
  if (!p) {
    p = await Patient.create({
      clinic: clinic._id, patientId: await generatePatientId(clinic._id), name, gender, dob: new Date(dob), phone, email: email ?? undefined,
      address, bloodGroup, allergies,
    });
    added.patients += 1;
  }
  patientDocs.push(p);
}

// ---- appointments over the next days: [patient, doctor, first day offset, nth free slot, reason, booked online?] ---------
const today = dateKey(new Date());
const PLAN = [
  [0, 0, 1, 0, 'Fever and cough for three days', true],
  [1, 1, 1, 1, 'Chest discomfort, follow-up ECG', false],
  [2, 4, 1, 0, 'Routine antenatal check-up', true],
  [3, 0, 1, 3, 'Blood pressure review', false],
  [4, 5, 2, 0, 'Skin rash on arms', true],
  [5, 2, 1, 1, 'Cold and sore throat', false],
  [6, 3, 2, 1, 'Knee pain when climbing stairs', false],
  [7, 5, 2, 2, 'Acne treatment follow-up', true],
  [8, 4, 3, 0, 'Irregular periods', false],
  [9, 3, 2, 0, 'Ankle sprain after football', true],
  [10, 1, 3, 0, 'High blood pressure check', false],
  [11, 0, 1, 5, 'Diabetes review, sugar monitoring', false],
];
for (const [pi, di, startOffset, nth, reason, online] of PLAN) {
  const patient = patientDocs[pi];
  const doctor = doctorDocs[di];
  if (await Appointment.exists({ patient: patient._id, status: { $in: ['booked', 'confirmed'] } })) continue;
  for (let off = startOffset; off < startOffset + 10; off += 1) {
    const date = addDays(today, off);
    const { slots } = await getDoctorSlots(doctor._id, clinic._id, date);
    if (slots.length <= nth) continue;
    await bookAppointment({
      clinic: clinic._id, patient: patient._id, doctor: doctor._id, date, startMinutes: slots[nth].start, reason,
      source: online ? 'online' : 'staff', status: nth % 2 === 0 ? 'confirmed' : 'booked',
      ...(online && { reference: newReference(), manageToken: hashToken(newToken()) }),
    });
    added.appointments += 1;
    break;
  }
}

console.log('Added:', added);
console.log(`Demo staff logins (password: ${password}):`);
console.log('  receptionist  reception@mainclinic.example');
for (const d of DOCTORS) console.log(`  doctor        ${d.email}`);
await mongoose.disconnect();
