
import { KpiCard } from '../../shared/components';
import './dashboard.css';
import DashboardCharts from './components/DashboardCharts';
import RecentActivities from './components/RecentActivities';

const stats = [
  {
    label: 'Total Users',
    value: '12,450',
    change: 12.5,
    spark: [3, 5, 4, 7, 8, 10, 12],
  },
  {
    label: 'Total Rides',
    value: '8,240',
    change: 8.2,
    spark: [2, 4, 3, 6, 7, 9, 10],
  },
  {
    label: 'Total Bookings',
    value: '6,890',
    change: 10.4,
    spark: [3, 4, 5, 4, 7, 8, 11],
  },
  {
    label: 'Active Rides',
    value: '124',
    hint: 'Currently in progress',
    spark: [5, 6, 4, 7, 8, 6, 9],
  },
];


export default function SuperAdminDashboard() {
  return (
    <div className="dashboard-page">
      <div className="dashboard-heading">
        <div>
          <h1>Dashboard Overview</h1>
          <p>Monitor your entire RouteMate platform.</p>
        </div>

        <span className="dashboard-date">
          Platform Overview
        </span>
      </div>

      <section className="dashboard-section">
        <h2>Platform Statistics</h2>

        <div className="kpi-grid">
          {stats.map((item) => (
            <KpiCard
              key={item.label}
              label={item.label}
              value={item.value}
              change={item.change}
              hint={item.hint}
              spark={item.spark}
            />
          ))}
        </div>
      </section>
      <section className="dashboard-section">
        <h2>Platform Analytics</h2>
        <DashboardCharts />
      </section>
      <section className="dashboard-section">
        <h2>Platform Activity</h2>
        <RecentActivities />
      </section>
    </div>
  );
}
