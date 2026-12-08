import StatusBadge from "../../../shared/components/StatusBadge";
import AsyncSection from "../../../shared/components/AsyncSection";

export default function BackgroundJobStatus({ jobs, loading, error }) {
  return (
    <AsyncSection title="Background Jobs" loading={loading} error={error}
      isEmpty={!jobs?.length} emptyText="No background jobs.">
      <table className="table">
        <thead><tr><th>Job</th><th>Status</th><th>Last run</th><th>Failed</th></tr></thead>
        <tbody>
          {jobs?.map((j) => (
            <tr key={j.id}>
              <td>{j.name}</td>
              <td><StatusBadge status={j.status} /></td>
              <td>{j.lastRun}</td>
              <td>{j.failed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </AsyncSection>
  );
}