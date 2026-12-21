import './charts.css';

/*
  Horizontal Bar Chart (for ranked routes, response buckets, reasons, etc.)
  Props:
    items: [{ label, value, hint?, color? }]
    valueFormatter?: (v) => string
*/
export default function HorizontalBarChart({ items = [], valueFormatter = (v) => v.toLocaleString('en-US') }) {
  if (!items.length) return <p className="ch-card__sub">No data for this period.</p>;
  const max = Math.max(1, ...items.map(i => i.value).filter(Number.isFinite));

  return (
    <div className="ch-hbars">
      {items.map((item) => {
        const visible = Number.isFinite(item.value);
        const pct = visible ? Math.min(100, Math.round((item.value / max) * 100)) : 0;
        return (
          <div key={item.label}>
            <div className="ch-hbar__top">
              <span>
                <strong>{item.label}</strong>
                {item.hint && <span className="ch-card__sub" style={{ display: 'inline', marginLeft: 6 }}>{item.hint}</span>}
              </span>
              <strong>{visible ? valueFormatter(item.value) : '<5'}</strong>
            </div>
            <div className="ch-hbar__track" aria-hidden="true">
              <div
                className="ch-hbar__fill"
                style={{ width: `${pct}%`, background: item.color || undefined }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
