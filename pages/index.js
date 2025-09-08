import { useMemo, useState } from 'react';
import { getDb } from '../lib/mongo';
import dynamic from 'next/dynamic';
import { useEffect } from 'react';

const UniversalDocViewer = dynamic(() => import('../components/UniversalDocViewer'), { ssr: false });

export async function getServerSideProps() {
  const db = await getDb();
  // Use fixed collections per requirement
  const primary = 'data_candidates';
  const secondary = 'dev_candidates';

  const pipelineMain = [
    { $match: { total_months_experience: { $gte: 1, $lte: 8 } } },
    { $match: { $expr: { $gt: [ { $size: '$skills' }, 22 ] } } }, // data: > 22 skills
  ];
  const pipelineDev = [
    { $match: { total_months_experience: { $gte: 1, $lte: 8 } } },
    { $match: { $expr: { $gt: [ { $size: '$skills' }, 25 ] } } }, // dev: > 25 skills
  ];

  // Bound SSR wait time so TTFB stays fast even if DB is slow/unreachable
  const abortAfter = Number(process.env.SSR_DB_TIMEOUT_MS || 3000); // 3s default
  const maxTimeMS = Math.min(60000, Math.max(500, Number(process.env.SSR_DB_MAX_TIME_MS || abortAfter)));

  const runAgg = async (collection, pipeline) => {
    try {
      const cursor = db.collection(collection).aggregate(pipeline, { allowDiskUse: true, maxTimeMS });
      return await cursor.toArray();
    } catch (e) {
      console.error('SSR aggregate failed for', collection, e?.message || e);
      return [];
    }
  };

  const withTimeout = (p, ms) => Promise.race([
    p,
    new Promise((resolve) => setTimeout(() => resolve([]), ms)),
  ]);

  const [rowsMain, rowsDev] = await Promise.all([
    withTimeout(runAgg(primary, pipelineMain), abortAfter),
    withTimeout(runAgg(secondary, pipelineDev), abortAfter),
  ]);

  // Make serializable and skinny
  const toRow = (r) => ({
    id: String(r._id || ''),
    name: r.name || '',
    email: r.email || '',
    phone: r.phone || '',
    skills: Array.isArray(r.skills) ? r.skills.map(String) : [],
    total_months_experience: r.total_months_experience ?? r.total_months ?? 0,
    resume_url: r.resume_url || '',
    status: r.status || 'not called',
    feedback: r.feedback || '',
  });

  const initialMain = rowsMain.map(toRow);
  const initialDev = rowsDev.map(toRow);

  return { props: { initialMain, initialDev, primary, secondary } };
}

function SkillsModal({ open, onClose, name, skills }) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">Skills — {name || 'Candidate'}</div>
          <button className="close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div>
          {skills && skills.length ? (
            <div>
              {skills.map((s, i) => (<span className="pill" key={i}>{s}</span>))}
            </div>
          ) : (
            <div style={{ color: '#8aa0c6' }}>No skills found</div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Home({ initialMain, initialDev, primary, secondary }) {
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState({ open: false, name: '', skills: [] });
  const [activeTab, setActiveTab] = useState('main'); // 'main' | 'dev'
  const [rowsMap, setRowsMap] = useState({ main: initialMain, dev: initialDev });
  const [saving, setSaving] = useState({});
  const [viewer, setViewer] = useState({ open: false, name: '', url: '' });
  const [score, setScore] = useState({ open: false, loading: false, error: '', data: null, id: '', collection: '', name: '', ratings: {} });
  const currentRows = rowsMap[activeTab] || [];
  const [statusFilter, setStatusFilter] = useState('all');
  const [sort, setSort] = useState({ key: 'name', dir: 'asc' });
  const [copied, setCopied] = useState(null);
  const [loading, setLoading] = useState({ main: false, dev: false });
  useEffect(() => {
    setRowsMap({ main: initialMain, dev: initialDev });
  }, [initialMain, initialDev]);

  // Refresh values when the tab changes (debounced) and show a small loading indicator
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const tab = activeTab === 'dev' ? 'dev' : 'main';
    const timer = setTimeout(async () => {
      try {
        setLoading((s) => ({ ...s, [tab]: true }));
        const endpoint = tab === 'dev' ? '/api/dev-candidates' : '/api/data-candidates';
        const ms = Number(process.env.NEXT_PUBLIC_DEV_FETCH_TIMEOUT_MS || 3000);
        const to = setTimeout(() => controller.abort(), Math.max(500, ms));
        const res = await fetch(endpoint, { signal: controller.signal });
        clearTimeout(to);
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        setRowsMap((m) => ({ ...m, [tab]: Array.isArray(data?.rows) ? data.rows : [] }));
      } catch (_) {
        // ignore fetch errors/aborts; keep current data
      } finally {
        if (!cancelled) setLoading((s) => ({ ...s, [tab]: false }));
      }
    }, 250);
    return () => { cancelled = true; controller.abort(); clearTimeout(timer); };
  }, [activeTab]);
  const filtered = useMemo(() => {
    let arr = [...currentRows];
    if (statusFilter !== 'all') arr = arr.filter((r) => (r.status || 'not called') === statusFilter);
    if (query.trim()) {
      const q = query.toLowerCase();
      arr = arr.filter((r) =>
        (r.name || '').toLowerCase().includes(q) ||
        (r.email || '').toLowerCase().includes(q) ||
        (r.phone || '').toLowerCase().includes(q)
      );
    }
    // sort
    const key = sort.key;
    const dir = sort.dir === 'asc' ? 1 : -1;
    arr.sort((a, b) => {
      const va = (a[key] ?? '').toString().toLowerCase();
      const vb = (b[key] ?? '').toString().toLowerCase();
      if (key === 'total_months_experience') return (Number(a[key] || 0) - Number(b[key] || 0)) * dir;
      return va > vb ? dir : va < vb ? -dir : 0;
    });
    return arr;
  }, [currentRows, statusFilter, query, sort]);

  const statuses = [
    'not called',
    'called',
    'rejected',
    'candidate not interested',
    'not responsive',
    'rescheduled',
    'selected for interview',
    'scheduled interview',
  ];

  async function saveRow(r) {
    setSaving((s) => ({ ...s, [r.id]: true }));
    try {
      const res = await fetch('/api/update-candidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: r.id, status: r.status, feedback: r.feedback, collection: activeTab === 'dev' ? secondary : primary }),
      });
      if (!res.ok) throw new Error('Save failed');
    } catch (e) {
      console.error(e);
      alert('Failed to save.');
    } finally {
      setSaving((s) => ({ ...s, [r.id]: false }));
    }
  }

  async function startScorecard(r, collectionName) {
    try {
      setScore({ open: true, loading: true, error: '', data: null, id: r.id, collection: collectionName, name: r.name });
      const res = await fetch('/api/scorecard-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: r.name,
          email: r.email,
          phone: r.phone,
          skills: r.skills,
          total_months_experience: r.total_months_experience,
          resume_url: r.resume_url,
        }),
      });
      if (!res.ok) throw new Error('Failed to generate');
      const data = await res.json();
      setScore((s) => ({ ...s, loading: false, data: data.scorecard }));
    } catch (e) {
      setScore((s) => ({ ...s, loading: false, error: e?.message || 'Error' }));
    }
  }

  async function submitScorecard() {
    try {
      if (!score.id || !score.collection || !score.data) return;
      // Build ratings summary
      const sec = score.data?.sections || {};
      const all = [];
      const push = (arr, section) => (arr || []).forEach(q => all.push({ id: q.id, section }));
      push(sec.technical?.questions, 'technical');
      push(sec.behavioral?.questions, 'behavioral');
      push(sec.practical_fit?.questions, 'practical_fit');
      const max = all.length * 2;
      const bySection = { technical: 0, behavioral: 0, practical_fit: 0 };
      let total = 0;
      all.forEach(({ id, section }) => { const v = Number((score.ratings || {})[id] ?? 0); total += v; bySection[section] += v; });
      const summary = { total, max, count: all.length, bySection };
      const res = await fetch('/api/scorecard-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: score.id, collection: score.collection, scorecard: score.data, ratings: score.ratings || {}, ratings_summary: summary }),
      });
      if (!res.ok) throw new Error('Save failed');
      setScore({ open: false, loading: false, error: '', data: null, id: '', collection: '', name: '' });
      alert('Scorecard saved');
    } catch (e) {
      alert('Failed to save scorecard');
    }
  }

  function exportCSV() {
    const headers = ['name', 'phone', 'email', 'total_months_experience', 'status', 'feedback', 'resume_url', 'skills'];
    const lines = [headers.join(',')];
    filtered.forEach((r) => {
      const row = [
        r.name,
        r.phone,
        r.email,
        r.total_months_experience,
        r.status || 'not called',
        (r.feedback || '').replace(/\n/g, ' ').replace(/"/g, '""'),
        r.resume_url || '',
        (r.skills || []).join('|'),
      ].map((v) => {
        const s = String(v ?? '');
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      });
      lines.push(row.join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'candidates.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="container">
      <div className="content">
        <h1 className="title">Candidates (1-8 months, {activeTab === 'dev' ? '>25' : '>22'} skills)</h1>
        <div className="card">
          <div className="controls">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <div className="btn-group" role="tablist">
                <button className={"btn" + (activeTab === 'main' ? '' : ' secondary')} onClick={() => setActiveTab('main')} aria-selected={activeTab === 'main'}>data</button>
                <button className={"btn" + (activeTab === 'dev' ? '' : ' secondary')} onClick={() => setActiveTab('dev')} aria-selected={activeTab === 'dev'}>dev</button>
              </div>
              {loading[activeTab === 'dev' ? 'dev' : 'main'] && (
                <span style={{ marginLeft: 8, color: '#93c5fd' }}>Loading…</span>
              )}
              <input className="input" placeholder="Search name/email/phone" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All statuses</option>
              {statuses.map((s) => (<option key={s} value={s}>{s}</option>))}
            </select>
            <button className="btn" onClick={exportCSV}>Export CSV</button>
          </div>

          <div className="table-wrapper">
            <table>
              <thead className="thead-sticky">
                <tr>
                  <th onClick={() => setSort({ key: 'name', dir: sort.key === 'name' && sort.dir === 'asc' ? 'desc' : 'asc' })}>Name {sort.key === 'name' ? (sort.dir === 'asc' ? '▲' : '▼') : ''}</th>
                  <th className="hide-sm" onClick={() => setSort({ key: 'phone', dir: sort.key === 'phone' && sort.dir === 'asc' ? 'desc' : 'asc' })}>Phone {sort.key === 'phone' ? (sort.dir === 'asc' ? '▲' : '▼') : ''}</th>
                  <th onClick={() => setSort({ key: 'email', dir: sort.key === 'email' && sort.dir === 'asc' ? 'desc' : 'asc' })}>Email {sort.key === 'email' ? (sort.dir === 'asc' ? '▲' : '▼') : ''}</th>
                  <th onClick={() => setSort({ key: 'total_months_experience', dir: sort.key === 'total_months_experience' && sort.dir === 'asc' ? 'desc' : 'asc' })}>Total Months {sort.key === 'total_months_experience' ? (sort.dir === 'asc' ? '▲' : '▼') : ''}</th>
                  <th>Skills</th>
                  <th className="hide-sm">Status</th>
                  {/* Feedback removed per instruction */}
                  <th>Resume</th>
                  <th>Scorecard</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id} className="row">
                    <td>{r.name || '—'}</td>
                    <td className="hide-sm">
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <span>{r.phone || '—'}</span>
                        {r.phone && <button className="btn secondary" title="Copy" onClick={() => { navigator.clipboard.writeText(r.phone); setCopied('phone-' + r.id); setTimeout(() => setCopied(null), 1200) }}>{copied === 'phone-' + r.id ? 'Copied' : 'Copy'}</button>}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <span>{r.email || '—'}</span>
                        {r.email && <button className="btn secondary" title="Copy" onClick={() => { navigator.clipboard.writeText(r.email); setCopied('email-' + r.id); setTimeout(() => setCopied(null), 1200) }}>{copied === 'email-' + r.id ? 'Copied' : 'Copy'}</button>}
                      </div>
                    </td>
                    <td>{typeof r.total_months_experience === 'number' ? r.total_months_experience : '—'}</td>
                    <td>
                      <button className="btn" onClick={() => setModal({ open: true, name: r.name, skills: r.skills || [] })}>View Skills <span className="badge">{(r.skills || []).length}</span></button>
                    </td>
                    <td className="hide-sm">
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>

                        <select className="input" value={r.status || 'not called'} onChange={(e) => {
                          const nextStatus = e.target.value;
                          setRowsMap(prev => {
                            const list = prev[activeTab].map(row =>
                              row.id === r.id ? { ...row, status: nextStatus } : row
                            );
                            return { ...prev, [activeTab]: list };
                          });
                        }}
                        >
                          {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                        <button className="btn" onClick={() => saveRow(r)} disabled={!!saving[r.id]}>{saving[r.id] ? 'Saving…' : 'Save'}</button>
                      </div>
                    </td>
                    <td>
                      {r.resume_url ? (
                        <div className="btn-group">
                          <button className="btn" onClick={() => setViewer({ open: true, name: r.name, url: r.resume_url })}>View</button>
                          <a className="btn" href={(r.resume_url || '').replace(/\?$/, '')} target="_blank" rel="noreferrer" download>
                            Download
                          </a>
                        </div>
                      ) : (
                        <span style={{ color: '#8aa0c6' }}>No URL</span>
                      )}
                    </td>
                    <td>
                      <button className="btn" onClick={() => startScorecard(r, activeTab === 'dev' ? secondary : primary)}>Scorecard</button>
                    </td>
                  </tr>
                ))}
                {!filtered.length && (
                  <tr>
                    <td colSpan={6} style={{ color: '#8aa0c6', textAlign: 'center', padding: '16px' }}>No candidates match.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="footer">Showing {filtered.length} of {currentRows.length} ({activeTab === 'main' ? primary : secondary})</div>
        </div>
      </div>

      <SkillsModal open={modal.open} onClose={() => setModal({ open: false, name: '', skills: [] })} name={modal.name} skills={modal.skills} />
      {viewer.open && (
        <div className="modal-backdrop" onClick={() => setViewer({ open: false, name: '', url: '' })}>
          <div className="modal viewer" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title">Resume — {viewer.name || 'Candidate'}</div>
              <button className="close" onClick={() => setViewer({ open: false, name: '', url: '' })} aria-label="Close">×</button>
            </div>
            <div className="modal-body" style={{ padding: 16 }}>
              <UniversalDocViewer fileUrl={viewer.url} fileName={(viewer.name || 'resume').replace(/\s+/g, '_')} />
            </div>
          </div>
        </div>
      )}

      {score.open && (
        <div className="modal-backdrop" onClick={() => setScore({ open: false, loading: false, error: '', data: null, id: '', collection: '', name: '' })}>
          <div className="modal viewer" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title">Scorecard — {score.name}</div>
              <button className="close" onClick={() => setScore({ open: false, loading: false, error: '', data: null, id: '', collection: '', name: '' })}>×</button>
            </div>
            <div className="modal-body" style={{ padding: 16 }}>
              {score.loading && <div>Generating scorecard…</div>}
              {score.error && <div style={{ color: '#f87171' }}>Error: {score.error}</div>}
              {score.data && (
                <ScorecardView data={score.data} ratings={score.ratings} onChange={(r) => setScore((s) => ({ ...s, ratings: r }))} />
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', padding: '0 16px 12px' }}>
              <button className="btn" onClick={submitScorecard} disabled={!score.data}>Submit</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ScorecardView({ data, ratings = {}, onChange }) {
  // Render JSON in a friendly way: support common fields like overall_score, rubric, notes, etc.
  if (!data) return null;
  const setScore = (id, val) => {
    const next = { ...ratings, [id]: val };
    onChange && onChange(next);
  };
  const toSecs = (v) => {
    if (typeof v === 'number') return v;
    if (typeof v === 'string') {
      const m = v.match(/^\s*(\d+)\s*\*\s*(\d+)\s*$/);
      if (m) return Number(m[1]) * Number(m[2]);
      const n = parseInt(v, 10);
      return isNaN(n) ? 0 : n;
    }
    return 0;
  };
  const qBlock = (q) => (
    <div key={q.id} style={{ border: '1px solid #1e293b', borderRadius: 8, padding: 12, marginBottom: 8 }}>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontWeight: 700 }}>{q.topic}{q.skill ? ` · ${q.skill}` : ''}</div>
          <div style={{ color: '#93c5fd' }}>Ask ~ {Math.round(toSecs(q.ask_time_sec) / 60) || toSecs(q.ask_time_sec)} {toSecs(q.ask_time_sec) >= 60 ? 'min' : 'sec'}</div>
        </div>
        <div className="btn-group" role="group" aria-label="Score">
          {[0, 1, 2].map(n => (
            <button key={n} className={"btn" + (ratings[q.id] === n ? ' secondary' : '')} onClick={() => setScore(q.id, n)}>{n}</button>
          ))}
        </div>
      </div>
      <div style={{ marginTop: 6 }}>{q.question}</div>
      {Array.isArray(q.expected_good_answer) && q.expected_good_answer.length > 0 && (
        <div style={{ marginTop: 6 }}>
          <div style={{ color: '#93c5fd', fontWeight: 600 }}>Good answer should mention:</div>
          <ul>
            {q.expected_good_answer.map((t, i) => (<li key={i}>{t}</li>))}
          </ul>
        </div>
      )}
      {Array.isArray(q.red_flags) && q.red_flags.length > 0 && (
        <div style={{ marginTop: 6 }}>
          <div style={{ color: '#f87171', fontWeight: 600 }}>Red flags:</div>
          <ul>
            {q.red_flags.map((t, i) => (<li key={i}>{t}</li>))}
          </ul>
        </div>
      )}
      {q.scoring && (
        <div style={{ marginTop: 6 }}>
          <div style={{ color: '#93c5fd', fontWeight: 600 }}>Scoring rubric</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            <div><div style={{ fontWeight: 700 }}>0</div><div>{q.scoring['0']}</div></div>
            <div><div style={{ fontWeight: 700 }}>1</div><div>{q.scoring['1']}</div></div>
            <div><div style={{ fontWeight: 700 }}>2</div><div>{q.scoring['2']}</div></div>
          </div>
        </div>
      )}
    </div>
  );
  const sec = data.sections || {};
  const techQs = (sec.technical?.questions) || [];
  const behQs = (sec.behavioral?.questions) || [];
  const fitQs = (sec.practical_fit?.questions) || [];
  const dur = data.meta || {};
  const timing = data.timing_check || {};
  const totalQs = techQs.length + behQs.length + fitQs.length;
  const selected = Object.values(ratings || {}).filter(v => v !== null && v !== undefined).length;
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
        <div className="card"><div className="title">Duration</div><div>{dur.total_duration_min}–{dur.total_duration_max} min</div></div>
        <div className="card"><div className="title">Questions</div><div>{totalQs}</div></div>
        <div className="card"><div className="title">Timing OK</div><div>{timing.within_target_window ? 'Yes' : 'No'} ({timing.total_ask_time_sec || 0}s)</div></div>
      </div>
      {dur.notes_for_hr && (
        <div className="card"><div className="title">Notes for HR</div><div style={{ whiteSpace: 'pre-wrap' }}>{dur.notes_for_hr}</div></div>
      )}
      <div className="card">
        <div className="title">Introduction</div>
        <div style={{ whiteSpace: 'pre-wrap' }}>{sec.Introduction?.script}</div>
      </div>
      <div className="card">
        <div className="title">Technical — Overview</div>
        <div style={{ whiteSpace: 'pre-wrap' }}>{sec.technical?.overview}</div>
      </div>
      <div className="card">
        <div className="title">Technical — Questions</div>
        {techQs.map(qBlock)}
      </div>
      <div className="card">
        <div className="title">Behavioral — Overview</div>
        <div style={{ whiteSpace: 'pre-wrap' }}>{sec.behavioral?.overview}</div>
      </div>
      <div className="card">
        <div className="title">Behavioral — Questions</div>
        {behQs.map(qBlock)}
      </div>
      <div className="card">
        <div className="title">Practical Fit — Overview</div>
        <div style={{ whiteSpace: 'pre-wrap' }}>{sec.practical_fit?.overview}</div>
      </div>
      <div className="card">
        <div className="title">Practical Fit — Questions</div>
        {fitQs.map(qBlock)}
      </div>
      <div style={{ textAlign: 'right', color: '#93c5fd' }}>Scored {selected}/{totalQs} questions</div>
    </div>
  );
}
