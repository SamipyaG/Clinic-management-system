import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useLoad } from '../hooks.js';
import { Skeleton } from './components.jsx';
import { clinicPath, dateOffset, initials, pub, useClinic } from './publicApi.js';

/** Adds the "in" class when the element scrolls into view, for the fade/slide-in effects. */
const useReveal = () => {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (!('IntersectionObserver' in window)) { el.classList.add('in'); return undefined; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.classList.add('in'); io.disconnect(); } }, { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return ref;
};

const Reveal = ({ as: Tag = 'div', className = '', delay = 0, children, ...rest }) => {
  const ref = useReveal();
  return <Tag ref={ref} className={`lp-reveal ${className}`} style={{ '--d': `${delay}ms` }} {...rest}>{children}</Tag>;
};

/** "40,000+" counts up from zero when it appears; anything non-numeric is shown as is. */
function CountUp({ value }) {
  const ref = useRef(null);
  const [text, setText] = useState(value);
  useEffect(() => {
    const m = /^([^\d]*)([\d,]+)(.*)$/.exec(value ?? '');
    const el = ref.current;
    if (!m || !el || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const target = Number(m[2].replace(/,/g, ''));
    setText(`${m[1]}0${m[3]}`);
    let raf;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const tick = (now) => {
        const p = Math.min((now - start) / 1400, 1);
        const n = Math.round(target * (1 - (1 - p) ** 3));
        setText(`${m[1]}${n.toLocaleString()}${m[3]}`);
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, { threshold: 0.6 });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, [value]);
  return <span ref={ref}>{text}</span>;
}

/** The quick booking bar at the very top: pick a department and a day, then continue in the booking wizard. */
function QuickBook({ clinic }) {
  const navigate = useNavigate();
  const depts = useLoad(() => pub(clinicPath(clinic, '/departments')), [clinic.id]);
  const [dept, setDept] = useState('');
  const [date, setDate] = useState(dateOffset(1));
  const go = (e) => {
    e.preventDefault();
    const q = new URLSearchParams();
    if (dept) q.set('dept', dept);
    if (date) q.set('date', date);
    navigate(`/book?${q}`);
  };
  return (
    <form className="lp-quick" onSubmit={go} aria-label="Quick booking">
      <label><span>Department</span>
        <select value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="">Any department</option>
          {(depts.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label><span>Preferred date</span>
        <input type="date" value={date} min={dateOffset(0)} max={dateOffset(60)} onChange={(e) => setDate(e.target.value)} required />
      </label>
      <button className="big">Find a time</button>
    </form>
  );
}

const ICONS = ['♥', '★', '✦', '✶'];

function Landing({ clinic }) {
  const { user } = useAuth();
  const p = clinic.profile ?? {};
  const founder = p.founder ?? {};
  const stats = p.stats?.filter((s) => s.value) ?? [];
  const highlights = p.highlights?.filter((h) => h.title) ?? [];
  const facilities = p.facilities?.filter((h) => h.title) ?? [];
  const stories = p.testimonials?.filter((t) => t.text) ?? [];
  const hours = p.hours?.filter((h) => h.days) ?? [];

  return (
    <>
      {/* 1. Hero with the booking bar on top */}
      <section className="lp-hero">
        <div className="lp-blob b1" aria-hidden="true" /><div className="lp-blob b2" aria-hidden="true" /><div className="lp-grid" aria-hidden="true" />
        <div className="pb-wrap lp-hero-inner">
          <Reveal className="lp-eyebrow">{p.established ? `Trusted since ${p.established}` : 'Welcome'}</Reveal>
          <Reveal as="h1" delay={80}>{clinic.name}</Reveal>
          <Reveal as="p" className="lp-lead" delay={160}>{p.tagline || 'Quality care for you and your family.'}</Reveal>
          <Reveal delay={240}><QuickBook clinic={clinic} /></Reveal>
          <Reveal className="lp-hero-links" delay={320}>
            <Link to="/doctors">Meet our doctors</Link>
            <Link to="/services">Services &amp; prices</Link>
            {clinic.phone && <a href={`tel:${clinic.phone}`}>Call {clinic.phone}</a>}
          </Reveal>
        </div>
        <a className="lp-scroll" href="#about" aria-label="Scroll to about us"><span /></a>
      </section>

      {/* 2. Numbers */}
      {stats.length > 0 && (
        <section className="lp-stats" aria-label="Clinic in numbers">
          <div className="pb-wrap lp-stats-grid">
            {stats.map((s, i) => (
              <Reveal key={s.label} delay={i * 90} className="lp-stat"><strong><CountUp value={s.value} /></strong><span>{s.label}</span></Reveal>
            ))}
          </div>
        </section>
      )}

      {/* 3. About */}
      <section id="about" className="lp-section pb-wrap lp-about">
        <Reveal>
          <p className="lp-kicker">About us</p>
          <h2>{`The story of ${clinic.name}`}</h2>
          <p className="lp-body">{p.about || `${clinic.name} provides friendly, professional care for the whole family.`}</p>
        </Reveal>
        <Reveal className="lp-est" delay={120} aria-hidden="true">
          <div><small>Since</small><strong>{p.established ?? '-'}</strong></div>
        </Reveal>
      </section>

      {(p.mission || p.vision) && (
        <section className="pb-wrap lp-mv">
          {p.mission && <Reveal className="lp-card tilt"><span className="lp-ico" aria-hidden="true">{'◎'}</span><h3>Our mission</h3><p>{p.mission}</p></Reveal>}
          {p.vision && <Reveal className="lp-card tilt" delay={120}><span className="lp-ico" aria-hidden="true">{'◉'}</span><h3>Our vision</h3><p>{p.vision}</p></Reveal>}
        </section>
      )}

      {/* 4. Why choose us */}
      {highlights.length > 0 && (
        <section className="lp-section pb-wrap">
          <Reveal className="lp-head"><p className="lp-kicker">Why {clinic.name}</p><h2>Care that feels different</h2></Reveal>
          <div className="lp-features">
            {highlights.map((h, i) => (
              <Reveal key={h.title} delay={i * 90} className="lp-feature"><span className="lp-ico" aria-hidden="true">{ICONS[i % ICONS.length]}</span><h3>{h.title}</h3><p>{h.text}</p></Reveal>
            ))}
          </div>
        </section>
      )}

      {/* 5. Founder */}
      {founder.name && (
        <section className="lp-founder">
          <div className="pb-wrap lp-founder-grid">
            <Reveal className="lp-portrait">
              <div className="lp-ring"><div className="lp-face" aria-hidden="true">{initials(founder.name)}</div></div>
              <h3>{founder.name}</h3>
              <p>{founder.title}</p>
            </Reveal>
            <Reveal delay={120}>
              <p className="lp-kicker light">Meet the founder</p>
              {founder.message && <blockquote>{founder.message}</blockquote>}
              {founder.bio && <p className="lp-bio">{founder.bio}</p>}
            </Reveal>
          </div>
        </section>
      )}

      {/* 6. Facilities */}
      {facilities.length > 0 && (
        <section className="lp-section pb-wrap">
          <Reveal className="lp-head"><p className="lp-kicker">Facilities</p><h2>Everything under one roof</h2></Reveal>
          <div className="lp-fac">
            {facilities.map((f, i) => (
              <Reveal key={f.title} delay={(i % 3) * 90} className="lp-card lift"><span className="lp-num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span><h3>{f.title}</h3><p>{f.text}</p></Reveal>
            ))}
          </div>
        </section>
      )}

      {/* 7. Patient stories */}
      {stories.length > 0 && (
        <section className="lp-section">
          <div className="pb-wrap"><Reveal className="lp-head"><p className="lp-kicker">Patient stories</p><h2>Kind words from our patients</h2></Reveal></div>
          <div className="lp-stories" tabIndex={0} aria-label="Patient stories, scroll sideways">
            {stories.map((t) => (
              <figure key={t.name} className="lp-story"><blockquote>{t.text}</blockquote><figcaption><span className="lp-mini" aria-hidden="true">{initials(t.name)}</span>{t.name}</figcaption></figure>
            ))}
          </div>
        </section>
      )}

      {/* 8. Visit us */}
      <section className="lp-section pb-wrap lp-visit">
        <Reveal className="lp-card">
          <h3>Visit us</h3>
          {clinic.address && <p><b>Address</b><br />{clinic.address}</p>}
          {clinic.phone && <p><b>Phone</b><br /><a href={`tel:${clinic.phone}`}>{clinic.phone}</a></p>}
          {clinic.email && <p><b>Email</b><br /><a href={`mailto:${clinic.email}`}>{clinic.email}</a></p>}
          {clinic.address && <a className="btn secondary small" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${clinic.name} ${clinic.address}`)}`}>Open in Maps</a>}
        </Reveal>
        <Reveal className="lp-card" delay={120}>
          <h3>Opening hours</h3>
          <table className="pb-schedule"><tbody>
            {(hours.length ? hours : [{ days: 'Every day', time: `${clinic.workingHours?.start ?? '09:00'} - ${clinic.workingHours?.end ?? '17:00'}` }]).map((h) => (
              <tr key={h.days}><th scope="row">{h.days}</th><td>{h.time}</td></tr>
            ))}
          </tbody></table>
          {p.emergencyPhone && <p className="lp-emerg">Emergency line: <a href={`tel:${p.emergencyPhone}`}>{p.emergencyPhone}</a></p>}
        </Reveal>
      </section>

      {/* 9. Closing call to action */}
      <section className="pb-wrap lp-section">
        <Reveal className="pb-cta-band">
          <div>
            <h2>Ready to see a doctor?</h2>
            <p>Booking takes about a minute and needs no account.{!user && ' Create one later if you want to keep your records.'}</p>
          </div>
          <div className="row"><Link to="/book" className="btn big">Book appointment</Link>{!user && <Link to="/register" className="btn big ghostlight">Create account</Link>}</div>
        </Reveal>
      </section>
    </>
  );
}

export default function Home() {
  const { clinic } = useClinic();
  return clinic ? <Landing clinic={clinic} /> : <div className="pb-wrap pb-section"><Skeleton count={1} height={420} /></div>;
}
