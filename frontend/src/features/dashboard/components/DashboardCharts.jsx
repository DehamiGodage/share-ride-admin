
import {
  ChartCard,
  LineBarChart,
  DonutChart,
  HorizontalBarChart,
} from '../../../shared/components';

// Demonstration data only
const monthlyLabels = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const monthlyData = [
  { month: 'Jan', users: 420, rides: 280 },
  { month: 'Feb', users: 480, rides: 310 },
  { month: 'Mar', users: 520, rides: 360 },
  { month: 'Apr', users: 610, rides: 390 },
  { month: 'May', users: 680, rides: 450 },
  { month: 'Jun', users: 720, rides: 490 },
  { month: 'Jul', users: 790, rides: 530 },
  { month: 'Aug', users: 850, rides: 580 },
  { month: 'Sep', users: 900, rides: 620 },
  { month: 'Oct', users: 980, rides: 680 },
  { month: 'Nov', users: 1050, rides: 730 },
  { month: 'Dec', users: 1120, rides: 810 },
];

const bookingStatus = [
  { label: 'Completed', value: 4200, color: '#16a34a' },
  { label: 'Pending', value: 850, color: '#f59e0b' },
  { label: 'Cancelled', value: 620, color: '#dc2626' },
  { label: 'Confirmed', value: 1220, color: '#5b4bdb' },
];

const popularRoutes = [
  { label: 'Colombo → Kandy', value: 420 },
  { label: 'Jaffna → Colombo', value: 350 },
  { label: 'Colombo → Galle', value: 290 },
  { label: 'Kandy → Nuwara Eliya', value: 230 },
  { label: 'Colombo → Negombo', value: 180 },
];

export default function DashboardCharts() {
  return (
    <div className="dashboard-charts">

      {/* User and ride trends */}
      <ChartCard
        title="Platform Growth"
        subtitle="Monthly user registrations and rides"
        badge="Last 12 months"
        filename="platform-growth.csv"
        columns={[
          { key: 'month', header: 'Month' },
          { key: 'users', header: 'New Users' },
          { key: 'rides', header: 'Rides' },
        ]}
        rows={monthlyData}
      >
        <LineBarChart
          labels={monthlyLabels}
          series={[
            {
              name: 'New Users',
              data: monthlyData.map((item) => item.users),
              type: 'line',
              color: '#5b4bdb',
            },
            {
              name: 'Rides',
              data: monthlyData.map((item) => item.rides),
              type: 'bar',
              color: '#f0abfc',
            },
          ]}
          height={260}
          ariaLabel="Monthly new users and rides"
        />
      </ChartCard>

      {/* Booking distribution */}
      <ChartCard
        title="Booking Overview"
        subtitle="Distribution by booking status"
        filename="booking-overview.csv"
        columns={[
          { key: 'status', header: 'Status' },
          { key: 'count', header: 'Bookings' },
        ]}
        rows={bookingStatus.map((item) => ({
          status: item.label,
          count: item.value,
        }))}
      >
        <DonutChart
          items={bookingStatus}
          centerLabel="Bookings"
          ariaLabel="Booking status distribution"
        />
      </ChartCard>

      {/* Popular routes */}
      <ChartCard
        title="Popular Routes"
        subtitle="Routes with the highest booking activity"
        badge="Top 5"
        filename="popular-routes.csv"
        columns={[
          { key: 'route', header: 'Route' },
          { key: 'bookings', header: 'Bookings' },
        ]}
        rows={popularRoutes.map((item) => ({
          route: item.label,
          bookings: item.value,
        }))}
      >
        <HorizontalBarChart
          items={popularRoutes}
          valueFormatter={(value) =>
            value.toLocaleString('en-US')
          }
        />
      </ChartCard>

    </div>
  );
}
