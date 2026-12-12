import StatusChip from "../../../shared/components/StatusChip.jsx";
import DataTable from "../../../shared/components/DataTable.jsx";
import AsyncSection from "../components/AsyncSection.jsx"; // keep local until reviewed

const columns = [
  { key: "name", header: "Job" },
  { key: "status", header: "Status", render: (j) => <StatusChip status={j.status} /> },
  { key: "lastRun", header: "Last run" },
  { key: "failed", header: "Failed" },
];

export default function BackgroundJobStatus({ jobs, loading, error }) {
  return (
    <AsyncSection title="Background Jobs" loading={loading} error={error}
      isEmpty={!jobs?.length} emptyText="No background jobs.">
      <DataTable columns={columns} rows={jobs ?? []} rowKey="id" />
    </AsyncSection>
  );
}