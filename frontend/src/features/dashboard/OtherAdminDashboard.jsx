
import { useAuth } from '../../app/AuthContext';
import { KpiCard } from '../../shared/components';
import OperationsCharts from './components/OperationsCharts';
import UpcomingRides from './components/UpcomingRides';
import './dashboard.css';
import SafetyDashboard from './SafetyDashboard';
import AnalystDashboard from './AnalystDashboard';

const dashboardData = {
  operations: {
    title: 'Operations Dashboard',
    description: 'Monitor daily ride and booking operations.',
    stats: [
      { label: 'Active Rides', value: '124' },
      { label: 'Pending Bookings', value: '38' },
      { label: 'Upcoming Rides', value: '86' },
      { label: 'Cancelled Rides', value: '12' },
    ],
  },

  safety: {
    title: 'Safety Dashboard',
    description: 'Monitor safety reports and emergency incidents.',
    stats: [
      { label: 'Open Reports', value: '18' },
      { label: 'Active SOS', value: '2' },
      { label: 'Pending Cases', value: '9' },
      { label: 'Resolved Cases', value: '145' },
    ],
  },

  analyst: {
    title: 'Analytics Dashboard',
    description: 'Understand platform performance and trends.',
    stats: [
      { label: 'Total Users', value: '12,450' },
      { label: 'Completed Rides', value: '7,820' },
      { label: 'Booking Rate', value: '83%' },
      { label: 'Cancellation Rate', value: '4.5%' },
    ],
  },
};

export default function OtherAdminDashboard() {
  const { role } = useAuth();
  const data = dashboardData[role];

  if (!data) {
    return <p>Dashboard not available for this role.</p>;
  }

  return (
    <div className="dashboard-page">
      <div className="dashboard-heading">
        <div>
          <h1>{data.title}</h1>
          <p>{data.description}</p>
        </div>
      </div>

      {role !== 'safety' && (
        <section className="dashboard-section">
          <h2>Key Statistics</h2>

          <div className="kpi-grid">
            {data.stats.map((item) => (
              <KpiCard
                key={item.label}
                label={item.label}
                value={item.value}
              />
            ))}
          </div>
        </section>
      )}

      {role === 'operations' && (
        <>
          <section className="dashboard-section">
            <h2>Operational Analytics</h2>
            <OperationsCharts />
          </section>

          <section className="dashboard-section">
            <h2>Upcoming Rides</h2>
            <UpcomingRides />
          </section>
        </>
      )}
      {role === 'safety' && <SafetyDashboard />}

      {role === 'analyst' && <AnalystDashboard />}
    </div>
  );
}
