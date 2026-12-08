"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.supabaseAdmin = void 0;
const supabase_js_1 = require("@supabase/supabase-js");
function requireEnv(value, name) {
    if (value === undefined || value.length === 0) {
        throw new Error(`Missing environment variable: ${name}`);
    }
    return value;
}
const supabaseUrl = requireEnv(process.env.SUPABASE_URL, 'SUPABASE_URL');
const supabaseSecretKey = requireEnv(process.env.SUPABASE_SECRET_KEY, 'SUPABASE_SECRET_KEY');
exports.supabaseAdmin = (0, supabase_js_1.createClient)(supabaseUrl, supabaseSecretKey, {
    auth: {
        autoRefreshToken: false,
        persistSession: false,
    },
});
