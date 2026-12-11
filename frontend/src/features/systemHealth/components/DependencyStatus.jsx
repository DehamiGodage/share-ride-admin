import StatusBadge from "../../../shared/components/StatusBadge";
import AsyncSection from "../../../shared/components/AsyncSection";

export default function DependencyStatus({ dependencies, loading, error }) {
  return (
    <AsyncSection title="Dependencies" loading={loading} error={error}
      isEmpty={!dependencies?.length} emptyText="No dependencies found.">
      <ul className="list">
        {dependencies?.map((d) => (
          <li key={d.id}><span>{d.name}</span><StatusBadge status={d.status} /></li>
        ))}
      </ul>
    </AsyncSection>
  );
}