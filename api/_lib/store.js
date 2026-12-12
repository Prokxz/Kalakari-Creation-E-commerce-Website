const { createJsonStore } = require("./store-json");
const { createSupabaseStore } = require("./store-supabase");

let cached;

/**
 * Picks the data store from the environment:
 * - DATA_BACKEND=supabase, or SUPABASE_URL set → Supabase (required on Vercel and in production)
 * - otherwise → the local JSON testing store
 */
function getStore() {
  if (cached) return cached;
  const useSupabase = process.env.DATA_BACKEND === "supabase" || (process.env.DATA_BACKEND !== "json" && process.env.SUPABASE_URL);
  cached = useSupabase
    ? createSupabaseStore({
        url: process.env.SUPABASE_URL,
        serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        anonKey: process.env.SUPABASE_ANON_KEY,
        siteUrl: process.env.SITE_URL,
      })
    : createJsonStore();
  return cached;
}

function resetStore() {
  cached = undefined;
}

module.exports = { getStore, resetStore };
