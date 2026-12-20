/*
  PUBLIC STATUS (P26)                mounted at /public, NO sign-in needed

    GET /public/status    { data: { maintenance: { enabled, message, returnAt } } }

  The maintenance page and the console's maintenance check read this. It must work when nobody is signed in,
  so it exposes ONLY those three fields (never who turned it on, never any other setting).
  The answer is remembered for 10 seconds so a crowd of open pages cannot hammer the database, and each IP is
  limited to 120 requests a minute.
*/
import express from 'express';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import { SystemSetting } from './system.models.js';
import { httpError } from '../../core/httpError.js';

const router = express.Router();
router.use(rateLimit({
  windowMs: 60000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  handler: (req, res, next) => next(httpError(429, 'RATE_LIMITED', 'Too many requests. Try again in a minute.')),
}));

const OFF = { enabled: false, message: '', returnAt: null };
const KEEP_MS = 10000;
let cache = { at: 0, value: null };
export const clearStatusCache = () => { cache = { at: 0, value: null }; };

async function readMaintenance() {
  if (mongoose.connection.readyState !== 1) return OFF; // no database: say "not in maintenance" rather than fail
  const doc = await SystemSetting.findOne({ key: 'maintenance' }).lean();
  const v = doc?.value || {};
  const returnAt = v.returnAt && !Number.isNaN(new Date(v.returnAt).getTime()) ? new Date(v.returnAt).toISOString() : null;
  return { enabled: v.enabled === true, message: typeof v.message === 'string' ? v.message.slice(0, 500) : '', returnAt };
}

router.get('/status', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const now = Date.now();
  if (!cache.value || now - cache.at > KEEP_MS) {
    let value = OFF;
    try { value = await readMaintenance(); } catch (err) { console.error('[public/status]', err.message); }
    cache = { at: now, value };
  }
  res.json({ data: { maintenance: cache.value } });
});

export default router;