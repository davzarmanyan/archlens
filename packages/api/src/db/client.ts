import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env';
import type { Database } from './schema';

/** Singleton Supabase client using the service-role key (server-side only). */
export const db = createClient<Database>(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false },
});
