import './charts.css';

const PALETTE = ['#5b4bdb', '#312e81', '#f0abfc', '#16a34a', '#f59e0b', '#2563eb'];

/*
  Donut Chart (pure SVG)
  Props:
    items: [{ label, value, color? }]
    centerLabel?: string
    ariaLabel?: string
*/
export default function DonutChart({ items = [], centerLabel = 'Total', ariaLabel = 'Distribution donut chart' }) {
  const visible = items.filter((i) => typeof i.value === 'number' && i.value > 0);
  const total = visible.reduce((sum, i) => sum + i.value, 0);

  if (total === 0) {
    return <p className="ch-card__sub">No data for this period.</p>;
  }

  const size = 156;
  const cx = size / 2;
  const cy = size / 2;
  const r = 56;
  const circ = 2 * Math.PI * r;

  const segments = visible.reduce(
    (acc, item, idx) => {
      const frac = item.value / total;
      const dash = frac * circ;
      const offset = -acc.covered;
      acc.list.push({
        ...item,
        pct: Math.round(frac * 100),
        color: item.color || PALETTE[idx % PALETTE.length],
        dash,
        offset,
      });
      acc.covered += dash;
      return acc;
    },
    { covered: 0, list: [] }
  ).list;

  return (
    <div className="ch-donut">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={ariaLabel}>
        <g transform={`rotate(-90 ${cx} ${cy})`}>
          {segments.map((seg) => (
            <circle
              key={seg.label}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth="22"
              strokeDasharray={`${seg.dash} ${circ - seg.dash}`}
              strokeDashoffset={seg.offset}
            >
              <title>{`${seg.label}: ${seg.value} (${seg.pct}%)`}</title>
            </circle>
          ))}
        </g>
        <text x={cx} y={cy - 2} textAnchor="middle" fontSize="18" fontWeight="700" fill="#312e81">
          {total.toLocaleString('en-US')}
        </text>
        <text x={cx} y={cy + 14} textAnchor="middle" fontSize="11" fill="#6b6890">
          {centerLabel}
        </text>
      </svg>

      <ul className="ch-donut__list">
        {segments.map((seg) => (
          <li className="ch-donut__row" key={seg.label}>
            <span className="ch-legend__item">
              <span className="ch-legend__swatch" style={{ background: seg.color }} />
              {seg.label}
            </span>
            <strong>{seg.value.toLocaleString('en-US')} ({seg.pct}%)</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
