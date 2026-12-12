import './charts.css';

function cellStyle(value, max) {
  if (value === null || value === undefined) {
    return { background: '#f3f4f6', color: '#6b7280' };
  }
  const ratio = max > 0 ? Math.min(1, value / max) : 0;
  if (ratio === 0) return { background: '#f8f7ff', color: '#6b6890' };
  if (ratio < 0.25) return { background: '#ede9fe', color: '#312e81' };
  if (ratio < 0.5) return { background: '#c4b5fd', color: '#24213b' };
  if (ratio < 0.75) return { background: '#7c3aed', color: '#fff' };
  return { background: '#312e81', color: '#fff' };
}

/*
  Heat Grid (used for day-of-week x hour and origin x destination matrices)
  Props:
    rows: string[]
    cols: string[]
    values: (number | null)[][]   // null = suppressed (< 5 privacy rule)
    unit?: string
*/
export default function HeatGrid({ rows = [], cols = [], values = [], unit = '' }) {
  if (!rows.length || !cols.length) return <p className="ch-card__sub">No matrix data.</p>;
  const flat = values.flat().filter((v) => typeof v === 'number');
  const max = Math.max(1, ...flat);

  return (
    <div className="ch-heat-wrap">
      <table className="ch-heat">
        <thead>
          <tr>
            <th scope="col"></th>
            {cols.map((c) => (
              <th scope="col" key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={r}>
              <th scope="row">{r}</th>
              {cols.map((c, ci) => {
                const v = values[ri]?.[ci];
                const suppressed = v === null || v === undefined;
                return (
                  <td
                    key={c}
                    style={cellStyle(v, max)}
                    title={suppressed ? `${r} · ${c}: < 5 (hidden for privacy)` : `${r} · ${c}: ${v}${unit}`}
                  >
                    {suppressed ? '·' : v}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
