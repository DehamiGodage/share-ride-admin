import './kit.css';

function Sparkline({ data }) {
  if (!data || data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pts = data
    .map((v, i) => `${(i / (data.length - 1)) * 100},${28 - ((v - min) / span) * 24 - 2}`)
    .join(' ');
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" role="img"
      aria-label={`Trend over ${data.length} periods, from ${data[0]} to ${data[data.length - 1]}`}>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/*
  <KpiCard label="Cancellation rate" value="8.2%" change={-1.4} invert spark={[9, 8.8, 8.5, 8.2]} />

  change       percent against the previous period (4.2 or -1.5). Leave out when unknown.
  invert       true when "down" is good news (cancellation rate)
  changeLabel  text after the percentage, default "vs previous"
  hint         small grey line, for example "3 high priority"
  tone         'default' | 'warning' | 'danger'
  pulse        true for an active SOS card
  loading      shows skeleton bars
  error        any truthy value shows "Could not load" with a Retry button when onRetry is given
  onClick      makes the whole card a button (the needs-attention cards)
*/
export default function KpiCard({
  label, value, change, invert = false, changeLabel = 'vs previous', spark, hint,
  tone = 'default', pulse = false, loading = false, error = null, onRetry, onClick,
}) {
  let delta = null;
  if (typeof change === 'number') {
    const up = change > 0;
    const flat = change === 0;
    const good = flat ? null : invert ? !up : up;
    const cls = flat ? 'flat' : good ? 'good' : 'bad';
    delta = (
      <span className={`kpi__delta kpi__delta--${cls}`}>
        <span aria-hidden="true">{flat ? '– ' : up ? '▲ ' : '▼ '}</span>
        <span className="sr-only">{flat ? 'No change' : up ? 'Up' : 'Down'}</span>
        {Math.abs(change)}% {changeLabel}
      </span>
    );
  }

  const clickable = Boolean(onClick) && !loading && !error;
  const Tag = clickable ? 'button' : 'div';
  const classes = ['kpi', tone !== 'default' && `kpi--${tone}`, pulse && 'kpi--pulse', clickable && 'kpi--click']
    .filter(Boolean).join(' ');

  return (
    <Tag className={classes} {...(clickable ? { type: 'button', onClick } : {})}>
      <p className="kpi__label">{label}</p>

      {loading && (
        <>
          <div className="dt__skeleton" style={{ height: 28, width: '60%', marginTop: 4 }} />
          <div className="dt__skeleton" style={{ height: 12, width: '80%', marginTop: 10 }} />
        </>
      )}

      {!loading && error && (
        <p className="kpi__hint" role="alert">
          Could not load.{' '}
          {onRetry && <button type="button" className="btn" onClick={onRetry}>Retry</button>}
        </p>
      )}

      {!loading && !error && (
        <>
          <p className="kpi__value">{value ?? '–'}</p>
          <div className="kpi__row">{delta}<Sparkline data={spark} /></div>
          {hint && <p className="kpi__hint">{hint}</p>}
        </>
      )}
    </Tag>
  );
}