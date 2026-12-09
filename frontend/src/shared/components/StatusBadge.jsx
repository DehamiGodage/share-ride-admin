const LABELS = { healthy: "Healthy", degraded: "Degraded", down: "Down" };

export default function StatusBadge({ status }) {
  return <span className={`badge badge--${status}`}>{LABELS[status] ?? status}</span>;
}