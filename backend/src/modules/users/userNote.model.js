import mongoose from 'mongoose';

/*
  INTERNAL NOTES ABOUT A USER (P05, "Notes" panel)

  Admins write short notes about a user, e.g. "Called about the 12 Nov complaint, will monitor".
  Only admins see them; the user never does.

  Notes are a permanent record: there is no edit or delete. A wrong note is corrected by
  adding a new note. The blocks at the bottom stop any code from changing or removing one:
  query-style (UserNote.deleteMany...), document-style (note.deleteOne()) and bulkWrite.

  PRIVACY: the admin page reminds admins not to type private data (NIC numbers, card numbers,
  full phone numbers, health details) into notes, because notes are not masked.
*/
const userNoteSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true }, // which user
    text: { type: String, required: true, trim: true, maxlength: 1000 },
    // Who wrote it (copied in, so the name stays even if the admin account changes later)
    authorId: { type: String, required: true },
    authorName: { type: String },
    authorRole: { type: String },
  },
  {
    timestamps: { createdAt: true, updatedAt: false }, // only "when written"; notes never change
    collection: 'user_notes',
    versionKey: false,
  }
);

// Newest first for one user is the only way notes are read, so index exactly that
userNoteSchema.index({ userId: 1, createdAt: -1 });

// Append-only: refuse every kind of change or delete (same idea as the audit log)
const BLOCKED = new Error('user_notes is append-only: notes cannot be changed or deleted');
['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne',
  'deleteOne', 'deleteMany', 'findOneAndDelete'].forEach((op) => {
  userNoteSchema.pre(op, { document: false, query: true }, function () {
    throw BLOCKED;
  });
});
userNoteSchema.pre('save', function () {
  if (!this.isNew) throw BLOCKED; // saving a NEW note is fine, re-saving an old one is not
});
// Document-style changes on a note that was loaded: note.deleteOne(), note.updateOne(...)
['deleteOne', 'updateOne'].forEach((op) => {
  userNoteSchema.pre(op, { document: true, query: false }, function () {
    throw BLOCKED;
  });
});
// Many changes sent at once: UserNote.bulkWrite([...]) could update or delete notes in one call.
// It is blocked completely; new notes are added one at a time with UserNote.create().
userNoteSchema.pre('bulkWrite', function () {
  throw BLOCKED;
});

const UserNote = mongoose.models.UserNote || mongoose.model('UserNote', userNoteSchema);

export { UserNote };