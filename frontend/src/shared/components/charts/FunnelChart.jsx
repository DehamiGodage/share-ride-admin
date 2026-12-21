import './charts.css';

/*
  Funnel Chart (stepped conversion bars)
  Props:
    steps: [{ label, value }]
*/
export default function FunnelChart({ steps = [] }) {
  if (!steps.length) return <p className="ch-card__sub">No funnel data.</p>;
  const top = Number.isFinite(steps[0]?.value) ? Math.max(1, steps[0].value) : null;

  return (
    <div className="ch-funnel">
      {steps.map((s, idx) => {
        const visible = Number.isFinite(s.value);
        const pctOfTop = visible && top !== null ? Math.round((s.value / top) * 100) : null;
        const prev = idx > 0 ? steps[idx - 1].value : null;
        const stepConv = visible && Number.isFinite(prev) && prev > 0 ? Math.round((s.value / prev) * 100) : null;
        return (
          <div className="ch-funnel__step" key={s.label}>
            <div className="ch-funnel__meta">
              <span><strong>{s.label}</strong></span>
              <span>
                {visible ? s.value.toLocaleString('en-US') : '<5'} {pctOfTop !== null && `(${pctOfTop}%)`}{stepConv !== null ? ` · ${stepConv}% of prev` : ''}
              </span>
            </div>
            <div className="ch-funnel__track" aria-hidden="true">
              <div className="ch-funnel__fill" style={{ width: `${pctOfTop ?? 0}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
