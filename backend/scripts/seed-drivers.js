/*
  Fills the DEVELOPMENT database with fake driver applications and vehicles (P06 to P09).

    npm run seed:users     (first, once: the applicants are the fake users)
    npm run seed:drivers

  SAFETY
  - Refuses to run unless the database name ends with "_dev".
  - Uses only the fake users from seed:users (emails ending in @example.com).
  - Deletes only applications and vehicles that belong to those fake users.
  - Every NIC, licence and plate number below is made up. Document "files" are only names
    (dev-fake/...), no real NIC or licence photo is ever stored.

  WHAT YOU GET (so every page state can be tested)
  - Drivers (role "driver"): approved applications, one suspended, licences that are fine,
    expiring in 7 / 14 / 30 days, or already expired (P08).
  - Passengers who applied: submitted (some waiting over 48 hours, shown red on P06),
    under review, rejected, a draft and one resubmission.
  - Cases for the P07 automatic checks: wrong NIC format, NIC that does not match the date
    of birth, an applicant under 18, the same NIC on two applications, an expired licence.
  - Vehicles: one each, plus a second pending one, and a duplicate plate (P09 warning).
*/

import 'dotenv/config';
import mongoose from 'mongoose';
import { User } from '../src/modules/users/users.model.js';
import { DriverApplication, DRIVER_DOC_TYPES } from '../src/modules/drivers/driverApplication.model.js';
import { Vehicle, VEHICLE_DOC_TYPES } from '../src/modules/drivers/vehicle.model.js';
import { makeNic } from '../src/modules/drivers/nic.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const now = Date.now();

const MAKES = [
  ['Toyota', 'Axio'], ['Suzuki', 'Wagon R'], ['Honda', 'Vezel'], ['Nissan', 'Leaf'],
  ['Toyota', 'Prius'], ['Suzuki', 'Alto'], ['Honda', 'Fit'], ['Toyota', 'KDH'],
];
const COLOURS = ['White', 'Silver', 'Black', 'Blue', 'Red', 'Grey'];
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

const pick = (list, i) => list[i % list.length];

// A made-up plate in the usual "CAB-1234" shape
function plateFor(i) {
  const a = pick(LETTERS, i);
  const b = pick(LETTERS, i * 7 + 3);
  return `C${a}${b}-${String(1000 + ((i * 7919) % 9000))}`;
}

// Fake file names only. Real files would live in private storage.
function docsFor(code, types, uploadedAt) {
  return types.map((type) => ({ type, storageKey: `dev-fake/${code}/${type}.png`, uploadedAt }));
}

function vehicleFor(user, application, i, status) {
  const [make, model] = pick(MAKES, i);
  const type = make === 'Toyota' && model === 'KDH' ? 'van' : 'car';
  return {
    userId: user._id,
    applicationId: application._id,
    plateNumber: plateFor(i),
    type,
    make,
    model,
    year: 2008 + (i % 15),
    colour: pick(COLOURS, i),
    seats: type === 'van' ? 9 : 3,
    // Some papers run out soon, one already has (P08 / P09 expiry colours)
    revenueLicenceExpiresAt: new Date(now + ((i % 6) * 30 - 20) * DAY),
    insuranceExpiresAt: new Date(now + ((i % 5) * 45 + 10) * DAY),
    documents: docsFor(application.code, VEHICLE_DOC_TYPES, application.createdAt),
    status,
    decidedAt: status === 'pending' ? null : application.decidedAt,
    rejectionReason: status === 'rejected' ? 'The CR book photo is not readable' : null,
  };
}

/*
  Builds one application.
    user: the fake user, n: running number for APP-0001, status: application status
    extra: fields that override the normal values (used for the special test cases)
*/
function applicationFor(user, n, status, extra = {}) {
  const code = `APP-${String(n).padStart(4, '0')}`;
  const dob = user.dateOfBirth ?? new Date(Date.UTC(1990, 0, 1));
  const submittedHoursAgo = extra.submittedHoursAgo ?? 24 * (5 + (n % 40));
  const submittedAt = status === 'draft' ? null : new Date(now - submittedHoursAgo * HOUR);
  const createdAt = new Date((submittedAt?.getTime() ?? now) - 2 * DAY);
  const decided = ['approved', 'rejected', 'suspended'].includes(status);

  return {
    code,
    userId: user._id,
    status,
    submittedAt,
    resubmissionCount: extra.resubmissionCount ?? 0,
    fullName: user.name,
    nicNumber: extra.nicNumber ?? makeNic(dob, user.gender, 4000 + n * 37, n % 2 ? 'old' : 'new'),
    dateOfBirth: extra.dateOfBirth ?? dob,
    licenceNumber: extra.licenceNumber ?? `B${String(1000000 + n * 7351).slice(-7)}`,
    licenceExpiresAt: extra.licenceExpiresAt ?? new Date(now + (400 + n * 20) * DAY),
    documents: docsFor(code, extra.docTypes ?? DRIVER_DOC_TYPES, createdAt),
    decidedAt: decided ? new Date((submittedAt?.getTime() ?? now) + 20 * HOUR) : null,
    rejectionTemplate: status === 'rejected' ? 'document_unreadable' : null,
    rejectionReason: status === 'rejected' ? 'The back of your licence is blurred. Please upload a clear photo.' : null,
    allowResubmission: extra.allowResubmission ?? true,
    createdAt,
    updatedAt: createdAt,
  };
}

async function main() {
  if (!process.env.MONGO_URL) throw new Error('MONGO_URL is not set in backend/.env');

  await mongoose.connect(process.env.MONGO_URL, {
    serverSelectionTimeoutMS: 8000,
    autoIndex: false,
    autoCreate: false,
  });

  const dbName = mongoose.connection.name;
  if (!dbName.endsWith('_dev')) {
    throw new Error(`Refusing to seed "${dbName}". Only databases ending with "_dev" may be seeded.`);
  }

  // Only the fake users from seed:users. Real-looking emails are never touched.
  const users = await User.find({ email: /@example\.com$/ }).sort({ email: 1 }).lean();
  if (users.length < 20) throw new Error('Run "npm run seed:users" first (needs the fake users).');

  const drivers = users.filter((u) => u.role === 'driver');
  const passengers = users.filter((u) => u.role === 'passenger');
  const ids = users.map((u) => u._id);

  await DriverApplication.createIndexes();
  await Vehicle.createIndexes();

  // Remove only the earlier fake data of these fake users
  await DriverApplication.deleteMany({ userId: { $in: ids } });
  await Vehicle.deleteMany({ userId: { $in: ids } });

  const apps = [];
  let n = 1;

  // 1) Approved drivers, with licences in every expiry state for P08
  const LICENCE_DAYS = [-15, -3, 5, 12, 25, 200, 400, 600]; // negative = already expired
  drivers.forEach((u, i) => {
    const status = i === 0 ? 'suspended' : 'approved';
    apps.push(applicationFor(u, n++, status, { licenceExpiresAt: new Date(now + pick(LICENCE_DAYS, i) * DAY) }));
  });

  // 2) Passengers who applied. Each row: status and the special case it tests.
  const DOB_UNDER_18 = new Date(Date.UTC(new Date().getUTCFullYear() - 17, 5, 15));
  const plan = [
    ['submitted', { submittedHoursAgo: 2 }],
    ['submitted', { submittedHoursAgo: 10, nicNumber: '12345V' }],               // bad NIC format
    ['submitted', { submittedHoursAgo: 30, nicNumber: '199012345678' }],         // NIC birth day does not match DOB
    ['submitted', { submittedHoursAgo: 50, dateOfBirth: DOB_UNDER_18,
      nicNumber: makeNic(DOB_UNDER_18, 'male', 777, 'new') }],                     // under 18
    ['submitted', { submittedHoursAgo: 72, licenceExpiresAt: new Date(now - 10 * DAY) }], // expired licence
    ['submitted', { submittedHoursAgo: 100, docTypes: DRIVER_DOC_TYPES.slice(0, 5) }],    // one photo missing
    ['submitted', { submittedHoursAgo: 20, resubmissionCount: 1 }],              // sent again after rejection
    ['under_review', { submittedHoursAgo: 40 }],
    ['under_review', { submittedHoursAgo: 60 }],
    ['rejected', { submittedHoursAgo: 200 }],
    ['rejected', { submittedHoursAgo: 300, allowResubmission: false }],
    ['draft', { docTypes: DRIVER_DOC_TYPES.slice(0, 3) }],
  ];
  plan.forEach(([status, extra], i) => {
    if (passengers[i]) apps.push(applicationFor(passengers[i], n++, status, extra));
  });

  // Duplicate NIC: the last submitted application copies the first approved driver's NIC
  const firstApproved = apps.find((a) => a.status === 'approved');
  const resubmitted = apps.find((a) => a.resubmissionCount === 1);
  if (firstApproved && resubmitted) resubmitted.nicNumber = firstApproved.nicNumber;

  const savedApps = await DriverApplication.insertMany(apps, { timestamps: false });

  // 3) Vehicles: one per application, status follows the application
  const userById = new Map(users.map((u) => [String(u._id), u]));
  const vehicles = savedApps.map((app, i) => {
    const status = { approved: 'approved', suspended: 'approved', rejected: 'rejected' }[app.status] ?? 'pending';
    return vehicleFor(userById.get(String(app.userId)), app, i, status);
  });

  // An approved driver adds a second car, waiting for approval (P09)
  const approvedApp = savedApps.find((a) => a.status === 'approved');
  if (approvedApp) vehicles.push(vehicleFor(userById.get(String(approvedApp.userId)), approvedApp, 50, 'pending'));

  // Duplicate plate: the last pending vehicle uses an approved vehicle's plate (P09 warning)
  const approvedVehicle = vehicles.find((v) => v.status === 'approved');
  const pendingVehicles = vehicles.filter((v) => v.status === 'pending');
  if (approvedVehicle && pendingVehicles.length) {
    pendingVehicles[pendingVehicles.length - 1].plateNumber = approvedVehicle.plateNumber;
  }

  await Vehicle.insertMany(vehicles);

  const count = (s) => savedApps.filter((a) => a.status === s).length;
  console.log(
    `[seed] ${savedApps.length} fake applications in "${dbName}" ` +
      `(approved ${count('approved')}, submitted ${count('submitted')}, under review ${count('under_review')}, ` +
      `rejected ${count('rejected')}, draft ${count('draft')}, suspended ${count('suspended')}); ` +
      `${vehicles.length} vehicles`
  );
}

main()
  .catch((err) => {
    console.error('[seed] Failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
