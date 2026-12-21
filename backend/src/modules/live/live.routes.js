import express from 'express';
import mongoose from 'mongoose';
import { requirePermission } from '../../core/permissions.js';
import { httpError } from '../../core/httpError.js';
import { auditLog } from '../../core/audit.js';
import { Ride, RideStop } from '../rides/rides.model.js';
import { readReason } from '../rides/rides.routes.js';
import { latestLocations, trackingSnapshot } from '../rides/tracking.js';

const router = express.Router();

const breakGlassSchema = new mongoose.Schema(
  {
    adminId: { type: String, required: true, index: true },
    rideCode: { type: String, required: true, index: true },
    reason: { type: String, required: true },
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: true, collection: 'break_glass_grants' }
);

const BreakGlassGrant =
  mongoose.models.BreakGlassGrant || mongoose.model('BreakGlassGrant', breakGlassSchema);

export const roundApprox = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : null);

export async function buildLiveSnapshot({ filter = 'all', countsOnly = false, adminId = null, now = Date.now() } = {}) {
  const allActive = await Ride.find({ status: 'in_progress' }).lean();

  const counts = {
    all: allActive.length,
    sos: allActive.filter((r) => r.hasSos).length,
    delayed: allActive.filter((r) => r.delayed).length,
    instant_join: allActive.filter((r) => (r.modes || []).includes('instant_join')).length,
    women_only: allActive.filter((r) => r.preference === 'women_only').length,
  };

  const filtered = allActive.filter((r) => {
    if (filter === 'sos') return Boolean(r.hasSos);
    if (filter === 'delayed') return Boolean(r.delayed);
    if (filter === 'instant_join') return (r.modes || []).includes('instant_join');
    if (filter === 'women_only') return r.preference === 'women_only';
    return true;
  });

  const rideIds = filtered.map((r) => r._id);
  const [stopsList, activeGrants, locations] = await Promise.all([
    !countsOnly && rideIds.length
      ? RideStop.find({ rideId: { $in: rideIds } }).sort({ order: 1 }).lean()
      : [],
    !countsOnly && adminId && filtered.length
      ? BreakGlassGrant.find({
          adminId,
          rideCode: { $in: filtered.map((r) => r.rideCode) },
          expiresAt: { $gt: new Date(now) },
        }).lean()
      : [],
    countsOnly ? new Map() : latestLocations(rideIds),
  ]);

  const stopsByRide = new Map();
  for (const s of stopsList) {
    const key = String(s.rideId);
    if (!stopsByRide.has(key)) stopsByRide.set(key, []);
    stopsByRide.get(key).push(s);
  }

  const grantByCode = new Map(activeGrants.map((g) => [g.rideCode, g]));

  if (countsOnly) return { data: [], counts, countsOnly };

  const data = filtered
    .map((r) => {
      const code = r.rideCode || String(r._id);
      const grant = grantByCode.get(code);
      const exact = Boolean(r.hasSos || grant);
      const tracking = trackingSnapshot(r, locations.get(String(r._id)));
      const exactPos = tracking.exactPosition;
      const pos =
        !countsOnly && exactPos?.lat != null && exactPos?.lng != null
          ? {
              lat: exact ? exactPos.lat : roundApprox(exactPos.lat),
              lng: exact ? exactPos.lng : roundApprox(exactPos.lng),
            }
          : null;

      const lastUpdateAt = tracking.lastUpdateAt ? new Date(tracking.lastUpdateAt).getTime() : null;
      const lastUpdateAgeSec = lastUpdateAt
        ? Math.max(1, Math.round((now - lastUpdateAt) / 1000))
        : tracking.lastGapSeconds ?? 0;

      const stops = (stopsByRide.get(String(r._id)) || []).map((s) => ({
        id: String(s._id),
        order: s.order,
        name: s.name,
        lat: s.lat,
        lng: s.lng,
        durationMin: s.durationMin,
        eta: s.eta,
        type: s.type,
      }));

      return {
        rideId: code,
        from: r.from,
        to: r.to,
        driver: countsOnly
          ? { id: r.driverId, name: `Driver ${r.driverId}` }
          : { id: r.driverId, name: r.driverSnapshot?.name || 'Driver', rating: r.driverSnapshot?.rating ?? 0 },
        passengerCount: r.seatsBooked ?? 0,
        seatsTotal: r.seatsTotal,
        estimatedArrivalAt: r.estimatedArrivalAt,
        nextStop: r.tracking?.nextStop || r.to,
        lastUpdateAgeSec,
        status: r.hasSos ? 'sos' : r.delayed ? 'delayed' : 'normal',
        hasSos: Boolean(r.hasSos),
        sosId: r.sosId || null,
        delayed: Boolean(r.delayed),
        modes: r.modes || ['advance'],
        preference: r.preference || 'anyone',
        position: pos,
        approximate: !exact,
        breakGlassActive: Boolean(grant),
        breakGlassExpiresAt: grant ? grant.expiresAt : null,
        routePoints: countsOnly ? [] : stops.map((s) => [s.lat, s.lng]),
        stops: countsOnly ? [] : stops,
      };
    })
    .sort((a, b) => {
      const rank = (x) => (x.hasSos ? 0 : x.delayed ? 1 : 2);
      return rank(a) - rank(b);
    });

  return { data, counts, countsOnly };
}

// GET /admin/live/rides (P13)
router.get('/rides', requirePermission('live_map', 'view'), async (req, res, next) => {
  try {
    const countsOnly = req.access.scope === 'counts';
    const filter = ['all', 'sos', 'delayed', 'instant_join', 'women_only'].includes(req.query.filter)
      ? req.query.filter
      : 'all';

    const { data, counts } = await buildLiveSnapshot({
      filter,
      countsOnly,
      adminId: req.user.id,
    });

    res.json({
      data,
      meta: {
        total: data.length,
        countsOnly,
        counts,
        updatedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /admin/live/:rideId/break-glass (P13)
router.post('/:rideId/break-glass', requirePermission('live_map', 'full'), async (req, res, next) => {
  try {
    const reason = readReason(req.body);
    const id = req.params.rideId;
    const filter = mongoose.isValidObjectId(id) ? { $or: [{ _id: id }, { rideCode: id }] } : { rideCode: id };
    const ride = await Ride.findOne(filter).lean();
    if (!ride) throw httpError(404, 'NOT_FOUND', 'Ride not found');

    if (ride.status !== 'in_progress') throw httpError(409, 'CONFLICT', 'Only active rides can be tracked.');
    const locations = await latestLocations([ride._id]);
    const tracking = trackingSnapshot(ride, locations.get(String(ride._id)));
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    const code = ride.rideCode || String(ride._id);

    await auditLog({
      req,
      action: 'live.break_glass',
      targetType: 'ride',
      targetId: code,
      reason,
      after: { expiresAt: expiresAt.toISOString() },
      strict: true,
    });

    await BreakGlassGrant.create({
      adminId: req.user.id,
      rideCode: code,
      reason,
      expiresAt,
    });

    res.json({
      data: {
        rideId: code,
        position: tracking.exactPosition || null,
        approximate: false,
        expiresAt: expiresAt.toISOString(),
        reason,
      },
    });
  } catch (err) {
    next(err);
  }
});

export { BreakGlassGrant };
export default router;
