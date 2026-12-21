import mongoose from 'mongoose';

const { Schema } = mongoose;

const rideSchema = new Schema(
  {
    rideCode: { type: String, required: true, unique: true, index: true }, // e.g. R-5501
    driverId: { type: String, required: true, index: true },
    driverSnapshot: {
      name: { type: String, required: true },
      rating: { type: Number, default: 4.8 },
      reliability: { type: Number, default: 95 },
    },
    vehicle: {
      plate: { type: String, required: true },
      type: { type: String, enum: ['car', 'van', 'suv'], default: 'car' },
      make: { type: String, default: '' },
      colour: { type: String, default: '' },
      seats: { type: Number, default: 4 },
      ac: { type: Boolean, default: true },
      luggage: { type: String, default: 'Medium' },
    },
    from: { type: String, required: true, index: true },
    to: { type: String, required: true, index: true },
    stopCount: { type: Number, default: 2 },
    departureAt: { type: Date, required: true, index: true },
    estimatedArrivalAt: { type: Date, required: true },
    distanceKm: { type: Number, default: 0 },
    durationMin: { type: Number, default: 0 },
    seatsBooked: { type: Number, default: 0 },
    seatsTotal: { type: Number, required: true },
    pricePerSeat: { type: Number, required: true },
    recommendedRange: {
      min: { type: Number, default: 0 },
      max: { type: Number, default: 0 },
    },
    sampleFares: [
      {
        from: String,
        to: String,
        distanceKm: Number,
        fare: Number,
      },
    ],
    status: {
      type: String,
      enum: ['draft', 'published', 'in_progress', 'completed', 'cancelled'],
      default: 'published',
      index: true,
    },
    modes: {
      type: [String],
      enum: ['advance', 'instant_join', 'entire_ride'],
      default: ['advance'],
    },
    preference: {
      type: String,
      enum: ['anyone', 'women_only', 'men_only'],
      default: 'anyone',
    },
    entireRideAllowed: { type: Boolean, default: false },
    isSeries: { type: Boolean, default: false },
    seriesId: { type: String, default: null },
    seriesLabel: { type: String, default: null },
    bookingsCount: { type: Number, default: 0 },
    hasBookings: { type: Boolean, default: false },
    flagged: { type: Boolean, default: false, index: true },
    flagReason: { type: String, default: null },
    cancellationReason: { type: String, default: null },
    hasSos: { type: Boolean, default: false },
    sosId: { type: String, default: null },
    delayed: { type: Boolean, default: false },
    tracking: {
      updatesCount: { type: Number, default: 0 },
      lastUpdateAt: { type: Date, default: null },
      lastGapSeconds: { type: Number, default: 0 },
      exactPosition: {
        lat: Number,
        lng: Number,
      },
      nextStop: { type: String, default: null },
    },
    linkedRatings: [{ id: String, from: String, score: Number, comment: String, createdAt: Date }],
    linkedReports: [{ id: String, category: String, priority: String, status: String, createdAt: Date }],
    linkedNotifications: [{ id: String, event: String, channel: String, status: String, createdAt: Date }],
    timeline: [{ id: String, title: String, by: String, at: Date, note: String }],
    version: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'rides' }
);

const rideStopSchema = new Schema(
  {
    rideId: { type: Schema.Types.ObjectId, ref: 'Ride', required: true, index: true },
    rideCode: { type: String, required: true, index: true },
    order: { type: Number, required: true },
    name: { type: String, required: true },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    durationMin: { type: Number, default: 0 },
    eta: { type: Date },
    type: { type: String, enum: ['origin', 'stop', 'destination'], default: 'stop' },
  },
  { collection: 'ride_stops' }
);

const segmentSeatSchema = new Schema(
  {
    rideId: { type: Schema.Types.ObjectId, ref: 'Ride', required: true, index: true },
    rideCode: { type: String, required: true, index: true },
    segmentId: { type: String, required: true },
    order: { type: Number, required: true },
    from: { type: String, required: true },
    to: { type: String, required: true },
    totalSeats: { type: Number, required: true },
    bookedSeats: { type: Number, default: 0 },
    freeSeats: { type: Number, required: true },
  },
  { collection: 'segment_seats' }
);

const bookingSchema = new Schema(
  {
    bookingCode: { type: String, required: true, unique: true, index: true }, // e.g. BK-4101
    rideId: { type: Schema.Types.ObjectId, ref: 'Ride', required: true, index: true },
    rideCode: { type: String, required: true, index: true },
    route: { type: String, required: true },
    passengerId: { type: String, required: true, index: true },
    passengerName: { type: String, required: true },
    driverId: { type: String, required: true, index: true },
    driverName: { type: String, required: true },
    pickup: { type: String, required: true },
    dropoff: { type: String, required: true },
    pickupCoords: { lat: Number, lng: Number },
    dropoffCoords: { lat: Number, lng: Number },
    segments: [String],
    seats: { type: Number, required: true, min: 1 },
    farePerSeat: { type: Number, required: true },
    fareTotal: { type: Number, required: true },
    fareCalculation: {
      pricePerSeat: Number,
      passengerDistanceKm: Number,
      totalDistanceKm: Number,
      roundedFarePerSeat: Number,
    },
    mode: { type: String, enum: ['advance', 'instant_join', 'entire_ride'], default: 'advance', index: true },
    status: {
      type: String,
      enum: ['requested', 'accepted', 'picked_up', 'completed', 'cancelled', 'expired', 'no_show'],
      default: 'requested',
      index: true,
    },
    requestedAt: { type: Date, required: true, index: true },
    expiresAt: { type: Date, default: null },
    driverResponseSeconds: { type: Number, default: null },
    cancelledBy: { type: String, enum: ['passenger', 'driver', 'system', 'admin', null], default: null },
    cancellationReason: { type: String, default: null },
    pinConfirmed: { type: Boolean, default: false },
    timeline: [{ id: String, title: String, by: String, at: Date, note: String }],
    notificationsSent: [{ id: String, recipientId: String, event: String, channel: String, status: String, at: Date }],
    version: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'bookings' }
);

const locationUpdateSchema = new Schema(
  {
    rideId: { type: Schema.Types.ObjectId, ref: 'Ride', required: true, index: true },
    rideCode: { type: String, required: true, index: true },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    recordedAt: { type: Date, default: Date.now, index: true },
  },
  { collection: 'location_updates' }
);

locationUpdateSchema.index({ rideId: 1, recordedAt: -1 });

const Ride = mongoose.models.Ride || mongoose.model('Ride', rideSchema);
const RideStop = mongoose.models.RideStop || mongoose.model('RideStop', rideStopSchema);
const SegmentSeat = mongoose.models.SegmentSeat || mongoose.model('SegmentSeat', segmentSeatSchema);
const Booking = mongoose.models.Booking || mongoose.model('Booking', bookingSchema);
const LocationUpdate = mongoose.models.LocationUpdate || mongoose.model('LocationUpdate', locationUpdateSchema);

export { Ride, RideStop, SegmentSeat, Booking, LocationUpdate };
