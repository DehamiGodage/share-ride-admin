import './charts.css';

const DEFAULT_COLORS = ['#5b4bdb', '#f0abfc', '#16a34a', '#f59e0b'];

/*
  Line / Bar Combo Chart (pure SVG, Indigo & Violet palette)
  Props:
    labels: string[]
    series: [{ name, data: number[], type?: 'line'|'bar', color?: string, dashed?: boolean }]
    height?: number
    valueFormatter?: (v) => string
*/
export default function LineBarChart({
  labels = [],
  series = [],
  height = 240,
  valueFormatter = (v) => String(v),
  ariaLabel = 'Line and bar chart',
}) {
  if (!labels.length || !series.length) {
    return <p className="ch-card__sub">No data for this period.</p>;
  }

  const width = 640;
  const pad = { top: 18, right: 16, bottom: 32, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const allVals = series.flatMap((s) => s.data || []).filter((v) => typeof v === 'number');
  const maxVal = Math.max(1, ...allVals);
  const ticks = 4;
  const stepX = labels.length > 1 ? plotW / (labels.length - 1) : plotW / 2;
  const barSeries = series.filter((s) => s.type === 'bar');
  const barSlot = plotW / Math.max(1, labels.length);
  const barWidth = Math.max(6, Math.min(24, (barSlot * 0.65) / Math.max(1, barSeries.length)));

  const yPos = (val) => pad.top + plotH - (val / maxVal) * plotH;
  const xPos = (idx) => (labels.length === 1 ? pad.left + plotW / 2 : pad.left + idx * stepX);

  const labelStep = Math.max(1, Math.ceil(labels.length / 8));

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="ch-svg"
        role="img"
        aria-label={ariaLabel}
      >
        {/* Grid lines */}
        {Array.from({ length: ticks + 1 }).map((_, i) => {
          const v = Math.round((maxVal * i) / ticks);
          const y = yPos(v);
          return (
            <g key={i}>
              <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="#e5e2fa" strokeWidth="1" />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#6b6890">
                {valueFormatter(v)}
              </text>
            </g>
          );
        })}

        {/* Bar series */}
        {barSeries.map((s, bi) => {
          const color = s.color || DEFAULT_COLORS[series.indexOf(s) % DEFAULT_COLORS.length];
          return (s.data || []).map((val, i) => {
            if (val === null || val === undefined) return null;
            const center = labels.length === 1 ? pad.left + plotW / 2 : pad.left + (i + 0.5) * barSlot;
            const offset = (bi - (barSeries.length - 1) / 2) * (barWidth + 2);
            const h = (val / maxVal) * plotH;
            return (
              <rect
                key={`${s.name}-${i}`}
                x={center + offset - barWidth / 2}
                y={pad.top + plotH - h}
                width={barWidth}
                height={Math.max(1, h)}
                rx="3"
                fill={color}
                opacity="0.88"
              >
                <title>{`${s.name} (${labels[i]}): ${valueFormatter(val)}`}</title>
              </rect>
            );
          });
        })}

        {/* Line series */}
        {series
          .filter((s) => s.type !== 'bar')
          .map((s) => {
            const color = s.color || DEFAULT_COLORS[series.indexOf(s) % DEFAULT_COLORS.length];
            const pts = (s.data || [])
              .map((val, i) => (typeof val === 'number' ? `${xPos(i)},${yPos(val)}` : null))
              .filter(Boolean)
              .join(' ');
            return (
              <g key={s.name}>
                <polyline
                  points={pts}
                  fill="none"
                  stroke={color}
                  strokeWidth="2.4"
                  strokeDasharray={s.dashed ? '5 4' : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {(s.data || []).map((val, i) =>
                  typeof val === 'number' ? (
                    <circle key={i} cx={xPos(i)} cy={yPos(val)} r="3.2" fill={color}>
                      <title>{`${s.name} (${labels[i]}): ${valueFormatter(val)}`}</title>
                    </circle>
                  ) : null
                )}
              </g>
            );
          })}

        {/* X axis labels */}
        {labels.map((lbl, i) =>
          i % labelStep === 0 || i === labels.length - 1 ? (
            <text
              key={i}
              x={barSeries.length && series.every((s) => s.type === 'bar') ? pad.left + (i + 0.5) * barSlot : xPos(i)}
              y={height - 8}
              textAnchor="middle"
              fontSize="10"
              fill="#6b6890"
            >
              {lbl}
            </text>
          ) : null
        )}
      </svg>

      <div className="ch-legend">
        {series.map((s, idx) => (
          <span className="ch-legend__item" key={s.name}>
            <span
              className="ch-legend__swatch"
              style={{ background: s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length] }}
            />
            {s.name}
          </span>
        ))}
      </div>
    </div>
  );
}
