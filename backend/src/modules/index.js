import express from 'express';
import { permissionsFor, can } from '../core/permissions.js';
import auditRoutes from './audit/audit.routes.js';
import usersRoutes from './users/users.routes.js';
import accountRoutes from './account/account.routes.js';
import ridesRoutes from './rides/rides.routes.js';
import bookingsRoutes from './rides/bookings.routes.js';
import liveRoutes from './live/live.routes.js';
import analyticsRoutes from './analytics/analytics.routes.js';
import systemRoutes from './system/system.routes.js';
import { Ride, Booking } from './rides/rides.model.js';
import accessRoutes from './access/access.routes.js';
import adminsRoutes from './admins/admins.routes.js';

const router = express.Router();

// Who am I, and what may my role do? The frontend uses this to show only allowed menu groups.
// GET /admin/me
router.get('/me', (req, res) =>
  res.json({ user: req.user, permissions: permissionsFor(req.user.role) })
);

// Global search provider (Ctrl+K) — rides & bookings slice owned by Member 3
router.get('/search', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    if (!q || !can(req.user.role, 'rides_bookings', 'view')) {
      return res.json({ data: [], meta: { total: 0 } });
    }
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const [rides, bookings] = await Promise.all([
      Ride.find({ $or: [{ rideCode: rx }, { from: rx }, { to: rx }] }).limit(5).lean(),
      Booking.find({ $or: [{ bookingCode: rx }, { rideCode: rx }, { route: rx }] }).limit(5).lean(),
    ]);
    const results = [
      ...rides.map((r) => ({ type: 'ride', id: r.rideCode || String(r._id), label: `${r.rideCode}: ${r.from} → ${r.to}`, path: `/rides/${r.rideCode || r._id}` })),
      ...bookings.map((b) => ({ type: 'booking', id: b.bookingCode || String(b._id), label: `${b.bookingCode}: ${b.pickup} → ${b.dropoff}`, path: `/bookings?q=${b.bookingCode || b._id}` })),
    ];
    return res.json({ data: results, meta: { total: results.length } });
  } catch (err) {
    return next(err);
  }
});

router.use('/audit', auditRoutes);
router.use('/users', usersRoutes);
router.use('/account', accountRoutes);
router.use('/rides', ridesRoutes);
router.use('/bookings', bookingsRoutes);
router.use('/live', liveRoutes);
router.use('/analytics', analyticsRoutes);
router.use('/system', systemRoutes);
router.use('/access-requests', accessRoutes);
router.use('/admins', adminsRoutes);

export default router;