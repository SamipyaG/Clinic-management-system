import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { Badge } from '../components/ui.jsx';
import { DateStrip, Notice, Skeleton, TimeSlots } from './components.jsx';
import { clinicPath, dateOffset, doctorName, downloadIcs, fmtClock, fmtLongDay, pub, useClinic } from './publicApi.js';

const CHANGEABLE = ['booked', 'confirmed'];

function Ticket({ clinic, reference }) {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const { state } = useLocation();
  const token = params.get('t');
  const [creds, setCreds] = useState(token ? { token } : state?.phone ? { phone: state.phone } : null);
  const [phone, setPhone] = useState('');
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(Boolean(creds));
  const [mode, setMode] = useState(null); // 'reschedule' | 'cancel'
  const [date, setDate] = useState(dateOffset(1));
  const [time, setTime] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const call = useCallback((action, extra) => pub(`/bookings/${action}`, { method: 'POST', body: { reference, ...creds, ...extra } }), [reference, creds]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setBooking(await call('lookup'));
    } catch (e) {
      setError(e);
      if (e.status === 404 && !token) setCreds(null); // wrong phone: ask again
    } finally {
      setLoading(false);
    }
  }, [call, token]);

  useEffect(() => { if (creds) load(); }, [creds]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (action, extra) => {
    setBusy(true);
    setError(null);
    try {
      setBooking(await call(action, extra));
      setMode(null);
      setTime(null);
    } catch (e) {
      setError(e);
      if (e.status === 409) setTime(null);
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked: the URL is still in the address bar */ }
  };

  if (!creds) {
    return (
      <div className="pb-wrap pb-ticket pb-section">
        <form className="pb-card" onSubmit={(e) => { e.preventDefault(); setCreds({ phone }); }}>
          <h1 style={{ fontSize: '1.5rem' }}>Find your booking</h1>
          <p className="muted">Reference <b>{reference}</b>. Enter the phone number you booked with.</p>
          {error && <Notice tone="error">{error.message}</Notice>}
          <label className="field"><span>Phone number</span><input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" /></label>
          <button>Show my booking</button>
        </form>
      </div>
    );
  }
  if (loading && !booking) return <div className="pb-wrap pb-ticket pb-section"><Skeleton count={1} height={320} /></div>;
  if (!booking) return <div className="pb-wrap pb-ticket pb-section"><Notice tone="error" onRetry={load}>{error?.message}</Notice><Link to="/manage">Try another reference</Link></div>;

  const fresh = state?.fresh && booking.status !== 'cancelled';
  const changeable = CHANGEABLE.includes(booking.status);
  const workDays = new Set((booking.doctor?.schedule ?? []).map((s) => s.day));

  return (
    <div className="pb-wrap pb-ticket pb-section">
      <div className="pb-card">
        {fresh && <div className="pb-check-big" aria-hidden="true">&#10003;</div>}
        <h1 style={{ fontSize: '1.6rem' }}>{fresh ? 'Your appointment is booked' : 'Your booking'}</h1>
        {fresh && <p className="muted">A confirmation is on its way to your email and phone. Keep this reference to manage your booking.</p>}
        <p style={{ margin: '1rem 0 0' }} className="muted">Booking reference</p>
        <div className="ref" aria-label={`Reference ${booking.reference.split('').join(' ')}`}>{booking.reference}</div>
        <dl className="pb-kv">
          <dt>Status</dt><dd><Badge value={booking.status} /></dd>
          <dt>Doctor</dt><dd>{doctorName(booking.doctor?.name)}{booking.doctor?.specialization ? ` (${booking.doctor.specialization})` : ''}</dd>
          <dt>When</dt><dd>{fmtLongDay(booking.date)}, {fmtClock(booking.startTime)}</dd>
          <dt>Patient</dt><dd>{booking.patientName}</dd>
          {booking.reason && (<><dt>Reason</dt><dd>{booking.reason}</dd></>)}
          <dt>Where</dt><dd>{[clinic.name, clinic.address].filter(Boolean).join(', ')}</dd>
        </dl>
        {error && <Notice tone="error">{error.message}</Notice>}
        <div className="row pb-no-print">
          <button type="button" className="secondary" onClick={() => downloadIcs(booking, clinic)}>Add to calendar</button>
          <button type="button" className="secondary" onClick={() => window.print()}>Print</button>
          {token && <button type="button" className="secondary" onClick={copyLink}>{copied ? 'Link copied' : 'Copy manage link'}</button>}
        </div>
      </div>

      {changeable && (
        <div className="pb-card pb-no-print" style={{ marginTop: '1rem' }}>
          {mode === null && (
            <div className="row spread">
              <span>Plans changed?</span>
              <div className="row">
                <button type="button" className="secondary" onClick={() => setMode('reschedule')}>Reschedule</button>
                <button type="button" className="secondary danger-text" style={{ color: 'var(--bad)' }} onClick={() => setMode('cancel')}>Cancel booking</button>
              </div>
            </div>
          )}
          {mode === 'cancel' && (
            <div role="alertdialog" aria-label="Confirm cancellation">
              <p style={{ marginTop: 0 }}>Cancel your appointment on <b>{fmtLongDay(booking.date)}</b> at <b>{fmtClock(booking.startTime)}</b>?</p>
              <div className="row">
                <button type="button" className="danger" disabled={busy} onClick={() => run('cancel')}>{busy ? 'Cancelling...' : 'Yes, cancel it'}</button>
                <button type="button" className="secondary" disabled={busy} onClick={() => setMode(null)}>Keep booking</button>
              </div>
            </div>
          )}
          {mode === 'reschedule' && (
            <div>
              <h2 style={{ marginBottom: '.75rem' }}>Choose a new time</h2>
              <DateStrip value={date} onChange={(d) => { setDate(d); setTime(null); }} workDays={workDays} />
              <TimeSlots clinic={clinic} doctor={booking.doctor} date={date} value={time} onChange={setTime} reloadKey={error?.status === 409 ? 1 : 0} />
              <div className="pb-actions">
                <button type="button" className="secondary" disabled={busy} onClick={() => setMode(null)}>Back</button>
                <button type="button" disabled={!time || busy} onClick={() => run('reschedule', { date, time })}>{busy ? 'Saving...' : 'Confirm new time'}</button>
              </div>
            </div>
          )}
        </div>
      )}
      {!changeable && <p className="muted pb-no-print" style={{ marginTop: '1rem' }}>This booking can no longer be changed online. Please call the clinic{clinic.phone ? ` on ${clinic.phone}` : ''}.</p>}

      {!user && (
        <div className="pb-card pb-no-print" style={{ marginTop: '1rem' }}>
          <strong>Want to keep your records in one place?</strong>
          <p className="muted" style={{ margin: '.3rem 0 .8rem' }}>Create a free account to see your appointment history, prescriptions and lab reports. Optional.</p>
          <Link to="/register" className="btn secondary">Create an account</Link>
        </div>
      )}
      <p className="pb-no-print" style={{ marginTop: '1rem' }}><Link to="/">Back to home</Link> | <Link to="/book">Book another</Link></p>
    </div>
  );
}

export default function BookingConfirm() {
  const { reference } = useParams();
  const { clinic } = useClinic();
  return clinic ? <Ticket clinic={clinic} reference={reference} /> : <div className="pb-wrap pb-section"><Skeleton count={1} height={320} /></div>;
}
