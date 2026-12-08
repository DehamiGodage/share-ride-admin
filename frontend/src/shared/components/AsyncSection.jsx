export default function AsyncSection({ title, loading, error, isEmpty, emptyText, children }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {loading && <p className="muted">Loading…</p>}
      {!loading && error && <p className="error-text">⚠ {error}</p>}
      {!loading && !error && isEmpty && <p className="muted">{emptyText || "No data available."}</p>}
      {!loading && !error && !isEmpty && children}
    </section>
  );
}