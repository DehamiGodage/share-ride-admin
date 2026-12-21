import { useState } from 'react';
import { Download, Table } from 'lucide-react';
import './charts.css';

function escapeCsv(v) {
  let s = String(v ?? '');
  if (typeof v === 'string' && /^[=+@\-\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadCsv(filename, columns, rows) {
  const header = columns.map((c) => escapeCsv(c.header)).join(',');
  const lines = rows.map((r) => columns.map((c) => escapeCsv(r[c.key])).join(','));
  const csv = [header, ...lines].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/*
  ChartCard: wraps any chart for P21 Analytics and P03 Dashboard.
  Provides a Table view toggle and CSV Download button required on every P21 chart.
*/
export default function ChartCard({
  title,
  subtitle,
  badge,
  privacyNotice = false,
  columns = [],
  rows = [],
  filename = 'analytics-export.csv',
  children,
}) {
  const [tableView, setTableView] = useState(false);

  return (
    <article className="ch-card">
      <div className="ch-card__head">
        <div>
          <h3 className="ch-card__title">
            {title}
            {badge && <span className="ch-card__badge">{badge}</span>}
          </h3>
          {subtitle && <p className="ch-card__sub">{subtitle}</p>}
        </div>

        <div className="ch-card__tools">
          {rows.length > 0 && columns.length > 0 && (
            <>
              <button
                type="button"
                className="btn ch-card__btn"
                aria-pressed={tableView}
                onClick={() => setTableView((v) => !v)}
              >
                <Table size={13} aria-hidden="true" />
                {tableView ? 'Chart view' : 'Table view'}
              </button>
              <button
                type="button"
                className="btn ch-card__btn"
                onClick={() => downloadCsv(filename, columns, rows)}
              >
                <Download size={13} aria-hidden="true" />
                Download
              </button>
            </>
          )}
        </div>
      </div>

      {tableView ? (
        <div className="ch-table-wrap">
          <table className="ch-table">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.key}>{c.header}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {columns.map((c) => (
                    <td key={c.key}>{r[c.key] ?? '–'}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}

      {privacyNotice && (
        <p className="ch-card__privacy">
          Aggregates only. Groups smaller than 5 are hidden to protect user privacy.
        </p>
      )}
    </article>
  );
}
