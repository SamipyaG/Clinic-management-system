import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { Notice } from './components.jsx';
import { useClinic } from './publicApi.js';

/** Optional patient sign-up. Earlier guest bookings with the same email + phone are attached after an emailed code. */
export default function Register() {
  const { register } = useAuth();
  const { clinic } = useClinic();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '' });
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [info, setInfo] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await register({ ...form, clinicId: clinic?.id, ...(needsCode && { code }) });
      if (r.verify) {
        setNeedsCode(true);
        setInfo(r.message);
      } else {
        navigate('/portal');
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pb-wrap pb-section" style={{ maxWidth: 520 }}>
      <form className="pb-card" onSubmit={submit}>
        <h1 style={{ fontSize: '1.6rem' }}>Create your account</h1>
        <p className="muted">Optional. Save your appointments, prescriptions and lab reports in one place. You can always book without an account.</p>
        {error && <Notice tone="error">{error.message}</Notice>}
        {info && <Notice tone="success">{info}</Notice>}
        <label className="field"><span>Full name</span><input value={form.name} onChange={set('name')} autoComplete="name" required minLength={2} disabled={needsCode} /></label>
        <label className="field"><span>Email</span><input type="email" value={form.email} onChange={set('email')} autoComplete="email" required disabled={needsCode} /></label>
        <label className="field"><span>Phone</span><input type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" required disabled={needsCode} /></label>
        <label className="field"><span>Password</span><input type="password" value={form.password} onChange={set('password')} autoComplete="new-password" minLength={8} required disabled={needsCode} /><small className="muted">At least 8 characters.</small></label>
        {needsCode && (
          <label className="field">
            <span>6-digit code from your email</span>
            <input inputMode="numeric" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoComplete="one-time-code" required autoFocus />
            <small className="muted">We found earlier bookings with this email and phone. The code lets us attach them to your account.</small>
          </label>
        )}
        <button style={{ width: '100%' }} disabled={busy || (needsCode && code.length !== 6)}>{busy ? 'Please wait...' : needsCode ? 'Verify and create account' : 'Create account'}</button>
        {needsCode && <p className="pb-small"><button type="button" className="ghost" style={{ fontSize: '.85rem', padding: 0 }} onClick={() => { setNeedsCode(false); setCode(''); setInfo(''); }}>Use different details</button></p>}
        <p className="muted pb-small" style={{ marginBottom: 0 }}>Already have an account? <Link to="/login">Log in</Link></p>
      </form>
    </div>
  );
}
