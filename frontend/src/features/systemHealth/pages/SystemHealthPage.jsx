import { useSystemHealth } from "../hooks/useSystemHealth";
import ServiceStatusCards from "../components/ServiceStatusCards";
import DependencyStatus from "../components/DependencyStatus";
import ExternalProviderStatus from "../components/ExternalProviderStatus";
import BackgroundJobStatus from "../components/BackgroundJobStatus";
import ErrorSummary from "../components/ErrorSummary";
import SuperAdminActions from "../components/SuperAdminActions";
import "../SystemHealth.css";

export default function SystemHealthPage() {
  const { data, loading, error, refresh } = useSystemHealth();
  const common = { loading, error };

  return (
    <div className="health-page">
      <header className="health-header">
        <div>
          <h1>System Health</h1>
          {data && <small className="muted">Updated {new Date(data.updatedAt).toLocaleTimeString()}</small>}
        </div>
        <button onClick={refresh}>↻ Refresh</button>
      </header>

      <ServiceStatusCards services={data?.services} {...common} />
      <div className="two-col">
        <DependencyStatus dependencies={data?.dependencies} {...common} />
        <ExternalProviderStatus providers={data?.providers} {...common} />
      </div>
      <BackgroundJobStatus jobs={data?.jobs} {...common} />
      <ErrorSummary errors={data?.errors} {...common} />
      <SuperAdminActions onDone={refresh} />
    </div>
  );
}