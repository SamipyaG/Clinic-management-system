import { Link } from 'react-router-dom';
import { useLoad } from '../hooks.js';
import { money } from '../format.js';
import { useAuth } from '../auth.jsx';
import { DoctorCard, Notice, Skeleton } from './components.jsx';
import { clinicPath, pub, useClinic } from './publicApi.js';

function Featured({ clinic }) {
  const doctors = useLoad(() => pub(clinicPath(clinic, '/doctors')), [clinic.id]);
  const services = useLoad(() => pub(clinicPath(clinic, '/services')), [clinic.id]);
  return (
    <>
      <section className="pb-section pb-wrap" aria-labelledby="doc-h">
        <div className="pb-section-head">
          <div><h2 id="doc-h">Our doctors</h2><p className="muted">See who is available and book in a minute.</p></div>
          <Link to="/doctors">View all doctors</Link>
        </div>
        {doctors.loading ? <Skeleton count={3} /> : doctors.error ? <Notice tone="error" onRetry={doctors.reload}>{doctors.error.message}</Notice> : (
          doctors.data.length ? <div className="pb-grid">{doctors.data.slice(0, 3).map((d) => <DoctorCard key={d.id} doctor={d} clinic={clinic} />)}</div>
            : <div className="pb-empty">Doctors will be listed here soon.</div>
        )}
      </section>

      <section className="pb-section pb-wrap" aria-labelledby="svc-h">
        <div className="pb-section-head">
          <div><h2 id="svc-h">Services &amp; prices</h2><p className="muted">Clear prices, no surprises.</p></div>
          <Link to="/services">Full price list</Link>
        </div>
        {services.loading ? <Skeleton count={1} height={200} /> : services.error ? <Notice tone="error" onRetry={services.reload}>{services.error.message}</Notice> : (
          services.data.length ? (
            <div className="pb-card">
              {services.data.slice(0, 6).map((s) => (
                <div key={s.id} className="pb-svc"><span>{s.name}</span><span className="pb-price">{money(s.price, clinic.currency)}</span></div>
              ))}
            </div>
          ) : <div className="pb-empty">Our price list will appear here soon.</div>
        )}
      </section>
    </>
  );
}

export default function Home() {
  const { clinic } = useClinic();
  const { user } = useAuth();
  return (
    <>
      <section className="pb-hero">
        <div className="pb-wrap pb-hero-grid">
          <div>
            <h1>Care you can book in a minute.</h1>
            <p className="lead">
              {clinic ? `Book an appointment at ${clinic.name} online. ` : ''}
              Check doctor availability and prices first. No account needed.
            </p>
            <div className="row">
              <Link to="/book" className="btn big">Book appointment</Link>
              <Link to="/doctors" className="btn big secondary">Find a doctor</Link>
            </div>
          </div>
          <div className="pb-hero-card">
            <ul>
              <li><span className="pb-icon" aria-hidden="true">1</span><div><b>Choose a doctor</b><span className="muted">See live availability.</span></div></li>
              <li><span className="pb-icon" aria-hidden="true">2</span><div><b>Pick a time</b><span className="muted">Today or up to 60 days ahead.</span></div></li>
              <li><span className="pb-icon" aria-hidden="true">3</span><div><b>Confirm with your name and phone</b><span className="muted">We send you a booking reference.</span></div></li>
            </ul>
          </div>
        </div>
      </section>

      {clinic ? <Featured clinic={clinic} /> : <div className="pb-wrap pb-section"><Skeleton count={3} /></div>}

      {!user && (
        <section className="pb-section pb-wrap">
          <div className="pb-cta-band">
            <div>
              <h2>Keep your records in one place</h2>
              <p>Create a free account to see your appointment history, prescriptions and lab reports. Booking never requires one.</p>
            </div>
            <Link to="/register" className="btn big">Create account</Link>
          </div>
        </section>
      )}
    </>
  );
}
