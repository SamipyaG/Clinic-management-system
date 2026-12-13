import { useMemo, useState } from 'react';
import { useLoad } from '../hooks.js';
import { DoctorCard, Notice, Skeleton } from './components.jsx';
import { clinicPath, pub, useClinic } from './publicApi.js';

function DoctorList({ clinic }) {
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const depts = useLoad(() => pub(clinicPath(clinic, '/departments')), [clinic.id]);
  const doctors = useLoad(() => pub(clinicPath(clinic, `/doctors${dept ? `?department=${dept}` : ''}`)), [clinic.id, dept]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (doctors.data ?? []).filter((d) => !needle || [d.name, d.specialization, d.department?.name].some((v) => v?.toLowerCase().includes(needle)));
  }, [doctors.data, q]);

  return (
    <div className="pb-wrap">
      <div className="pb-page-head">
        <h1>Our doctors</h1>
        <p>Choose a doctor to see their schedule and book a time.</p>
      </div>
      <div className="pb-filters">
        <input type="search" placeholder="Search by name or specialty" aria-label="Search doctors" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Department" value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="">All departments</option>
          {(depts.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </div>
      {doctors.loading ? <Skeleton count={6} /> : doctors.error ? <Notice tone="error" onRetry={doctors.reload}>{doctors.error.message}</Notice> : (
        shown.length ? <div className="pb-grid">{shown.map((d) => <DoctorCard key={d.id} doctor={d} clinic={clinic} />)}</div>
          : <div className="pb-empty"><strong>No doctors match.</strong><p className="muted">Try clearing the search or choosing another department.</p></div>
      )}
    </div>
  );
}

export default function Doctors() {
  const { clinic } = useClinic();
  return clinic ? <DoctorList clinic={clinic} /> : <div className="pb-wrap pb-section"><Skeleton count={6} /></div>;
}
