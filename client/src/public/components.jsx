import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { pub, clinicPath, DAYS, availabilityText, dateOffset, doctorName, fmtClock, fmtDay, initials } from './publicApi.js';
import { money } from '../format.js';

export const HORIZON_DAYS = 60;

export function Stepper({ steps, current }) {
  return (
    <ol className="pb-stepper" aria-label="Booking progress">
      {steps.map((s, i) => (
        <li key={s} className={i < current ? 'done' : i === current ? 'now' : ''} aria-current={i === current ? 'step' : undefined}>
          <span className="pb-step-dot">{i < current ? '✓' : i + 1}</span>
          <span className="pb-step-label">{s}</span>
        </li>
      ))}
    </ol>
  );
}

export const Avatar = ({ name, size = 56 }) => (
  <div className="pb-avatar" style={{ width: size, height: size, fontSize: size * 0.36 }} aria-hidden="true">{initials(name)}</div>
);

export function Skeleton({ count = 3, height = 150 }) {
  return (
    <div className="pb-grid" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => <div key={i} className="pb-skeleton" style={{ height }} />)}
    </div>
  );
}

export const Notice = ({ tone = 'info', children, onRetry }) => (
  <div className={`pb-notice ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
    <span>{children}</span>
    {onRetry && <button type="button" className="secondary small" onClick={onRetry}>Try again</button>}
  </div>
);

export function DoctorCard({ doctor, clinic, selected, onSelect }) {
  const a = availabilityText(doctor.nextAvailable);
  return (
    <article className={`pb-card pb-doctor ${selected ? 'selected' : ''}`}>
      <div className="pb-doctor-top">
        <Avatar name={doctor.name} />
        <div>
          <h3>{doctorName(doctor.name)}</h3>
          <p className="muted">{[doctor.specialization, doctor.department?.name].filter(Boolean).join(' - ') || 'General practice'}</p>
        </div>
      </div>
      {doctor.qualification && <p className="pb-small">{doctor.qualification}</p>}
      <p className={`pb-avail ${a.tone}`}><span className="pb-dot" />{a.text}</p>
      <div className="pb-doctor-foot">
        <strong>{doctor.consultationFee ? money(doctor.consultationFee, clinic?.currency) : 'Fee on request'}</strong>
        <div className="row">
          {onSelect ? (
            <button type="button" onClick={() => onSelect(doctor)} aria-pressed={selected}>{selected ? 'Selected' : 'Select'}</button>
          ) : (
            <>
              <Link className="btn secondary small" to={`/doctors/${doctor.id}`}>Profile</Link>
              <Link className="btn small" to={`/book?doctor=${doctor.id}`}>Book</Link>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

/** Strip of the next days plus a calendar input for anything further out (up to the booking horizon). */
export function DateStrip({ value, onChange, workDays }) {
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => dateOffset(i)), []);
  const off = (d) => workDays && !workDays.has(new Date(`${d}T00:00:00`).getDay());
  return (
    <div className="pb-dates">
      <div className="pb-date-strip" role="group" aria-label="Choose a date">
        {days.map((d) => {
          const dt = new Date(`${d}T00:00:00`);
          return (
            <button
              key={d}
              type="button"
              className={`pb-date ${value === d ? 'selected' : ''}`}
              aria-pressed={value === d}
              onClick={() => onChange(d)}
              title={off(d) ? 'Doctor does not usually work this day' : undefined}
              data-off={off(d) || undefined}
            >
              <small>{dt.toLocaleDateString(undefined, { weekday: 'short' })}</small>
              <strong>{dt.getDate()}</strong>
              <small>{dt.toLocaleDateString(undefined, { month: 'short' })}</small>
            </button>
          );
        })}
      </div>
      <label className="pb-more-date">
        <span>Another date</span>
        <input type="date" value={value ?? ''} min={dateOffset(0)} max={dateOffset(HORIZON_DAYS)} onChange={(e) => e.target.value && onChange(e.target.value)} />
      </label>
    </div>
  );
}

/** Every slot the doctor offers that day; ones already taken (or on a break) are shown greyed out. */
const gridFor = (doctor, date, free) => {
  const day = new Date(`${date}T00:00:00`).getDay();
  const step = doctor?.slotMinutes || 15;
  const times = new Set(free.map((s) => s.startTime));
  for (const w of doctor?.schedule?.filter((s) => s.day === day) ?? []) {
    const [sh, sm] = w.start.split(':').map(Number);
    const [eh, em] = w.end.split(':').map(Number);
    for (let m = sh * 60 + sm; m + step <= eh * 60 + em; m += step) {
      times.add(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
    }
  }
  const freeSet = new Set(free.map((s) => s.startTime));
  return [...times].sort().map((t) => ({ time: t, free: freeSet.has(t) }));
};

export function TimeSlots({ clinic, doctor, date, value, onChange, reloadKey = 0 }) {
  const [state, setState] = useState({ loading: true, error: null, slots: [] });
  const [tick, setTick] = useState(0);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!doctor || !date) return undefined;
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    pub(clinicPath(clinic, `/doctors/${doctor.id}/slots?date=${date}`))
      .then((slots) => live && setState({ loading: false, error: null, slots }))
      .catch((error) => live && setState({ loading: false, error, slots: [] }));
    return () => { live = false; };
  }, [clinic, doctor, date, tick, reloadKey]);

  // A slot someone else just took disappears from the list: drop the stale choice.
  useEffect(() => {
    if (!state.loading && !state.error && value && !state.slots.some((s) => s.startTime === value)) onChangeRef.current(null);
  }, [state, value]);

  if (!doctor || !date) return <p className="muted">Pick a doctor and a date to see available times.</p>;
  if (state.loading) return <div className="pb-slots" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <div key={i} className="pb-skeleton" style={{ height: 40 }} />)}</div>;
  if (state.error) return <Notice tone="error" onRetry={() => setTick((t) => t + 1)}>{state.error.message}</Notice>;

  const grid = gridFor(doctor, date, state.slots);
  if (!state.slots.length) {
    return <NoSlots doctor={doctor} date={date} />;
  }
  return (
    <div>
      <div className="pb-slots" role="radiogroup" aria-label={`Times on ${fmtDay(date)}`}>
        {grid.map((s) => (
          <button
            key={s.time}
            type="button"
            role="radio"
            aria-checked={value === s.time}
            disabled={!s.free}
            className={`pb-slot ${value === s.time ? 'selected' : ''}`}
            onClick={() => onChange(s.time)}
            title={s.free ? undefined : 'Not available'}
          >
            {fmtClock(s.time)}
          </button>
        ))}
      </div>
      <p className="pb-small muted">Greyed-out times are already booked or unavailable.</p>
    </div>
  );
}

function NoSlots({ doctor, date }) {
  const a = doctor.nextAvailable;
  return (
    <div className="pb-empty" role="status">
      <strong>No times left on {fmtDay(date)}.</strong>
      <p className="muted">
        {a && a.date !== date ? `The next opening is ${fmtDay(a.date)} at ${fmtClock(a.time)}. Choose that date above.` : 'Try another date, or pick a different doctor.'}
      </p>
    </div>
  );
}

export function WeeklySchedule({ doctor }) {
  const byDay = DAYS.map((name, day) => ({ name, windows: (doctor.schedule ?? []).filter((s) => s.day === day) }));
  const ordered = [...byDay.slice(1), byDay[0]];
  return (
    <table className="pb-schedule">
      <tbody>
        {ordered.map((d) => (
          <tr key={d.name}>
            <th scope="row">{d.name}</th>
            <td>{d.windows.length ? d.windows.map((w) => `${fmtClock(w.start)} - ${fmtClock(w.end)}`).join(', ') : <span className="muted">Not working</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
