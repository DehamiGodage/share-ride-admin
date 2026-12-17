
import { ChartCard, Timeline } from '../../../shared/components';

// Temporary demonstration activities
const activities = [
  {
    id: 'ACT-001',
    title: 'New passenger registered',
    by: 'Identity Service',
    at: new Date(Date.now() - 5 * 60000).toISOString(),
    note: 'A new user joined the RouteMate platform.',
  },
  {
    id: 'ACT-002',
    title: 'New ride published',
    by: 'Ride Service',
    at: new Date(Date.now() - 15 * 60000).toISOString(),
    note: 'Colombo → Kandy',
  },
  {
    id: 'ACT-003',
    title: 'Booking confirmed',
    by: 'Booking Service',
    at: new Date(Date.now() - 25 * 60000).toISOString(),
    note: 'A passenger booking was confirmed.',
  },
  {
    id: 'ACT-004',
    title: 'Safety report submitted',
    by: 'Safety Service',
    at: new Date(Date.now() - 40 * 60000).toISOString(),
    note: 'A new safety report requires review.',
  },
  {
    id: 'ACT-005',
    title: 'Driver profile updated',
    by: 'Identity Service',
    at: new Date(Date.now() - 60 * 60000).toISOString(),
    note: 'Driver profile information was updated.',
  },
];

export default function RecentActivities() {
  return (
    <ChartCard
      title="Recent Platform Activities"
      subtitle="Latest events across the RouteMate platform"
    >
      <Timeline items={activities} />
    </ChartCard>
  );
}
