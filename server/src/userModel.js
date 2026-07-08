/**
 * User model – Mongoose schema with bcrypt password hashing.
 *
 * Stores users in MongoDB for authentication.
 * Passwords are automatically hashed before saving.
 */

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const SALT_ROUNDS = 10;

// ── Schema ─────────────────────────────────────────────────────────────
const userSchema = new mongoose.Schema(
    {
        username: { type: String, required: true, unique: true, trim: true },
        password: { type: String, required: true },
        role: { type: String, default: 'admin' },
    },
    { timestamps: true }
);

// ── Pre-save hook: hash password ───────────────────────────────────────
userSchema.pre('save', async function () {
    if (!this.isModified('password')) return;
    this.password = await bcrypt.hash(this.password, SALT_ROUNDS);
});

// ── Instance method: compare password ──────────────────────────────────
userSchema.methods.comparePassword = async function (candidatePassword) {
    return bcrypt.compare(candidatePassword, this.password);
};

const User = mongoose.model('User', userSchema);
module.exports = { User };
