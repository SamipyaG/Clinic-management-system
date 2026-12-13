# Clinic Management System

This is the system to solve the problem for all the clinics in Nepal.

MERN clinic platform: patients, doctors, scheduling, queue, consultations, lab, pharmacy, billing and reports.

- Design, data model and algorithms: [docs/PLAN.md](docs/PLAN.md)

## Run the server

```bash
cd server
cp .env.example .env        # set JWT_SECRET
npm install
ADMIN_PASSWORD='choose-a-password' npm run seed   # creates clinic + admin@clinic.local
npm run dev
npm test                    # unit tests (no DB needed)
```

API base: `http://localhost:5000/api/v1`, health check: `/health`.

## Run the web app

```bash
cd client
npm install
npm run dev      # http://localhost:5173, proxies /api and /socket.io to the server on :5000
npm run build    # production bundle in client/dist
```

Sign in as the seeded admin, then create departments, doctors and staff under **Administration**.
Staff see only the areas their role allows. Patients get a portal login from their patient page.
The public waiting-room screen is at `/display/<clinicId>` (token numbers only, no sign-in).

## Status

All six phases are built: auth and roles, patients, doctors and scheduling, appointments and queue, clinical workflow, laboratory, pharmacy and inventory, billing, payments and receipts, expenses, reports, notifications and reminders, realtime updates, patient portal, documents, PDFs and QR codes, backups, system health, optional AI chart summaries and multi-clinic support, with a React web app on top. See docs/PLAN.md for design notes and limits.

## Public booking site (no login)

Visitors can browse doctors, availability and prices and book without an account; logging in is optional and
only adds saved records (`/portal`).

- Pages: `/` (home), `/doctors`, `/doctors/:id`, `/services`, `/book`, `/booking/:reference`, `/manage`, `/register`.
- API (unauthenticated, rate limited): `GET /api/v1/public/clinics/default`, `.../clinics/:id/{info,departments,doctors,doctors/:doctorId,doctors/:doctorId/slots?date=,services}`,
  `POST .../clinics/:id/appointments` (guest booking), `POST /public/bookings/{lookup,cancel,reschedule}` (reference + manage token or phone),
  `POST /api/v1/auth/register` (patient sign-up).
- Earlier guest bookings are attached to a new account only after the user enters a 6-digit code sent to the booking email
  (delivered through the notification gateway; printed to the server console when none is configured).
- Client setting `VITE_CLINIC_ID` pins the clinic; without it the first clinic is used. Optional server limits:
  `PUBLIC_BOOKING_LIMIT` (per hour per IP, default 8), `PUBLIC_MANAGE_LIMIT`, `REGISTER_LIMIT`.
