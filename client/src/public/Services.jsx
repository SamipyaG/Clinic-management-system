import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLoad } from '../hooks.js';
import { money } from '../format.js';
import { Notice, Skeleton } from './components.jsx';
import { clinicPath, pub, useClinic } from './publicApi.js';

const GROUPS = { procedure: 'Procedures', service: 'Services' };

function PriceList({ clinic }) {
  const [q, setQ] = useState('');
  const { data, error, loading, reload } = useLoad(() => pub(clinicPath(clinic, '/services')), [clinic.id]);
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = {};
    for (const s of data ?? []) {
      if (needle && !s.name.toLowerCase().includes(needle)) continue;
      (out[s.category] ??= []).push(s);
    }
    return out;
  }, [data, q]);
  const keys = Object.keys(groups);

  return (
    <div className="pb-wrap">
      <div className="pb-page-head">
        <h1>Services &amp; prices</h1>
        <p>Prices in {clinic.currency}. The doctor&apos;s consultation fee is listed on each doctor&apos;s page.</p>
      </div>
      <div className="pb-filters"><input type="search" placeholder="Search services" aria-label="Search services" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {loading ? <Skeleton count={2} height={180} /> : error ? <Notice tone="error" onRetry={reload}>{error.message}</Notice> : (
        keys.length ? keys.map((k) => (
          <section key={k} className="pb-card" style={{ marginBottom: '1rem' }} aria-label={GROUPS[k] ?? k}>
            <h2 style={{ marginBottom: '.5rem' }}>{GROUPS[k] ?? k}</h2>
            {groups[k].map((s) => <div key={s.id} className="pb-svc"><span>{s.name}</span><span className="pb-price">{money(s.price, clinic.currency)}</span></div>)}
          </section>
        )) : <div className="pb-empty"><strong>{q ? 'No services match your search.' : 'No services listed yet.'}</strong></div>
      )}
      <p style={{ marginTop: '1.5rem' }}><Link to="/book" className="btn">Book appointment</Link></p>
    </div>
  );
}

export default function Services() {
  const { clinic } = useClinic();
  return clinic ? <PriceList clinic={clinic} /> : <div className="pb-wrap pb-section"><Skeleton count={2} height={180} /></div>;
}
