import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLoad } from '../hooks.js';
import { money } from '../format.js';
import { Avatar, DateStrip, Notice, Skeleton, TimeSlots, WeeklySchedule } from './components.jsx';
import { availabilityText, clinicPath, dateOffset, doctorName, fmtDay, pub, useClinic } from './publicApi.js';

function Profile({ clinic, id }) {
  const navigate = useNavigate();
  const { data: doctor, error, loading, reload } = useLoad(() => pub(clinicPath(clinic, `/doctors/${id}`)), [clinic.id, id]);
  const [date, setDate] = useState(null);
  const [time, setTime] = useState(null);

  useEffect(() => {
    if (doctor && !date) setDate(doctor.nextAvailable?.date ?? dateOffset(1));
  }, [doctor, date]);

  const workDays = useMemo(() => new Set((doctor?.schedule ?? []).map((s) => s.day)), [doctor]);
  const leaves = (doctor?.leaves ?? []).filter((l) => l.to >= dateOffset(0));

  if (loading) return <div className="pb-wrap pb-section"><Skeleton count={1} height={320} /></div>;
  if (error) {
    return (
      <div className="pb-wrap pb-section">
        <Notice tone="error" onRetry={error.status === 404 ? undefined : reload}>{error.status === 404 ? 'We could not find that doctor.' : error.message}</Notice>
        <Link to="/doctors">Back to all doctors</Link>
      </div>
    );
  }
  const a = availabilityText(doctor.nextAvailable);

  return (
    <div className="pb-wrap">
      <p className="pb-page-head"><Link to="/doctors">&larr; All doctors</Link></p>
      <div className="pb-card" style={{ display: 'flex', gap: '1.25rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <Avatar name={doctor.name} size={84} />
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 style={{ fontSize: '1.8rem' }}>{doctorName(doctor.name)}</h1>
          <p className="muted" style={{ margin: '.3rem 0' }}>{[doctor.specialization, doctor.department?.name].filter(Boolean).join(' - ')}</p>
          {doctor.qualification && <p className="pb-small" style={{ margin: 0 }}>{doctor.qualification}</p>}
          <p className={`pb-avail ${a.tone}`} style={{ marginTop: '.6rem' }}><span className="pb-dot" />{a.text}</p>
        </div>
        <div>
          <small className="muted">Consultation fee</small>
          <div className="pb-price" style={{ fontSize: '1.4rem' }}>{doctor.consultationFee ? money(doctor.consultationFee, clinic.currency) : 'On request'}</div>
        </div>
      </div>

      <div className="pb-book pb-section">
        <section className="pb-card" aria-labelledby="slots-h">
          <h2 id="slots-h" style={{ marginBottom: '1rem' }}>Pick a time</h2>
          <DateStrip value={date} onChange={(d) => { setDate(d); setTime(null); }} workDays={workDays} />
          <TimeSlots clinic={clinic} doctor={doctor} date={date} value={time} onChange={setTime} />
          <div className="pb-actions">
            <span className="muted">{time ? `${fmtDay(date)} selected` : 'Select a time to continue'}</span>
            <button type="button" disabled={!time} onClick={() => navigate(`/book?doctor=${doctor.id}&date=${date}&time=${time}`)}>Book this time</button>
          </div>
        </section>

        <aside className="pb-card pb-aside" aria-labelledby="week-h">
          <h3 id="week-h" style={{ marginBottom: '.75rem' }}>Weekly schedule</h3>
          <WeeklySchedule doctor={doctor} />
          {leaves.length > 0 && (
            <>
              <h3 style={{ margin: '1rem 0 .4rem' }}>Away</h3>
              <ul className="pb-small" style={{ margin: 0, paddingLeft: '1.1rem' }}>
                {leaves.map((l) => <li key={l.from + l.to}>{l.from === l.to ? fmtDay(l.from) : `${fmtDay(l.from)} to ${fmtDay(l.to)}`}</li>)}
              </ul>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

export default function DoctorProfile() {
  const { id } = useParams();
  const { clinic } = useClinic();
  return clinic ? <Profile clinic={clinic} id={id} /> : <div className="pb-wrap pb-section"><Skeleton count={1} height={320} /></div>;
}
