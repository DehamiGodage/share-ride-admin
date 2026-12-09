import StatusBadge from "../../../shared/components/StatusBadge";
import AsyncSection from "../../../shared/components/AsyncSection";

export default function ExternalProviderStatus({ providers, loading, error }) {
  return (
    <AsyncSection title="External Providers" loading={loading} error={error}
      isEmpty={!providers?.length} emptyText="No external providers configured.">
      <ul className="list">
        {providers?.map((p) => (
          <li key={p.id}><span>{p.name}</span><StatusBadge status={p.status} /></li>
        ))}
      </ul>
    </AsyncSection>
  );
}