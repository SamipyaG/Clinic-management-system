import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useLoad } from '../hooks.js';
import { money } from '../format.js';
import { DateStrip, DoctorCard, Notice, Skeleton, Stepper, TimeSlots } from './components.jsx';
import { clinicPath, dateOffset, doctorName, fmtClock, fmtLongDay, pub, useClinic } from './publicApi.js';

const STEPS = ['Doctor', 'Date & time', 'Your details'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const validate = (f) => {
  const e = {};
  if (f.name.trim().length < 2) e.name = 'Please enter your full name';
  if (!/^[+\d][\d\s\-()]{5,}$/.test(f.phone.trim()) || f.phone.replace(/\D/g, '').length < 7) e.phone = 'Enter a valid phone number';
  if (!EMAIL.test(f.email.trim())) e.email = 'Enter a valid email address';
  if (f.reason.length > 500) e.reason = 'Please keep this under 500 characters';
  if (!f.consent) e.consent = 'Please accept to continue';
  return e;
};

function Wizard({ clinic }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [params] = useSearchParams();
  const doctors = useLoad(() => pub(clinicPath(clinic, '/doctors')), [clinic.id]);
  const depts = useLoad(() => pub(clinicPath(clinic, '/departments')), [clinic.id]);

  const [dept, setDept] = useState(params.get('dept') ?? '');
  const [doctorId, setDoctorId] = useState(params.get('doctor') ?? '');
  const [date, setDate] = useState(params.get('date') ?? '');
  const [time, setTime] = useState(params.get('time') ?? null);
  const [step, setStep] = useState(params.get('doctor') ? (params.get('time') && params.get('date') ? 2 : 1) : 0);
  const signedInPatient = user?.role === 'patient';
  const [form, setForm] = useState({
    name: signedInPatient ? user.name ?? '' : '', phone: signedInPatient ? user.phone ?? '' : '', email: signedInPatient ? user.email ?? '' : '',
    reason: '', consent: false, website: '',
  });
  const [touched, setTouched] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const doctor = useMemo(() => doctors.data?.find((d) => d.id === doctorId), [doctors.data, doctorId]);
  const workDays = useMemo(() => new Set((doctor?.schedule ?? []).map((s) => s.day)), [doctor]);
  const errors = validate(form);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  // A link to an unknown/inactive doctor falls back to the first step instead of a blank page.
  useEffect(() => {
    if (doctors.data && doctorId && !doctor) { setDoctorId(''); setTime(null); setStep(0); }
  }, [doctors.data, doctorId, doctor]);
  useEffect(() => {
    if (doctor && !date) setDate(doctor.nextAvailable?.date ?? dateOffset(1));
  }, [doctor, date]);
  useEffect(() => {
    if (step === 2 && (!time || !date)) setStep(1);
  }, [step, time, date]);

  const pickDoctor = (d) => {
    setDoctorId(d.id);
    setDate(params.get('date') ?? d.nextAvailable?.date ?? dateOffset(1));
    setTime(null);
    setStep(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const submit = async (e) => {
    e.preventDefault();
    setTouched({ name: true, phone: true, email: true, reason: true, consent: true });
    if (Object.keys(errors).length) return;
    setBusy(true);
    setError(null);
    try {
      const r = await pub(clinicPath(clinic, '/appointments'), {
        method: 'POST',
        auth: true,
        body: {
          name: form.name.trim(), phone: form.phone.trim(), email: form.email.trim(), doctor: doctorId, date, time,
          reason: form.reason.trim() || undefined, consent: true, website: form.website || undefined,
        },
      });
      navigate(`/booking/${r.reference}?t=${encodeURIComponent(r.manageToken)}`, { state: { fresh: true } });
    } catch (err) {
      if (err.status === 409) {
        setError(new Error('Sorry, that time was just booked by someone else. Please choose another time.'));
        setTime(null);
        setReloadKey((k) => k + 1);
        setStep(1);
      } else {
        setError(err);
      }
    } finally {
      setBusy(false);
    }
  };

  const visibleDoctors = (doctors.data ?? []).filter((d) => !dept || d.department?.id === dept);
  const fieldError = (k) => touched[k] && errors[k];
  const bind = (k) => ({ value: form[k], onChange: set(k), onBlur: () => setTouched((t) => ({ ...t, [k]: true })), 'aria-invalid': Boolean(fieldError(k)), 'aria-describedby': fieldError(k) ? `err-${k}` : undefined });

  return (
    <div className="pb-wrap">
      <div className="pb-page-head"><h1>Book an appointment</h1><p>No account needed. It takes about a minute.</p></div>
      <Stepper steps={STEPS} current={step} />
      <div className="pb-book">
        <div>
          {error && <Notice tone="error">{error.message}</Notice>}

          {step === 0 && (
            <section aria-labelledby="s0">
              <h2 id="s0" style={{ marginBottom: '.75rem' }}>Who would you like to see?</h2>
              <div className="pb-filters">
                <select aria-label="Department" value={dept} onChange={(e) => setDept(e.target.value)}>
                  <option value="">All departments</option>
                  {(depts.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              {doctors.loading ? <Skeleton count={4} /> : doctors.error ? <Notice tone="error" onRetry={doctors.reload}>{doctors.error.message}</Notice> : (
                visibleDoctors.length ? <div className="pb-grid">{visibleDoctors.map((d) => <DoctorCard key={d.id} doctor={d} clinic={clinic} selected={d.id === doctorId} onSelect={pickDoctor} />)}</div>
                  : <div className="pb-empty"><strong>No doctors in this department.</strong></div>
              )}
            </section>
          )}

          {step === 1 && doctor && (
            <section className="pb-card" aria-labelledby="s1">
              <h2 id="s1" style={{ marginBottom: '1rem' }}>Choose a date and time</h2>
              <DateStrip value={date} onChange={(d) => { setDate(d); setTime(null); }} workDays={workDays} />
              <TimeSlots clinic={clinic} doctor={doctor} date={date} value={time} onChange={setTime} reloadKey={reloadKey} />
              <div className="pb-actions">
                <button type="button" className="secondary" onClick={() => setStep(0)}>Back</button>
                <button type="button" disabled={!time} onClick={() => setStep(2)}>Continue</button>
              </div>
            </section>
          )}

          {step === 2 && doctor && (
            <form className="pb-card" onSubmit={submit} noValidate aria-labelledby="s2">
              <h2 id="s2" style={{ marginBottom: '1rem' }}>Your details</h2>
              {signedInPatient
                ? <Notice>Booking as <b>{user.name}</b>. This visit will be saved to your records.</Notice>
                : <p className="muted pb-small" style={{ marginTop: 0 }}>We use these only to manage your appointment and send a confirmation.</p>}
              <div className="form-grid">
                <label className="field"><span>Full name *</span><input autoComplete="name" required {...bind('name')} />{fieldError('name') && <small id="err-name" className="pb-field-error">{errors.name}</small>}</label>
                <label className="field"><span>Phone *</span><input type="tel" autoComplete="tel" inputMode="tel" required {...bind('phone')} />{fieldError('phone') && <small id="err-phone" className="pb-field-error">{errors.phone}</small>}</label>
                <label className="field"><span>Email *</span><input type="email" autoComplete="email" required {...bind('email')} />{fieldError('email') && <small id="err-email" className="pb-field-error">{errors.email}</small>}</label>
              </div>
              <label className="field"><span>Reason for visit (optional)</span><textarea maxLength={500} {...bind('reason')} /></label>
              <div className="pb-trap" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} /></label></div>
              <label className="pb-check">
                <input type="checkbox" checked={form.consent} onChange={set('consent')} aria-invalid={Boolean(fieldError('consent'))} />
                <span>I agree that the clinic may contact me about this appointment and store these details to manage it.</span>
              </label>
              {fieldError('consent') && <p className="pb-field-error" role="alert">{errors.consent}</p>}
              <div className="pb-actions">
                <button type="button" className="secondary" onClick={() => setStep(1)} disabled={busy}>Back</button>
                <button disabled={busy}>{busy ? 'Booking...' : 'Confirm booking'}</button>
              </div>
            </form>
          )}
          {step > 0 && !doctor && doctors.loading && <Skeleton count={1} height={260} />}
        </div>

        <aside className="pb-card pb-aside" aria-label="Your booking">
          <h3 style={{ marginBottom: '.75rem' }}>Your booking</h3>
          <dl>
            <dt>Doctor</dt><dd>{doctor ? doctorName(doctor.name) : '-'}</dd>
            <dt>Date</dt><dd>{step > 0 && date ? fmtLongDay(date) : '-'}</dd>
            <dt>Time</dt><dd>{time ? fmtClock(time) : '-'}</dd>
            <dt>Fee</dt><dd>{doctor?.consultationFee ? money(doctor.consultationFee, clinic.currency) : '-'}</dd>
          </dl>
          <p className="pb-small muted" style={{ marginBottom: 0 }}>Pay at the clinic. Need to change plans? You can reschedule or cancel from your confirmation.</p>
          {!user && <p className="pb-small" style={{ marginBottom: 0 }}>Have an account? <Link to="/login">Log in</Link> to book faster.</p>}
        </aside>
      </div>
    </div>
  );
}

export default function Book() {
  const { clinic } = useClinic();
  return clinic ? <Wizard clinic={clinic} /> : <div className="pb-wrap pb-section"><Skeleton count={3} /></div>;
}
