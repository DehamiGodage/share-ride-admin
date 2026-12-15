import mongoose from 'mongoose';

// An alert opens when a health check starts failing and closes by itself when it passes again.
const alertSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },           // for example "service:identity-service"
    service: String,
    severity: { type: String, enum: ['warning', 'critical'], default: 'warning' },
    message: String,
    open: { type: Boolean, default: true },
    firstSeenAt: { type: Date, default: Date.now },
    lastSeenAt: Date,
    resolvedAt: Date,
    acknowledgedAt: Date,
    acknowledgedBy: { id: String, name: String },
  },
  { collection: 'system_alerts' }
);
// Only ONE open alert per key (a second open one would be a duplicate)
alertSchema.index({ key: 1 }, { unique: true, partialFilterExpression: { open: true } });
// MongoDB deletes resolved alerts 30 days after they were resolved
alertSchema.index({ resolvedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

// Small named settings. Right now one: "maintenance".
const settingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    value: mongoose.Schema.Types.Mixed,
    updatedBy: { id: String, name: String },
  },
  { collection: 'system_settings', timestamps: true }
);

export const SystemAlert = mongoose.models.SystemAlert || mongoose.model('SystemAlert', alertSchema);
export const SystemSetting = mongoose.models.SystemSetting || mongoose.model('SystemSetting', settingSchema);
