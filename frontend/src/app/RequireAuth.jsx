/*
  Sign-in check for every admin page.
    loading                      -> a short "Loading" message
    signed in                    -> the page
    session ran out while in use -> the "Your session has expired" dialog, then the sign-in page (P26)
    not signed in                -> the sign-in page, remembering the address that was asked for
*/
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import { useSessionExpired } from '../features/systemPages/sessionNotice.js';
import SessionExpiredDialog from '../features/systemPages/SessionExpiredDialog.jsx';

export default function RequireAuth() {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();
  const expired = useSessionExpired();

  if (isLoading) return <p role="status" style={{ padding: 24 }}>Loading…</p>;
  if (isAuthenticated) return <Outlet />;
  if (expired) return <SessionExpiredDialog from={expired.from} />;
  return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
}