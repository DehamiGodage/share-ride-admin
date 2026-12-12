import './charts.css';

/*
  Funnel Chart (stepped conversion bars)
  Props:
    steps: [{ label, value }]
*/
export default function FunnelChart({ steps = [] }) {
  if (!steps.length) return <p className="ch-card__sub">No funnel data.</p>;
  const top = Math.max(1, steps[0]?.value || 1);

  return (
    <div className="ch-funnel">
      {steps.map((s, idx) => {
        const pctOfTop = Math.round((s.value / top) * 100);
        const prev = idx > 0 ? steps[idx - 1].value : null;
        const stepConv = prev ? Math.round((s.value / prev) * 100) : null;
        return (
          <div className="ch-funnel__step" key={s.label}>
            <div className="ch-funnel__meta">
              <span><strong>{s.label}</strong></span>
              <span>
                {s.value.toLocaleString('en-US')} ({pctOfTop}%{stepConv !== null ? ` · ${stepConv}% of prev` : ''})
              </span>
            </div>
            <div className="ch-funnel__track" aria-hidden="true">
              <div className="ch-funnel__fill" style={{ width: `${Math.max(4, pctOfTop)}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
