
import {
  ChartCard,
  LineBarChart,
  DonutChart,
} from '../../../shared/components';

// Demonstration data only
const dailyData = [
  { day: 'Mon', rides: 45, bookings: 38 },
  { day: 'Tue', rides: 52, bookings: 43 },
  { day: 'Wed', rides: 48, bookings: 40 },
  { day: 'Thu', rides: 65, bookings: 55 },
  { day: 'Fri', rides: 72, bookings: 62 },
  { day: 'Sat', rides: 85, bookings: 74 },
  { day: 'Sun', rides: 60, bookings: 51 },
];

const bookingStatuses = [
  { label: 'Confirmed', value: 65, color: '#16a34a' },
  { label: 'Pending', value: 25, color: '#f59e0b' },
  { label: 'Cancelled', value: 10, color: '#dc2626' },
];

export default function OperationsCharts() {
  return (
    <div className="dashboard-charts">
      <ChartCard
        title="Daily Operations"
        subtitle="Published rides and bookings over the last 7 days"
        badge="Last 7 days"
        filename="daily-operations.csv"
        columns={[
          { key: 'day', header: 'Day' },
          { key: 'rides', header: 'Published Rides' },
          { key: 'bookings', header: 'Bookings' },
        ]}
        rows={dailyData}
      >
        <LineBarChart
          labels={dailyData.map((item) => item.day)}
          series={[
            {
              name: 'Published Rides',
              data: dailyData.map((item) => item.rides),
              type: 'bar',
              color: '#f0abfc',
            },
            {
              name: 'Bookings',
              data: dailyData.map((item) => item.bookings),
              type: 'line',
              color: '#5b4bdb',
            },
          ]}
          height={260}
          ariaLabel="Daily published rides and bookings"
        />
      </ChartCard>

      <ChartCard
        title="Booking Status"
        subtitle="Current booking status distribution"
        filename="booking-status.csv"
        columns={[
          { key: 'status', header: 'Status' },
          { key: 'percentage', header: 'Percentage' },
        ]}
        rows={bookingStatuses.map((item) => ({
          status: item.label,
          percentage: `${item.value}%`,
        }))}
      >
        <DonutChart
          items={bookingStatuses}
          centerLabel="Bookings"
          ariaLabel="Booking status distribution"
        />
      </ChartCard>
    </div>
  );
}
