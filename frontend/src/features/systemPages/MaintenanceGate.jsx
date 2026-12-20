/*
  MAINTENANCE GATE (P26): sits between the sign-in check and the app layout.
    - maintenance ON and the admin is NOT a Super Admin  -> sent to /maintenance
    - maintenance ON and a Super Admin                   -> works as normal, with a thin bar saying it is on
    - maintenance OFF                                    -> nothing changes
  The switch itself lives in System health (P23). This only decides what each role sees.
*/
import { Link, Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../app/AuthContext.jsx';
import useMaintenance from './useMaintenance.js';
import './systemPages.css';

export default function MaintenanceGate() {
  const { role } = useAuth();
  const { maintenance } = useMaintenance();
  const on = maintenance?.enabled === true;

  if (on && role !== 'super_admin') return <Navigate to="/maintenance" replace />;
  return (
    <>
      {on && (
        <div className="sp-maint-bar" role="status">
          Maintenance mode is ON. Other admins see the maintenance page. <Link to="/system">Open System health</Link>
        </div>
      )}
      <Outlet />
    </>
  );
}