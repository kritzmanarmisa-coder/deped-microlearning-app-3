import { requireSupabase } from '../lib/supabase';
import { Session } from '../types/auth';

export const PRIVACY_CONSENT_VERSION = 'buluhaton-privacy-v1.0';

export async function recordPrivacyConsentOnce(session: Session): Promise<void> {
  if (!session.profileId) {
    throw new Error('Your user profile is unavailable. Please sign in again.');
  }

  const client = requireSupabase();
  const { data: existing, error: lookupError } = await client
    .from('privacy_consents')
    .select('id')
    .eq('profile_id', session.profileId)
    .eq('consent_version', PRIVACY_CONSENT_VERSION)
    .maybeSingle();

  if (lookupError) {
    throw new Error(lookupError.message || 'Unable to verify the data privacy agreement.');
  }

  if (existing) {
    return;
  }

  const { error } = await client.from('privacy_consents').insert({
    profile_id: session.profileId,
    role: session.role,
    consent_version: PRIVACY_CONSENT_VERSION,
    agreed_at: new Date().toISOString(),
  });

  if (error && error.code !== '23505') {
    throw new Error(error.message || 'Unable to save the data privacy agreement.');
  }
}
