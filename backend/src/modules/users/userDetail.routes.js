/*
  USERS MODULE: DETAIL ROUTES (P05 User detail)

    GET  /admin/users/:id          one user, contact details masked          (users:view)
    POST /admin/users/:id/reveal   show full email / mobile / date of birth  (users:full, audited)
    GET  /admin/users/:id/notes    internal notes, newest first              (users:view)
    POST /admin/users/:id/notes    add an internal note                      (users:full)

  This router is mounted inside users.routes.js, so the paths above are relative to /admin/users.

  Who may do what (team permission matrix, core/permissions.js):
    view    Super Admin, Operations, Safety      (Analyst: 403)
    full    Super Admin, Operations only         (so Safety can see a user but not reveal or add notes)
*/

import express from 'express';
import mongoose from 'mongoose';
import { requirePermission } from '../../core/permissions.js';
import { httpError } from '../../core/httpError.js';
import { revealFields } from '../../core/reveal.js';          // the ONLY way to show masked data
import { User, USER_PUBLIC_FIELDS } from './users.model.js';
import { UserNote } from './userNote.model.js';
import { isSuspendedNow, toListItem } from './users.mapper.js'; // same masked shape as the list

const router = express.Router();

// Fields a user account has that may be revealed. NIC, licence number and address belong to the
// DRIVER record and will be revealed from the driver pages (P07, P08), not here.
const USER_REVEALABLE = ['email', 'mobile', 'dateOfBirth'];
const NOTE_MAX = 1000;   // characters per note (same limit as the model)
const NOTES_PAGE = 50;   // notes returned per request

/*
  loadUser: finds one user by id, or answers 404.

  "fields" says exactly which fields to load. By default the safe list; the reveal route asks
  for only the contact fields it needs. Secret fields (password hash, OTP codes) are never loaded.

  An id that isn't a valid MongoDB id (e.g. "abc") gets the same 404 as a missing user, instead
  of a confusing 500 error, and without saying whether the id format was the problem.
*/
export async function loadUser(id, fields = USER_PUBLIC_FIELDS) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, 'NOT_FOUND', 'User not found');
  const user = await User.findById(id).select(fields).lean();
  if (!user) throw httpError(404, 'NOT_FOUND', 'User not found');
  return user;
}

/*
  toDetail: the user as the P05 page receives it.
  Starts from the list item (email and mobile already masked) and adds detail-only fields.
  PRIVACY: date of birth is personal data, so it is masked too. Its real value is only shown
  through POST /reveal, which records who looked and why.
*/
export function toDetail(u, now = Date.now()) {
  return {
    ...toListItem(u, now),
    dateOfBirth: u.dateOfBirth ? '**/**/****' : null, // masked; null = not on file
    // Only while the suspension is in force (an ended temporary suspension shows no reason)
    suspensionReason: isSuspendedNow(u, now) ? u.suspensionReason ?? null : null,
    updatedAt: u.updatedAt ?? null,
  };
}

// Turns one note from the database into what the page receives
const toNote = (n) => ({
  id: String(n._id),
  text: n.text,
  author: { id: n.authorId, name: n.authorName ?? null, role: n.authorRole ?? null },
  createdAt: n.createdAt,
});

// ------------------------------------------------------------------ GET /admin/users/:id
router.get('/:id', requirePermission('users', 'view'), async (req, res, next) => {
  try {
    const user = await loadUser(req.params.id);
    res.json({ data: toDetail(user) });
  } catch (err) {
    next(err);
  }
});

/*
  ------------------------------------------------------------------ POST /admin/users/:id/reveal
  Body: { "fields": ["email", "mobile"], "reason": "Calling about complaint #123" }

  revealFields (the team's shared helper) does the important checks, in this order:
    1. the admin's role has users:full,
    2. a written reason of at least 5 characters,
    3. writes "user.reveal_contact" to the audit log FIRST (which fields, never the values),
       and refuses to reveal if the audit entry can't be saved,
    4. returns only the requested fields.
  The full values are sent once, in this answer. They are never stored anywhere else.
*/
router.post('/:id/reveal', requirePermission('users', 'full'), async (req, res, next) => {
  try {
    const fields = req.body?.fields;

    // Refuse fields that a user account doesn't have (NIC etc. are on the driver record)
    if (Array.isArray(fields)) {
      const notHere = fields.filter((f) => !USER_REVEALABLE.includes(f));
      if (notHere.length) {
        throw httpError(400, 'VALIDATION_ERROR', `These can't be revealed for a user account: ${notHere.join(', ')}. Allowed: ${USER_REVEALABLE.join(', ')}`);
      }
    }

    // Load ONLY the contact fields (not the whole record)
    const user = await loadUser(req.params.id, USER_REVEALABLE.join(' '));
    // Send the date of birth as YYYY-MM-DD instead of a full timestamp
    const record = {
      ...user,
      dateOfBirth: user.dateOfBirth ? new Date(user.dateOfBirth).toISOString().slice(0, 10) : null,
    };

    const values = await revealFields({
      req,
      area: 'users',
      level: 'full',
      targetType: 'user',
      targetId: String(user._id),
      record,
      fields,
      reason: req.body?.reason,
      action: 'user.reveal_contact',
    });

    // PRIVACY: tell browsers and proxies not to keep a copy of this answer
    res.set('Cache-Control', 'no-store');
    res.json({ data: values });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------------ GET /admin/users/:id/notes
router.get('/:id/notes', requirePermission('users', 'view'), async (req, res, next) => {
  try {
    const user = await loadUser(req.params.id, '_id'); // only checks the user exists
    const notes = await UserNote.find({ userId: user._id })
      .sort({ createdAt: -1, _id: -1 }) // newest first; _id keeps the order stable
      .limit(NOTES_PAGE)
      .lean();
    res.json({ data: notes.map(toNote), meta: { limit: NOTES_PAGE } });
  } catch (err) {
    next(err);
  }
});

/*
  ------------------------------------------------------------------ POST /admin/users/:id/notes
  Body: { "text": "Called the user about the 12 Nov complaint" }
  Answers 201 Created with the new note. The author comes from the signed-in admin, never from
  the request body, so nobody can write a note in someone else's name.
*/
router.post('/:id/notes', requirePermission('users', 'full'), async (req, res, next) => {
  try {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) throw httpError(400, 'VALIDATION_ERROR', 'Note text is required');
    if (text.length > NOTE_MAX) throw httpError(400, 'VALIDATION_ERROR', `A note can be at most ${NOTE_MAX} characters`);

    const user = await loadUser(req.params.id, '_id');
    const note = await UserNote.create({
      userId: user._id,
      text,
      authorId: req.user.id,
      authorName: req.user.name,
      authorRole: req.user.role,
    });
    res.status(201).json({ data: toNote(note) });
  } catch (err) {
    next(err);
  }
});

export default router;