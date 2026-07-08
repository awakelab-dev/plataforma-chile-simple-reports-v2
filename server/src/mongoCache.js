/**
 * MongoDB cache layer using Mongoose.
 *
 * Stores computed Moodle statistics in MongoDB so the dashboard
 * loads instantly.  A manual "refresh" re-fetches from the Moodle
 * API and overwrites the cached documents.
 */

const mongoose = require('mongoose');

// ── Schema ─────────────────────────────────────────────────────────────
const statsCacheSchema = new mongoose.Schema(
    {
        key: { type: String, required: true, unique: true }, // "global" | "courses"
        data: { type: mongoose.Schema.Types.Mixed, required: true },
    },
    { timestamps: true } // adds createdAt & updatedAt automatically
);

const StatsCache = mongoose.model('StatsCache', statsCacheSchema);

// ── Helpers ────────────────────────────────────────────────────────────

const DEFAULT_MONGO_URI = 'mongodb://localhost:27017/';
const DEFAULT_MONGO_DB_NAME = 'moodle_cache';

/**
 * Mask sensitive credentials before logging a Mongo URI.
 */
function maskMongoUri(uri) {
    try {
        const parsed = new URL(uri);
        if (parsed.password) parsed.password = '***';
        return parsed.toString();
    } catch {
        return uri.replace(/\/\/([^@]+)@/, '//***@');
    }
}

/**
 * Build a Mongo URI that works when MONGO_URI doesn't include a DB name.
 * Supports:
 * - MONGO_URI (host/credentials)
 * - MONGO_DB_NAME (default DB path if missing)
 * - MONGO_AUTH_SOURCE (optional auth DB, e.g. "admin")
 */
function resolveMongoUri() {
    const rawUri = (process.env.MONGO_URI || DEFAULT_MONGO_URI).trim();
    const dbName = (process.env.MONGO_DB_NAME || DEFAULT_MONGO_DB_NAME).trim();
    const authSource = (process.env.MONGO_AUTH_SOURCE || '').trim();

    try {
        const parsed = new URL(rawUri);

        if (!parsed.pathname || parsed.pathname === '/') {
            parsed.pathname = `/${dbName}`;
        }

        if (authSource && !parsed.searchParams.get('authSource')) {
            parsed.searchParams.set('authSource', authSource);
        }

        return parsed.toString();
    } catch {
        // Fallback for unusual URI forms.
        let uri = rawUri;

        if (dbName && /^mongodb(\+srv)?:\/\/[^/]+\/?$/.test(uri)) {
            uri = uri.endsWith('/') ? `${uri}${dbName}` : `${uri}/${dbName}`;
        }

        if (authSource && !/[?&]authSource=/.test(uri)) {
            uri += `${uri.includes('?') ? '&' : '?'}authSource=${encodeURIComponent(authSource)}`;
        }

        return uri;
    }
}

/**
 * Connect to MongoDB.  Call once at server startup.
 */
async function connectMongo() {
    const uri = resolveMongoUri();
    try {
        await mongoose.connect(uri, {
            serverSelectionTimeoutMS: 10000,
        });
        console.log('✅  MongoDB connected →', maskMongoUri(uri));
        return true;
    } catch (err) {
        console.error('❌  MongoDB connection error:', err.message);
        console.warn('⚠️  MongoDB URI used:', maskMongoUri(uri));
        // Don't crash the server – return false so caller can continue safely.
        return false;
    }
}

/**
 * Retrieve cached stats by key ("global" or "courses").
 * Returns null if nothing is cached yet.
 */
async function getCachedStats(key) {
    const doc = await StatsCache.findOne({ key });
    return doc; // { key, data, updatedAt, … } or null
}

/**
 * Save / update cached stats for the given key.
 */
async function setCachedStats(key, data) {
    return StatsCache.findOneAndUpdate(
        { key },
        { key, data },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );
}

module.exports = { connectMongo, getCachedStats, setCachedStats };
