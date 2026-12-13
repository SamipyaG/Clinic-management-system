import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Notice } from './components.jsx';

/** Guests look a booking up with its reference and the phone number used. No account involved. */
export default function ManageBooking() {
  const navigate = useNavigate();
  const [reference, setReference] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');

  const go = (e) => {
    e.preventDefault();
    const ref = reference.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (ref.length < 6) return setError('Enter the booking reference from your confirmation (8 letters and numbers).');
    if (phone.replace(/\D/g, '').length < 7) return setError('Enter the phone number you used when booking.');
    // The phone number travels in navigation state, never in the URL.
    navigate(`/booking/${ref}`, { state: { phone } });
    return undefined;
  };

  return (
    <div className="pb-wrap pb-section" style={{ maxWidth: 520 }}>
      <form className="pb-card" onSubmit={go} noValidate>
        <h1 style={{ fontSize: '1.6rem' }}>Manage your booking</h1>
        <p className="muted">View, reschedule or cancel an appointment. You will need your booking reference and phone number.</p>
        {error && <Notice tone="error">{error}</Notice>}
        <label className="field"><span>Booking reference</span><input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. K7M2QX9P" autoCapitalize="characters" autoComplete="off" maxLength={20} required /></label>
        <label className="field"><span>Phone number used</span><input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" required /></label>
        <button style={{ width: '100%' }}>Find my booking</button>
      </form>
    </div>
  );
}
