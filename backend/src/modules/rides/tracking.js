import { LocationUpdate } from './rides.model.js';

export async function latestLocations(rideIds) {
  if (!rideIds.length) return new Map();
  const records = await LocationUpdate.aggregate([
    { $match: { rideId: { $in: rideIds } } },
    { $sort: { recordedAt: -1, _id: -1 } },
    { $group: { _id: '$rideId', lat: { $first: '$lat' }, lng: { $first: '$lng' }, recordedAt: { $first: '$recordedAt' } } },
  ]);
  return new Map(records.map(record => [String(record._id), record]));
}

export function trackingSnapshot(ride, location) {
  const tracking = ride.tracking || {};
  if (!location || !Number.isFinite(location.lat) || !Number.isFinite(location.lng) || new Date(location.recordedAt) < new Date(tracking.lastUpdateAt || 0)) return tracking;
  return { ...tracking, exactPosition: { lat: location.lat, lng: location.lng }, lastUpdateAt: location.recordedAt };
}
