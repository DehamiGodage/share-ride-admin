import StatusBadge from "../../../shared/components/StatusBadge";
import AsyncSection from "../../../shared/components/AsyncSection";

export default function ServiceStatusCards({ services, loading, error }) {
  return (
    <AsyncSection title="Microservices" loading={loading} error={error}
      isEmpty={!services?.length} emptyText="No services registered.">
      <div className="grid">
        {services?.map((s) => (
          <div key={s.id} className={`service-card service-card--${s.status}`}>
            <h3>{s.name}</h3>
            <StatusBadge status={s.status} />
            <p>Latency: {s.latencyMs != null ? `${s.latencyMs} ms` : "—"}</p>
            <p>Uptime: {s.uptime}</p>
          </div>
        ))}
      </div>
    </AsyncSection>
  );
}