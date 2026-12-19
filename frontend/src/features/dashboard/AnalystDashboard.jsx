
import { KpiCard } from '../../shared/components';
import {
  ChartCard,
  LineBarChart,
  DonutChart,
  HorizontalBarChart,
} from '../../shared/components';
import './dashboard.css';

const userGrowth = {
  labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul'],
  series: [
    {
      name: 'New Users',
      data: [120, 180, 210, 260, 310, 390, 450],
      type: 'line',
    },
  ],
};

const rideBookingTrends = {
  labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul'],
  series: [
    {
      name: 'Rides',
      data: [320, 400, 460, 520, 610, 700, 780],
      type: 'bar',
    },
    {
      name: 'Bookings',
      data: [250, 310, 370, 430, 510, 590, 650],
      type: 'line',
    },
  ],
};

const bookingStatus = [
  { label: 'Completed', value: 782, color: '#16a34a' },
  { label: 'Confirmed', value: 180, color: '#3b82f6' },
  { label: 'Pending', value: 85, color: '#f59e0b' },
  { label: 'Cancelled', value: 45, color: '#ef4444' },
];

const popularRoutes = [
  { label: 'Colombo → Kandy', value: 420 },
  { label: 'Jaffna → Colombo', value: 350 },
  { label: 'Colombo → Galle', value: 290 },
  { label: 'Kandy → Colombo', value: 250 },
  { label: 'Colombo → Negombo', value: 180 },
];

export default function AnalystDashboard() {
  return (
    <div className="dashboard-page">

      {/* Key Performance Indicators */}
      <section className="dashboard-section">
        <h2>Platform Performance</h2>

        <div className="kpi-grid">
          <KpiCard
            label="Total Users"
            value="12,450"
            change="+12%"
            changeLabel="vs previous month"
          />

          <KpiCard
            label="Completed Rides"
            value="7,820"
            change="+8.5%"
            changeLabel="vs previous month"
          />

          <KpiCard
            label="Booking Conversion"
            value="83%"
            change="+4.2%"
            changeLabel="vs previous month"
          />

          <KpiCard
            label="Cancellation Rate"
            value="4.5%"
            change="-1.2%"
            invert
            changeLabel="vs previous month"
          />
        </div>
      </section>

      {/* User Growth */}
      <section className="dashboard-section">
        <h2>User Growth Analytics</h2>

        <ChartCard
          title="New User Registrations"
          subtitle="Monthly user registration trends"
        >
          <LineBarChart
            labels={userGrowth.labels}
            series={userGrowth.series}
            ariaLabel="Monthly new user registrations"
          />
        </ChartCard>
      </section>

      {/* Ride and Booking Analytics */}
      <section className="dashboard-section">
        <h2>Ride & Booking Analytics</h2>

        <div className="dashboard-charts">
          <ChartCard
            title="Rides vs Bookings"
            subtitle="Monthly ride and booking activity"
          >
            <LineBarChart
              labels={rideBookingTrends.labels}
              series={rideBookingTrends.series}
              ariaLabel="Monthly rides and bookings"
            />
          </ChartCard>

          <ChartCard
            title="Booking Status Distribution"
            subtitle="Overview of booking outcomes"
          >
            <DonutChart
              items={bookingStatus}
              centerLabel="Bookings"
              ariaLabel="Booking status distribution"
            />
          </ChartCard>
        </div>
      </section>

      {/* Popular Routes */}
      <section className="dashboard-section">
        <h2>Popular Routes</h2>

        <ChartCard
          title="Most Popular Routes"
          subtitle="Routes with the highest booking activity"
        >
          <HorizontalBarChart items={popularRoutes} />
        </ChartCard>
      </section>

    </div>
  );
}
