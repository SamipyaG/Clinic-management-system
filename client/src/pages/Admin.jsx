import { useState } from 'react';
import { api } from '../api.js';
import { useAction, useLoad } from '../hooks.js';
import { fmtDateTime, label, money, toMinor } from '../format.js';
import { useAuth } from '../auth.jsx';
import { Badge, Card, ErrorMsg, Field, Loading, Modal, Table, Tabs, useFormState } from '../components/ui.jsx';
import { Branches, Platform, SystemHealth } from '../components/SystemPanels.jsx';

const ROLES = ['clinic_admin', 'receptionist', 'nurse', 'pharmacist', 'lab_staff', 'accountant'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function ResetPassword({ user }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const save = useAction(async (e) => {
    e.preventDefault();
    await api(`/admin/users/${user._id}/reset-password`, { method: 'POST', body: { password } });
    setPassword('');
    setOpen(false);
  });
  return (
    <>
      <button className="secondary small" onClick={() => setOpen(true)}>Reset password</button>
      {open && (
        <Modal title={`Reset password for ${user.name}`} onClose={() => setOpen(false)}>
          <form onSubmit={save.run}>
            <Field label="New temporary password" hint="At least 8 characters. Tell them to change it after signing in."><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required /></Field>
            <ErrorMsg error={save.error} />
            <button disabled={save.busy}>Set password</button>
          </form>
        </Modal>
      )}
    </>
  );
}

function Staff() {
  const users = useLoad(() => api('/admin/users'));
  const [f, set, reset] = useFormState({ name: '', email: '', password: '', role: 'receptionist' });
  const add = useAction(async (e) => {
    e.preventDefault();
    await api('/admin/users', { method: 'POST', body: f });
    reset(); users.reload();
  });
  const toggle = useAction(async (u) => {
    await api(`/admin/users/${u._id}`, { method: 'PATCH', body: { active: !u.active } });
    users.reload();
  });
  return (
    <div className="stack">
      <ErrorMsg error={toggle.error} />
      <Table rows={users.data} columns={[
        { h: 'Name', c: (u) => u.name }, { h: 'Email', c: (u) => u.email }, { h: 'Role', c: (u) => label(u.role) },
        { h: 'Last login', c: (u) => fmtDateTime(u.lastLoginAt) }, { h: 'Active', c: (u) => <Badge value={u.active ? 'ok' : 'cancelled'} /> },
        { h: '', c: (u) => <div className="row"><button className="secondary small" onClick={() => toggle.run(u)}>{u.active ? 'Deactivate' : 'Activate'}</button><ResetPassword user={u} /></div> },
      ]} />
      <Card title="Add staff account">
        <form onSubmit={add.run}>
          <div className="form-grid">
            <Field label="Name"><input value={f.name} onChange={set('name')} required /></Field>
            <Field label="Email"><input type="email" value={f.email} onChange={set('email')} required /></Field>
            <Field label="Temporary password" hint="At least 8 characters"><input type="password" value={f.password} onChange={set('password')} minLength={8} required /></Field>
            <Field label="Role"><select value={f.role} onChange={set('role')}>{ROLES.map((r) => <option key={r} value={r}>{label(r)}</option>)}</select></Field>
          </div>
          <p className="muted">Doctors are added in the Doctors tab because they need a schedule.</p>
          <ErrorMsg error={add.error} /><button disabled={add.busy}>Create account</button>
        </form>
      </Card>
    </div>
  );
}

function Departments({ reloadKey, onChanged }) {
  const depts = useLoad(() => api('/departments'), [reloadKey]);
  const [f, set, reset] = useFormState({ name: '', description: '' });
  const add = useAction(async (e) => {
    e.preventDefault();
    await api('/departments', { method: 'POST', body: { name: f.name, description: f.description || undefined } });
    reset(); depts.reload(); onChanged();
  });
  return (
    <div className="stack">
      <Table rows={depts.data} empty="No departments yet." columns={[{ h: 'Department', c: (d) => d.name }, { h: 'Description', c: (d) => d.description ?? '' }, { h: 'Services', c: (d) => (d.services ?? []).map((s) => s.name).join(', ') }]} />
      <Card title="Add department">
        <form onSubmit={add.run}>
          <div className="form-grid">
            <Field label="Name"><input value={f.name} onChange={set('name')} required placeholder="General Medicine" /></Field>
            <Field label="Description"><input value={f.description} onChange={set('description')} /></Field>
          </div>
          <ErrorMsg error={add.error} /><button disabled={add.busy}>Add department</button>
        </form>
      </Card>
    </div>
  );
}

function EditDoctor({ doctor: d, departments, onClose, onSaved }) {
  const first = d.schedule[0];
  const [f, set] = useFormState({
    name: d.user?.name ?? '', phone: d.phone ?? d.user?.phone ?? '', department: d.department?._id ?? '',
    qualification: d.qualification ?? '', specialization: d.specialization ?? '', fee: String(d.consultationFee / 100),
    slotMinutes: d.slotMinutes, maxDaily: d.maxDailyAppointments, active: d.active,
    start: first?.start ?? '09:00', end: first?.end ?? '17:00', breakStart: first?.breaks?.[0]?.start ?? '', breakEnd: first?.breaks?.[0]?.end ?? '',
    days: d.schedule.map((x) => x.day),
  });
  const toggleDay = (day) => set('days')(f.days.includes(day) ? f.days.filter((x) => x !== day) : [...f.days, day]);
  const save = useAction(async (e) => {
    e.preventDefault();
    await api(`/doctors/${d._id}`, { method: 'PATCH', body: {
      name: f.name, phone: f.phone || undefined, department: f.department,
      qualification: f.qualification || undefined, specialization: f.specialization || undefined,
      consultationFee: toMinor(f.fee || 0), slotMinutes: Number(f.slotMinutes), maxDailyAppointments: Number(f.maxDaily), active: f.active,
      schedule: [...f.days].sort().map((day) => ({ day, start: f.start, end: f.end, breaks: f.breakStart && f.breakEnd ? [{ start: f.breakStart, end: f.breakEnd }] : [] })),
    } });
    onSaved();
  });
  return (
    <Modal title={`Edit ${d.user?.name}`} wide onClose={onClose}>
      <form onSubmit={save.run}>
        <div className="form-grid">
          <Field label="Name"><input value={f.name} onChange={set('name')} required /></Field>
          <Field label="Phone"><input value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Department"><select value={f.department} onChange={set('department')} required>{departments?.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}</select></Field>
          <Field label="Qualification"><input value={f.qualification} onChange={set('qualification')} /></Field>
          <Field label="Specialization"><input value={f.specialization} onChange={set('specialization')} /></Field>
          <Field label="Consultation fee"><input type="number" step="0.01" min="0" value={f.fee} onChange={set('fee')} /></Field>
          <Field label="Appointment length (min)"><input type="number" min="5" value={f.slotMinutes} onChange={set('slotMinutes')} /></Field>
          <Field label="Max appointments / day" hint="0 = unlimited"><input type="number" min="0" value={f.maxDaily} onChange={set('maxDaily')} /></Field>
          <Field label="Work start"><input type="time" value={f.start} onChange={set('start')} /></Field>
          <Field label="Work end"><input type="time" value={f.end} onChange={set('end')} /></Field>
          <Field label="Break start"><input type="time" value={f.breakStart} onChange={set('breakStart')} /></Field>
          <Field label="Break end"><input type="time" value={f.breakEnd} onChange={set('breakEnd')} /></Field>
        </div>
        <Field label="Working days" group>
          <div className="row">{DAYS.map((day, i) => <label key={day} className="row"><input type="checkbox" checked={f.days.includes(i)} onChange={() => toggleDay(i)} /> {day}</label>)}</div>
        </Field>
        <label className="row"><input type="checkbox" checked={f.active} onChange={set('active')} /> Active (can be booked)</label>
        <ErrorMsg error={save.error} />
        <button disabled={save.busy}>Save changes</button>
      </form>
    </Modal>
  );
}

function Doctors({ departments }) {
  const doctors = useLoad(() => api('/doctors?includeInactive=true'));
  const [editing, setEditing] = useState(null);
  const [f, set, reset] = useFormState({ name: '', email: '', password: '', department: '', qualification: '', specialization: '', fee: '', slotMinutes: 15, maxDaily: 0, start: '09:00', end: '17:00', breakStart: '13:00', breakEnd: '14:00', days: [1, 2, 3, 4, 5] });
  const toggleDay = (d) => set('days')(f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d]);
  const add = useAction(async (e) => {
    e.preventDefault();
    await api('/doctors', { method: 'POST', body: {
      name: f.name, email: f.email, password: f.password, department: f.department,
      qualification: f.qualification || undefined, specialization: f.specialization || undefined,
      consultationFee: toMinor(f.fee || 0), slotMinutes: Number(f.slotMinutes), maxDailyAppointments: Number(f.maxDaily),
      schedule: f.days.map((day) => ({ day, start: f.start, end: f.end, breaks: f.breakStart && f.breakEnd ? [{ start: f.breakStart, end: f.breakEnd }] : [] })),
    } });
    reset(); doctors.reload();
  });
  const [leave, setLeave, resetLeave] = useFormState({ doctor: '', from: '', to: '', reason: '' });
  const addLeave = useAction(async (e) => {
    e.preventDefault();
    await api(`/doctors/${leave.doctor}/leaves`, { method: 'POST', body: { from: leave.from, to: leave.to, reason: leave.reason || undefined } });
    resetLeave(); doctors.reload();
  });
  return (
    <div className="stack">
      <Table rows={doctors.data} empty="No doctors yet." columns={[
        { h: 'Doctor', c: (d) => d.user?.name }, { h: 'Department', c: (d) => d.department?.name }, { h: 'Specialization', c: (d) => d.specialization ?? '' },
        { h: 'Days', c: (d) => d.schedule.map((s) => DAYS[s.day]).join(' ') }, { h: 'Slot', c: (d) => `${d.slotMinutes} min` },
        { h: 'Leave', c: (d) => d.leaves.map((l) => `${l.from}→${l.to}`).join(', ') },
        { h: 'Active', c: (d) => <Badge value={d.active ? 'ok' : 'cancelled'} /> },
        { h: '', c: (d) => <button className="secondary small" onClick={() => setEditing(d)}>Edit</button> },
      ]} />
      {editing && <EditDoctor doctor={editing} departments={departments} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); doctors.reload(); }} />}
      <Card title="Add doctor">
        <form onSubmit={add.run}>
          <div className="form-grid">
            <Field label="Name"><input value={f.name} onChange={set('name')} required /></Field>
            <Field label="Email (login)"><input type="email" value={f.email} onChange={set('email')} required /></Field>
            <Field label="Temporary password"><input type="password" value={f.password} onChange={set('password')} minLength={8} required /></Field>
            <Field label="Department"><select value={f.department} onChange={set('department')} required><option value="">Select</option>{departments?.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}</select></Field>
            <Field label="Qualification"><input value={f.qualification} onChange={set('qualification')} /></Field>
            <Field label="Specialization"><input value={f.specialization} onChange={set('specialization')} /></Field>
            <Field label="Consultation fee"><input type="number" step="0.01" min="0" value={f.fee} onChange={set('fee')} /></Field>
            <Field label="Appointment length (min)"><input type="number" min="5" value={f.slotMinutes} onChange={set('slotMinutes')} /></Field>
            <Field label="Max appointments / day" hint="0 = unlimited"><input type="number" min="0" value={f.maxDaily} onChange={set('maxDaily')} /></Field>
            <Field label="Work start"><input type="time" value={f.start} onChange={set('start')} /></Field>
            <Field label="Work end"><input type="time" value={f.end} onChange={set('end')} /></Field>
            <Field label="Break start"><input type="time" value={f.breakStart} onChange={set('breakStart')} /></Field>
            <Field label="Break end"><input type="time" value={f.breakEnd} onChange={set('breakEnd')} /></Field>
          </div>
          <div className="row" style={{ marginBottom: '.75rem' }}>{DAYS.map((d, i) => <label key={d} className="row"><input type="checkbox" checked={f.days.includes(i)} onChange={() => toggleDay(i)} /> {d}</label>)}</div>
          <ErrorMsg error={add.error} /><button disabled={add.busy || !f.days.length}>Add doctor</button>
        </form>
      </Card>
      <Card title="Record doctor leave">
        <form onSubmit={addLeave.run}>
          <div className="form-grid">
            <Field label="Doctor"><select value={leave.doctor} onChange={setLeave('doctor')} required><option value="">Select</option>{doctors.data?.filter((d) => d.active).map((d) => <option key={d._id} value={d._id}>{d.user?.name}</option>)}</select></Field>
            <Field label="From"><input type="date" value={leave.from} onChange={setLeave('from')} required /></Field>
            <Field label="To"><input type="date" value={leave.to} onChange={setLeave('to')} required /></Field>
            <Field label="Reason"><input value={leave.reason} onChange={setLeave('reason')} /></Field>
          </div>
          <ErrorMsg error={addLeave.error} /><button disabled={addLeave.busy}>Save leave</button>
        </form>
      </Card>
    </div>
  );
}

function PriceList() {
  const services = useLoad(() => api('/billing/services?all=true'));
  const [f, set, reset] = useFormState({ name: '', category: 'service', price: '' });
  const add = useAction(async (e) => {
    e.preventDefault();
    await api('/billing/services', { method: 'POST', body: { name: f.name, category: f.category, price: toMinor(f.price) } });
    reset(); services.reload();
  });
  const update = useAction(async (s, body) => {
    await api(`/billing/services/${s._id}`, { method: 'PATCH', body });
    services.reload();
  });
  const reprice = (s) => {
    const v = window.prompt(`New price for ${s.name}`, String(s.price / 100));
    if (v != null && v !== '' && !Number.isNaN(Number(v))) update.run(s, { price: toMinor(v) });
  };
  return (
    <div className="stack">
      <p className="muted">Billing staff pick from this list when adding a charge to an invoice.</p>
      <ErrorMsg error={update.error} />
      <Table rows={services.data} empty="No services yet." columns={[
        { h: 'Service', c: (s) => s.name }, { h: 'Type', c: (s) => label(s.category) }, { h: 'Price', c: (s) => money(s.price) },
        { h: 'Active', c: (s) => <Badge value={s.active ? 'ok' : 'cancelled'} /> },
        { h: '', c: (s) => <div className="row"><button className="secondary small" onClick={() => reprice(s)}>Change price</button><button className="secondary small" onClick={() => update.run(s, { active: !s.active })}>{s.active ? 'Hide' : 'Show'}</button></div> },
      ]} />
      <Card title="Add service">
        <form onSubmit={add.run}>
          <div className="form-grid">
            <Field label="Name"><input value={f.name} onChange={set('name')} required placeholder="Wound dressing" /></Field>
            <Field label="Type"><select value={f.category} onChange={set('category')}><option value="service">Service</option><option value="procedure">Procedure</option></select></Field>
            <Field label="Price"><input type="number" min="0" step="0.01" value={f.price} onChange={set('price')} required /></Field>
          </div>
          <ErrorMsg error={add.error} /><button disabled={add.busy}>Add service</button>
        </form>
      </Card>
    </div>
  );
}

function Settings() {
  const clinic = useLoad(() => api('/admin/clinic'));
  const [f, set, , setAll] = useFormState({ name: '', address: '', phone: '', email: '', currency: 'NPR', taxPercent: 0, holidays: '', channels: ['email', 'sms', 'in_app'] });
  const [loaded, setLoaded] = useState(false);
  if (clinic.data && !loaded) {
    const c = clinic.data;
    setAll({ name: c.name ?? '', address: c.address ?? '', phone: c.phone ?? '', email: c.email ?? '', currency: c.currency ?? 'NPR', taxPercent: c.taxPercent ?? 0, holidays: (c.holidays ?? []).join(', '), channels: c.notificationChannels ?? [] });
    setLoaded(true);
  }
  const save = useAction(async (e) => {
    e.preventDefault();
    await api('/admin/clinic', { method: 'PATCH', body: {
      name: f.name, address: f.address, phone: f.phone, ...(f.email && { email: f.email }), currency: f.currency, taxPercent: Number(f.taxPercent),
      holidays: f.holidays.split(',').map((x) => x.trim()).filter(Boolean), notificationChannels: f.channels,
    } });
    clinic.reload();
  });
  const toggle = (ch) => set('channels')(f.channels.includes(ch) ? f.channels.filter((c) => c !== ch) : [...f.channels, ch]);
  if (!loaded) return <Loading loading={clinic.loading} error={clinic.error} />;
  return (
    <Card title="Clinic settings">
      <form onSubmit={save.run}>
        <div className="form-grid">
          <Field label="Clinic name"><input value={f.name} onChange={set('name')} required /></Field>
          <Field label="Address"><input value={f.address} onChange={set('address')} /></Field>
          <Field label="Phone"><input value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Email"><input type="email" value={f.email} onChange={set('email')} /></Field>
          <Field label="Currency (3 letters)"><input value={f.currency} onChange={set('currency')} maxLength={3} minLength={3} /></Field>
          <Field label="Tax %"><input type="number" min="0" max="100" step="0.01" value={f.taxPercent} onChange={set('taxPercent')} /></Field>
        </div>
        <Field label="Holidays" hint="Dates as YYYY-MM-DD, comma separated"><input value={f.holidays} onChange={set('holidays')} /></Field>
        <Field label="Notification channels" group>
          <div className="row">{['email', 'sms', 'whatsapp', 'in_app'].map((c) => <label key={c} className="row"><input type="checkbox" checked={f.channels.includes(c)} onChange={() => toggle(c)} /> {label(c)}</label>)}</div>
        </Field>
        <ErrorMsg error={save.error} /><button disabled={save.busy}>Save settings</button>
      </form>
    </Card>
  );
}

// Editable "About us" content for the public landing page. Lists are edited one item per line as "first | second".
const toLines = (items, a, b) => (items ?? []).map((x) => `${x[a] ?? ''} | ${x[b] ?? ''}`).join('\n');
const fromLines = (text, a, b) => text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
  const i = l.indexOf('|');
  return i < 0 ? { [a]: l, [b]: '' } : { [a]: l.slice(0, i).trim(), [b]: l.slice(i + 1).trim() };
});

function LandingPage() {
  const clinic = useLoad(() => api('/admin/clinic'));
  const [f, set, , setAll] = useFormState(null);
  const [saved, setSaved] = useState(false);
  if (clinic.data && !f) {
    const p = clinic.data.profile ?? {};
    setAll({
      tagline: p.tagline ?? '', about: p.about ?? '', mission: p.mission ?? '', vision: p.vision ?? '', established: p.established ?? '', emergencyPhone: p.emergencyPhone ?? '',
      founderName: p.founder?.name ?? '', founderTitle: p.founder?.title ?? '', founderBio: p.founder?.bio ?? '', founderMessage: p.founder?.message ?? '',
      stats: toLines(p.stats, 'value', 'label'), highlights: toLines(p.highlights, 'title', 'text'), facilities: toLines(p.facilities, 'title', 'text'),
      testimonials: toLines(p.testimonials, 'name', 'text'), hours: toLines(p.hours, 'days', 'time'),
    });
  }
  const save = useAction(async (e) => {
    e.preventDefault();
    setSaved(false);
    await api('/admin/clinic', { method: 'PATCH', body: { profile: {
      tagline: f.tagline, about: f.about, mission: f.mission, vision: f.vision, emergencyPhone: f.emergencyPhone,
      established: f.established === '' ? null : Number(f.established),
      founder: { name: f.founderName, title: f.founderTitle, bio: f.founderBio, message: f.founderMessage },
      stats: fromLines(f.stats, 'value', 'label'), highlights: fromLines(f.highlights, 'title', 'text'), facilities: fromLines(f.facilities, 'title', 'text'),
      testimonials: fromLines(f.testimonials, 'name', 'text'), hours: fromLines(f.hours, 'days', 'time'),
    } } });
    setSaved(true);
  });
  if (!f) return <Loading loading={clinic.loading} error={clinic.error} />;
  return (
    <form onSubmit={save.run} className="stack">
      <Card title="About the clinic" actions={<a href="/" target="_blank" rel="noreferrer">View public page</a>}>
        <Field label="Tagline"><input value={f.tagline} onChange={set('tagline')} maxLength={200} /></Field>
        <Field label="About us"><textarea rows={5} value={f.about} onChange={set('about')} maxLength={3000} /></Field>
        <div className="form-grid">
          <Field label="Mission"><textarea rows={3} value={f.mission} onChange={set('mission')} maxLength={1000} /></Field>
          <Field label="Vision"><textarea rows={3} value={f.vision} onChange={set('vision')} maxLength={1000} /></Field>
          <Field label="Year established"><input type="number" min="1900" max="2100" value={f.established} onChange={set('established')} /></Field>
          <Field label="Emergency phone"><input value={f.emergencyPhone} onChange={set('emergencyPhone')} /></Field>
        </div>
      </Card>
      <Card title="Founder">
        <div className="form-grid">
          <Field label="Name"><input value={f.founderName} onChange={set('founderName')} /></Field>
          <Field label="Title"><input value={f.founderTitle} onChange={set('founderTitle')} placeholder="Founder & Chief Medical Officer" /></Field>
        </div>
        <Field label="Short biography"><textarea rows={3} value={f.founderBio} onChange={set('founderBio')} maxLength={2000} /></Field>
        <Field label="Message from the founder"><textarea rows={3} value={f.founderMessage} onChange={set('founderMessage')} maxLength={1500} /></Field>
      </Card>
      <Card title="Highlights, numbers and facilities">
        <p className="muted">One item per line, written as <code>first part | second part</code>.</p>
        <Field label="Numbers (value | label)" hint="e.g. 15+ | Years of care (max 8 lines)"><textarea rows={4} value={f.stats} onChange={set('stats')} /></Field>
        <Field label="Why choose us (title | text)"><textarea rows={4} value={f.highlights} onChange={set('highlights')} /></Field>
        <Field label="Facilities (title | text)"><textarea rows={6} value={f.facilities} onChange={set('facilities')} /></Field>
        <Field label="Patient stories (name | quote)"><textarea rows={4} value={f.testimonials} onChange={set('testimonials')} /></Field>
        <Field label="Opening hours (days | time)"><textarea rows={3} value={f.hours} onChange={set('hours')} /></Field>
      </Card>
      <ErrorMsg error={save.error} />
      <div className="row"><button disabled={save.busy}>{save.busy ? 'Saving...' : 'Save landing page'}</button>{saved && <span className="badge good">Saved. The public page is updated.</span>}</div>
    </form>
  );
}

function Audit() {
  const log = useLoad(() => api('/admin/audit?limit=200'));
  const sent = useLoad(() => api('/notifications/log'));
  return (
    <div className="stack">
      <Card title="Activity & audit history">
        <Loading loading={log.loading && !log.data} error={log.error} />
        <Table rows={log.data} empty="No activity yet." columns={[{ h: 'When', c: (a) => fmtDateTime(a.createdAt) }, { h: 'User', c: (a) => `${a.actor?.name ?? '-'} (${a.actor?.role ?? ''})` }, { h: 'Action', c: (a) => a.action }, { h: 'Record', c: (a) => `${a.entity ?? ''} ${a.entityId?.slice(-6) ?? ''}` }, { h: 'IP', c: (a) => a.ip ?? '' }]} />
      </Card>
      <Card title="Notification log">
        <Table rows={sent.data} empty="Nothing sent yet." columns={[{ h: 'When', c: (n) => fmtDateTime(n.createdAt) }, { h: 'Channel', c: (n) => label(n.channel) }, { h: 'To', c: (n) => n.to }, { h: 'Type', c: (n) => label(n.template) }, { h: 'Status', c: (n) => <Badge value={n.status} /> }]} />
      </Card>
    </div>
  );
}

export default function Admin() {
  const { user } = useAuth();
  const isSuper = user.role === 'super_admin';
  const [key, setKey] = useState(0);
  const depts = useLoad(() => api('/departments'), [key]);
  return (
    <div className="stack">
      <h1>Administration</h1>
      <Tabs tabs={[
        { id: 'staff', title: 'Staff', render: () => <Staff /> },
        { id: 'dept', title: 'Departments', render: () => <Departments reloadKey={key} onChanged={() => setKey((k) => k + 1)} /> },
        { id: 'doc', title: 'Doctors', render: () => <Doctors departments={depts.data} /> },
        { id: 'prices', title: 'Price list', render: () => <PriceList /> },
        { id: 'set', title: 'Clinic settings', render: () => <Settings /> },
        { id: 'landing', title: 'Landing page', render: () => <LandingPage /> },
        { id: 'audit', title: 'Audit & notifications', render: () => <Audit /> },
        { id: 'branches', title: 'Branches', render: () => <Branches /> },
        { id: 'system', title: 'System health & backups', render: () => <SystemHealth isSuper={isSuper} /> },
        ...(isSuper ? [{ id: 'platform', title: 'Organizations', render: () => <Platform /> }] : []),
      ]} />
    </div>
  );
}
