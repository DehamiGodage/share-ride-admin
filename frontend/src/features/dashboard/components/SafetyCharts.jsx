
import {
  ChartCard,
  DonutChart,
  LineBarChart,
} from '../../../shared/components';

// Demonstration data only
const incidentTypes = [
  { label: 'Harassment', value: 12, color: '#dc2626' },
  { label: 'Unsafe driving', value: 18, color: '#f59e0b' },
  { label: 'Vehicle issues', value: 8, color: '#5b4bdb' },
  { label: 'Other', value: 7, color: '#16a34a' },
];

const weeklyIncidents = [
  { day: 'Mon', reports: 5, resolved: 3 },
  { day: 'Tue', reports: 7, resolved: 4 },
  { day: 'Wed', reports: 4, resolved: 4 },
  { day: 'Thu', reports: 8, resolved: 5 },
  { day: 'Fri', reports: 9, resolved: 6 },
  { day: 'Sat', reports: 6, resolved: 4 },
  { day: 'Sun', reports: 7, resolved: 5 },
];

export default function SafetyCharts() {
  return (
    <div className="dashboard-charts">
      <ChartCard
        title="Incident Categories"
        subtitle="Safety reports grouped by category"
        filename="incident-categories.csv"
        columns={[
          { key: 'category', header: 'Category' },
          { key: 'count', header: 'Reports' },
        ]}
        rows={incidentTypes.map((item) => ({
          category: item.label,
          count: item.value,
        }))}
      >
        <DonutChart
          items={incidentTypes}
          centerLabel="Reports"
          ariaLabel="Safety incident categories"
        />
      </ChartCard>

      <ChartCard
        title="Weekly Safety Activity"
        subtitle="Reports submitted and cases resolved"
        badge="Last 7 days"
        filename="weekly-safety-activity.csv"
        columns={[
          { key: 'day', header: 'Day' },
          { key: 'reports', header: 'Reports' },
          { key: 'resolved', header: 'Resolved' },
        ]}
        rows={weeklyIncidents}
      >
        <LineBarChart
          labels={weeklyIncidents.map((item) => item.day)}
          series={[
            {
              name: 'Reports',
              data: weeklyIncidents.map((item) => item.reports),
              type: 'bar',
              color: '#f0abfc',
            },
            {
              name: 'Resolved',
              data: weeklyIncidents.map((item) => item.resolved),
              type: 'line',
              color: '#16a34a',
            },
          ]}
          height={260}
          ariaLabel="Weekly safety reports and resolved cases"
        />
      </ChartCard>
    </div>
  );
}
