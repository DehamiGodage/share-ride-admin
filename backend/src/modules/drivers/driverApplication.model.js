import mongoose from 'mongoose';

/*
  A driver application (P06 queue, P07 review).

  A user fills this in on the mobile app to become a driver: NIC and licence details, the
  required photos, and at least one vehicle (vehicles live in vehicle.model.js).

  WHERE THE DATA COMES FROM
  - For now the admin backend keeps a FAKE copy in its own _dev database (filled by
    `npm run seed:drivers`), the same way users.model.js works for P04 and P05.
  - Later the Identity service owns this data and the admin backend reads it through
    GET /internal/drivers (see docs/internal-identity-api.md, section 5). Only the code that
    loads applications changes then. The routes and the pages stay the same.

  PRIVACY
  - nicNumber, licenceNumber and dateOfBirth are personal data. Lists never send them.
    The review page shows them masked, and the full value only through the audited reveal.
  - documents[].storageKey is the file's private location in storage. It is NEVER sent to
    the browser. The browser only gets a short-lived link, and every view is audited.
*/

// Document photos the applicant uploads about themselves (vehicle papers are on the vehicle)
const DRIVER_DOC_TYPES = ['nic_front', 'nic_back', 'licence_front', 'licence_back', 'live_photo', 'profile_photo'];

// Every status in the contract (docs/api-contract.yaml, P06)
const APPLICATION_STATUSES = ['draft', 'submitted', 'under_review', 'approved', 'rejected', 'suspended'];

// One uploaded file. _id: false keeps each item small; the type is unique per application.
const documentSchema = new mongoose.Schema(
  {
    type: { type: String, enum: DRIVER_DOC_TYPES, required: true },
    storageKey: { type: String, required: true }, // private path in storage, never sent to the browser
    uploadedAt: { type: Date, required: true },
  },
  { _id: false }
);

const driverApplicationSchema = new mongoose.Schema(
  {
    // Human-friendly id shown in the panel, e.g. APP-0231 (ID prefix rule from the task plan)
    code: { type: String, required: true, unique: true, match: /^APP-\d{4,}$/ },

    // The mobile app user who applied (users collection)
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    status: { type: String, enum: APPLICATION_STATUSES, default: 'draft', index: true },
    submittedAt: { type: Date, default: null }, // null while still a draft
    resubmissionCount: { type: Number, default: 0, min: 0 }, // sent again after a rejection

    // Details typed by the applicant. The review checks them against the photos.
    fullName: { type: String, required: true, trim: true, maxlength: 150 }, // as printed on the NIC
    nicNumber: { type: String, required: true, trim: true, uppercase: true },
    dateOfBirth: { type: Date, required: true },
    licenceNumber: { type: String, required: true, trim: true, uppercase: true },
    licenceExpiresAt: { type: Date, required: true },

    documents: { type: [documentSchema], default: [] },

    // Outcome of the last decision. Kept so the user can be told why, and for P08.
    decidedAt: { type: Date, default: null },
    rejectionTemplate: { type: String, default: null }, // e.g. document_unreadable
    rejectionReason: { type: String, default: null },   // text shown to the applicant
    allowResubmission: { type: Boolean, default: true },

    // Increases on every admin change. A mismatch when saving means someone else changed
    // the application first (409 CONFLICT), the same rule as users.
    version: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'driver_applications' }
);

// The queue is usually read as "this status, oldest first"
driverApplicationSchema.index({ status: 1, submittedAt: 1 });
// Duplicate checks (P07): the same NIC or licence on two applications
driverApplicationSchema.index({ nicNumber: 1 });
driverApplicationSchema.index({ licenceNumber: 1 });

// Fields the LIST (P06) may load. No NIC, licence number, date of birth or storage keys.
const APPLICATION_LIST_FIELDS =
  'code userId status submittedAt resubmissionCount fullName documents.type version createdAt';

const DriverApplication =
  mongoose.models.DriverApplication || mongoose.model('DriverApplication', driverApplicationSchema);

export { DriverApplication, DRIVER_DOC_TYPES, APPLICATION_STATUSES, APPLICATION_LIST_FIELDS };
