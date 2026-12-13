import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { homeFor } from '../access.js';
import { useClinic } from './publicApi.js';
import { Notice } from './components.jsx';
import './public.css';

export default function PublicLayout({ children }) {
  const { user, logout } = useAuth();
  const { clinic, error } = useClinic();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const close = () => setOpen(false);
  const name = clinic?.name ?? 'Clinic';

  return (
    <div className="pb">
      <a className="pb-skip" href="#main">Skip to content</a>
      <header className="pb-header">
        <div className="pb-wrap pb-header-row">
          <Link to="/" className="pb-brand" onClick={close}><span className="pb-logo" aria-hidden="true">+</span>{name}</Link>
          <button type="button" className="pb-burger secondary" aria-expanded={open} aria-controls="pb-nav" onClick={() => setOpen(!open)}>
            {open ? 'Close' : 'Menu'}
          </button>
          <nav id="pb-nav" className={`pb-nav ${open ? 'open' : ''}`} aria-label="Main">
            <NavLink to="/doctors" onClick={close}>Doctors</NavLink>
            <NavLink to="/services" onClick={close}>Services</NavLink>
            <NavLink to="/manage" onClick={close}>Manage booking</NavLink>
            <span className="pb-nav-sep" />
            {user ? (
              <>
                <Link to={homeFor(user.role)} onClick={close}>{user.role === 'patient' ? 'My records' : 'Dashboard'}</Link>
                <span className="muted pb-hello">{user.name}</span>
                <button type="button" className="secondary small" onClick={() => { close(); logout(); }}>Log out</button>
              </>
            ) : (
              <>
                <Link to="/login" onClick={close}>Log in</Link>
                <Link to="/register" className="btn small secondary" onClick={close}>Sign up</Link>
              </>
            )}
            <Link to="/book" className="btn" onClick={close}>Book appointment</Link>
          </nav>
        </div>
      </header>

      <main id="main" className="pb-main">
        {error ? <div className="pb-wrap"><Notice tone="error">{error.message}</Notice></div> : children}
      </main>

      {pathname !== '/book' && (
        <div className="pb-sticky-cta"><Link to="/book" className="btn">Book appointment</Link></div>
      )}

      <footer className="pb-footer">
        <div className="pb-wrap pb-footer-grid">
          <div>
            <strong>{name}</strong>
            {clinic?.address && <p>{clinic.address}</p>}
          </div>
          <div>
            <strong>Contact</strong>
            {clinic?.phone && <p><a href={`tel:${clinic.phone}`}>{clinic.phone}</a></p>}
            {clinic?.email && <p><a href={`mailto:${clinic.email}`}>{clinic.email}</a></p>}
          </div>
          <div>
            <strong>Opening hours</strong>
            <p>{clinic?.workingHours ? `${clinic.workingHours.start} - ${clinic.workingHours.end}` : 'Please call us'}</p>
            <p className="pb-small">For emergencies call your local emergency number.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
