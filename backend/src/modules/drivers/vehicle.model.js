import mongoose from 'mongoose';

/*
  A vehicle a driver adds on the mobile app (P07 vehicle cards, P09 register).

  Same plan as driverApplication.model.js: a FAKE copy in the _dev database for now, read
  from the Identity service later (GET /internal/vehicles).

  plateNumber is deliberately NOT unique. Two vehicles with the same plate must be allowed
  in, so P09 can show the "duplicate plate" warning instead of the app failing silently.

  PRIVACY: documents[].storageKey is never sent to the browser (see the application model).
*/

// Vehicle papers and photos
const VEHICLE_DOC_TYPES = ['revenue_licence', 'cr_book', 'insurance', 'vehicle_photos'];

const VEHICLE_STATUSES = ['pending', 'approved', 'rejected'];

const VEHICLE_TYPES = ['car', 'van', 'suv', 'mini_van'];

const vehicleDocumentSchema = new mongoose.Schema(
  {
    type: { type: String, enum: VEHICLE_DOC_TYPES, required: true },
    storageKey: { type: String, required: true }, // private path in storage
    uploadedAt: { type: Date, required: true },
  },
  { _id: false }
);

const vehicleSchema = new mongoose.Schema(
  {
    // Owner and the application it was sent with
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'DriverApplication', index: true },

    // Sri Lankan plates are stored in one shape, e.g. "CAB-1234", so duplicates are easy to find
    plateNumber: { type: String, required: true, trim: true, uppercase: true, index: true },
    type: { type: String, enum: VEHICLE_TYPES, required: true },
    make: { type: String, required: true, trim: true, maxlength: 50 },  // e.g. Toyota
    model: { type: String, required: true, trim: true, maxlength: 50 }, // e.g. Axio
    year: { type: Number, min: 1980, max: 2100 },
    colour: { type: String, trim: true, maxlength: 30 },
    seats: { type: Number, required: true, min: 1, max: 15 }, // passenger seats offered

    // Expiry dates read from the papers. P08 and P09 warn before these pass.
    revenueLicenceExpiresAt: { type: Date, required: true },
    insuranceExpiresAt: { type: Date, required: true },

    documents: { type: [vehicleDocumentSchema], default: [] },

    status: { type: String, enum: VEHICLE_STATUSES, default: 'pending', index: true },
    rejectionReason: { type: String, default: null },
    decidedAt: { type: Date, default: null },

    // Same optimistic-concurrency rule as users and applications
    version: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'vehicles' }
);

const Vehicle = mongoose.models.Vehicle || mongoose.model('Vehicle', vehicleSchema);

export { Vehicle, VEHICLE_DOC_TYPES, VEHICLE_STATUSES, VEHICLE_TYPES };
