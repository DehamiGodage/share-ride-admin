
import { KpiCard, StatusChip } from '../../shared/components';
import SafetyCharts from './components/SafetyCharts';
import RecentSafetyReports from './components/RecentSafetyReports';
import './dashboard.css';


const safetyStats = [
  {
    label: 'Open Reports',
    value: '18',
    hint: 'Reports awaiting review',
  },
  {
    label: 'Active SOS',
    value: '2',
    tone: 'danger',
    pulse: true,
    hint: 'Require immediate attention',
  },
  {
    label: 'Pending Cases',
    value: '9',
    tone: 'warning',
    hint: 'Cases under investigation',
  },
  {
    label: 'Resolved Cases',
    value: '145',
    hint: 'Successfully resolved',
  },
];

const activeAlerts = [
  {
    id: 'SOS-001',
    passenger: 'Passenger A',
    route: 'Colombo → Kandy',
    time: '10:15 AM',
    status: 'active',
  },
  {
    id: 'SOS-002',
    passenger: 'Passenger B',
    route: 'Jaffna → Colombo',
    time: '10:32 AM',
    status: 'acknowledged',
  },
];

export default function SafetyDashboard() {
  return (
    <div className="dashboard-page">
      <div className="dashboard-heading">
        <div>
          <h1>Safety Dashboard</h1>
          <p>Monitor safety reports and emergency incidents.</p>
        </div>
      </div>

      <section className="dashboard-section">
        <h2>Safety Statistics</h2>

        <div className="kpi-grid">
          {safetyStats.map((item) => (
            <KpiCard
              key={item.label}
              label={item.label}
              value={item.value}
              hint={item.hint}
              tone={item.tone}
              pulse={item.pulse}
            />
          ))}
        </div>
      </section>

      <section className="dashboard-section">
        <h2>Active SOS Alerts</h2>

        <div className="sos-alert-list">
          {activeAlerts.map((alert) => (
            <article className="sos-alert" key={alert.id}>
              <div>
                <strong>{alert.id}</strong>
                <p>{alert.passenger}</p>
                <span>{alert.route} · {alert.time}</span>
              </div>

              <StatusChip
                entity="sos"
                status={alert.status}
              />
            </article>
          ))}
        </div>
      </section>

      <section className="dashboard-section">
        <h2>Incident Analytics</h2>
        <SafetyCharts />
      </section>

      <section className="dashboard-section">
        <h2>Recent Safety Reports</h2>
        <RecentSafetyReports />
      </section>
    </div>
  );
}
