/** Supabase generated types — replace with `supabase gen types typescript` output. */
export type Plan = 'free' | 'team' | 'enterprise';

export interface Database {
  public: {
    Tables: {
      licenses: {
        Row: LicenseRow;
        Insert: Omit<LicenseRow, 'id' | 'created_at'>;
        Update: Partial<Omit<LicenseRow, 'id' | 'created_at'>>;
      };
      waitlist: {
        Row: WaitlistRow;
        Insert: Omit<WaitlistRow, 'id' | 'created_at'>;
        Update: Partial<Omit<WaitlistRow, 'id' | 'created_at'>>;
      };
    };
  };
}

export interface LicenseRow {
  id: string;
  created_at: string;
  api_key: string;          // al_live_<32hex> — stored hashed (SHA-256 hex)
  plan: Plan;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  email: string;
  active: boolean;
  expires_at: string | null; // ISO-8601, null = perpetual
}

export interface WaitlistRow {
  id: string;
  created_at: string;
  email: string;
  name: string | null;
  company: string | null;
  plan: Plan;
}
