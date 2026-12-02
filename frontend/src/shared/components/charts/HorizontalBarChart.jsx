import './charts.css';

/*
  Horizontal Bar Chart (for ranked routes, response buckets, reasons, etc.)
  Props:
    items: [{ label, value, hint?, color? }]
    valueFormatter?: (v) => string
*/
export default function HorizontalBarChart({ items = [], valueFormatter = (v) => v.toLocaleString('en-US') }) {
  if (!items.length) return <p className="ch-card__sub">No data for this period.</p>;
  const max = Math.max(1, ...items.map((i) => i.value || 0));

  return (
    <div className="ch-hbars">
      {items.map((item) => {
        const pct = Math.min(100, Math.round(((item.value || 0) / max) * 100));
        return (
          <div key={item.label}>
            <div className="ch-hbar__top">
              <span>
                <strong>{item.label}</strong>
                {item.hint && <span className="ch-card__sub" style={{ display: 'inline', marginLeft: 6 }}>{item.hint}</span>}
              </span>
              <strong>{valueFormatter(item.value || 0)}</strong>
            </div>
            <div className="ch-hbar__track" aria-hidden="true">
              <div
                className="ch-hbar__fill"
                style={{ width: `${Math.max(2, pct)}%`, background: item.color || undefined }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
