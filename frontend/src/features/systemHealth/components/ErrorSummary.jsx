import AsyncSection from "../../../shared/components/AsyncSection";

export default function ErrorSummary({ errors, loading, error }) {
  return (
    <AsyncSection title="Recent Errors" loading={loading} error={error}
      isEmpty={!errors?.length} emptyText="🎉 No recent errors.">
      <table className="table">
        <thead><tr><th>Service</th><th>Message</th><th>Count</th><th>Last seen</th></tr></thead>
        <tbody>
          {errors?.map((e) => (
            <tr key={e.id}>
              <td>{e.service}</td><td>{e.message}</td><td>{e.count}</td><td>{e.lastSeen}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </AsyncSection>
  );
}