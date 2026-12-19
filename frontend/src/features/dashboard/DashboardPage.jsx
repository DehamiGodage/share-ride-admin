
import { useAuth } from '../../app/AuthContext';
import SuperAdminDashboard from './SuperAdminDashboard';
import OtherAdminDashboard from './OtherAdminDashboard';

export default function DashboardPage() {
  const { role } = useAuth();

  if (role === 'super_admin') {
    return <SuperAdminDashboard />;
  }

  if (['operations', 'safety', 'analyst'].includes(role)) {
    return <OtherAdminDashboard />;
  }

  return (
    <div>
      <h2>Access Denied</h2>
      <p>Your admin role is not recognized.</p>
    </div>
  );
}
