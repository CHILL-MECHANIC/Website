import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;;
const SUPABASE_PUBLISHABLE_KEY =  import.meta.env.VITE_SUPABASE_ANON_KEY;

// Sign-in is our phone OTP (api/auth.ts), not Supabase Auth. Its token is signed with the project's
// JWT secret (SUPABASE_JWT_SECRET), so sending it here makes Postgres see the real user and RLS
// (own rows / admin) applies. Signed out, requests fall back to the public key: catalog data only.
// With accessToken set, supabase.auth.* is unavailable by design.
// An expired token would make even public reads fail with 401, so only send a live one.
const liveToken = (): string | null => {
  const token = localStorage.getItem('auth_token');
  try {
    const { exp } = JSON.parse(atob(token!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return exp * 1000 > Date.now() ? token : null;
  } catch {
    return null; // no token, or not a JWT: use the public key
  }
};

// Off until SUPABASE_JWT_SECRET (Vercel and .env.local) is the project's legacy JWT secret. Before
// that, Supabase rejects our tokens with 401 PGRST301 and every read fails (the admin bookings list
// goes empty). Check with `node scripts/check-rls.mjs` ("token PASS"), then set VITE_SEND_USER_TOKEN=true.
const sendUserToken = import.meta.env.VITE_SEND_USER_TOKEN === 'true';

export const supabase = createClient<Database>(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  sendUserToken ? { accessToken: async () => liveToken() } : undefined,
);
