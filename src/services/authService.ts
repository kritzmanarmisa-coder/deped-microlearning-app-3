import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { isSupabaseConfigured, requireSupabase, supabase } from '../lib/supabase';
import { AdminSession, Session, StudentSession, UserRole } from '../types/auth';
import { timestampNow } from '../utils/validation';

WebBrowser.maybeCompleteAuthSession();

const PENDING_GOOGLE_ROLE_KEY = 'buluhaton-ai-pending-google-role';

type ProfileRow = {
  id: string;
  auth_user_id: string | null;
  email: string | null;
  display_name: string | null;
  role: UserRole;
  student_code: string | null;
  section: string | null;
  profile_image_url?: string | null;
};

function getParamsFromUrl(url: string) {
  const hash = url.includes('#') ? url.split('#')[1] : '';
  const query = url.includes('?') ? url.split('?')[1].split('#')[0] : '';
  return new URLSearchParams(`${query}${query && hash ? '&' : ''}${hash}`);
}

function getUserDisplayName(user: any) {
  return (
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.user_metadata?.display_name ||
    user?.email?.split('@')[0] ||
    'Buluhaton AI User'
  );
}

function getOAuthRedirectUrl() {
  if (Platform.OS === 'web') {
    return window.location.origin +
      '/deped-microlearning-app-3/';
  }

  return Linking.createURL('auth/callback');
}
function cleanWebOAuthUrl() {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.history?.replaceState) {
    window.history.replaceState(
      {},
      document.title,
      window.location.pathname
    );
  }
}

function buildSessionFromProfile(profile: ProfileRow): Session {
  const common = {
    profileId: profile.id,
    authUserId: profile.auth_user_id ?? undefined,
    email: profile.email ?? '',
    displayName: profile.display_name || profile.email || 'Buluhaton AI User',
    loggedInAt: timestampNow(),
    source: 'supabase' as const,
  };

  if (profile.role === 'admin') {
    return {
      ...common,
      role: 'admin',
    } satisfies AdminSession;
  }

  return {
    ...common,
    role: 'student',
    studentCode: profile.student_code ?? undefined,
    section: profile.section ?? undefined,
  } satisfies StudentSession;
}

async function ensureProfileForUser(role: UserRole): Promise<Session> {
  const client = requireSupabase();
  const { data: userData, error: userError } = await client.auth.getUser();

  if (userError || !userData.user) {
    throw new Error(userError?.message || 'No Google account session was returned.');
  }

  const user = userData.user;
  const email = user.email ?? '';
  const displayName = getUserDisplayName(user);

  const { data: existingProfile, error: lookupError } = await client
    .from('profiles')
    .select('id, auth_user_id, email, display_name, role, student_code, section, profile_image_url')
    .eq('auth_user_id', user.id)
    .maybeSingle<ProfileRow>();

  if (lookupError) {
    throw new Error(lookupError.message || 'Unable to load user profile.');
  }

  let profile: ProfileRow | null = existingProfile ?? null;

  if (!profile) {
    const { data: insertedProfile, error: insertError } = await client
      .from('profiles')
      .insert({
        auth_user_id: user.id,
        email,
        display_name: displayName,
        role,
      })
      .select('id, auth_user_id, email, display_name, role, student_code, section, profile_image_url')
      .single<ProfileRow>();

    if (insertError || !insertedProfile) {
      throw new Error(insertError?.message || 'Unable to create user profile.');
    }

    profile = insertedProfile;
  } else if (profile.role !== role) {
    const { data: updatedProfile, error: updateError } = await client
      .from('profiles')
      .update({
        role,
        email,
        display_name: profile.display_name || displayName,
        updated_at: new Date().toISOString(),
      })
      .eq('id', profile.id)
      .select('id, auth_user_id, email, display_name, role, student_code, section, profile_image_url')
      .single<ProfileRow>();

    if (updateError || !updatedProfile) {
      throw new Error(updateError?.message || 'Unable to update user role.');
    }

    profile = updatedProfile;
  } else if (profile.email !== email) {
    await client.from('profiles').update({ email, updated_at: new Date().toISOString() }).eq('id', profile.id);
    profile = { ...profile, email };
  }

  if (!profile) {
    throw new Error('Unable to create or load the user profile.');
  }

  await client.from('activity_logs').insert({
    profile_id: profile.id,
    event_type: `${role}_google_login`,
    event_value: email,
    metadata: { source: 'expo_app', auth_user_id: user.id },
  });

  return buildSessionFromProfile(profile);
}

async function getPendingGoogleRole(fallback: UserRole = 'student'): Promise<UserRole> {
  const savedRole = await AsyncStorage.getItem(PENDING_GOOGLE_ROLE_KEY);
  return savedRole === 'admin' || savedRole === 'student' ? savedRole : fallback;
}

async function completeOAuthUrl(url: string, fallbackRole: UserRole = 'student'): Promise<Session | null> {
  if (!isSupabaseConfigured || !supabase) {
    return null;
  }

  const params = getParamsFromUrl(url);
  const code = params.get('code');
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  const errorDescription = params.get('error_description') || params.get('error');

  if (errorDescription) {
    throw new Error(errorDescription);
  }

  if (!code && !accessToken) {
    return null;
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      throw new Error(error.message || 'Unable to exchange Google login code for a session.');
    }
  } else if (accessToken && refreshToken) {
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) {
      throw new Error(error.message || 'Unable to save Google session.');
    }
  } else {
    return null;
  }

  const role = await getPendingGoogleRole(fallbackRole);
  const session = await ensureProfileForUser(role);
  await AsyncStorage.removeItem(PENDING_GOOGLE_ROLE_KEY);
  cleanWebOAuthUrl();
  return session;
}

export async function signInWithGoogle(role: UserRole): Promise<Session> {
  if (!isSupabaseConfigured) {
    throw new Error('Google sign-in needs Supabase configuration first. Set up your .env file and enable Google OAuth in Supabase.');
  }

  const client = requireSupabase();
  const redirectTo = getOAuthRedirectUrl();
  await AsyncStorage.setItem(PENDING_GOOGLE_ROLE_KEY, role);

  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      queryParams: {
        access_type: 'offline',
        prompt: 'select_account',
      },
    },
  });

  if (error || !data.url) {
    await AsyncStorage.removeItem(PENDING_GOOGLE_ROLE_KEY);
    throw new Error(error?.message || 'Unable to start Google sign-in.');
  }

  if (Platform.OS === 'web') {
    window.location.assign(data.url);
    throw new Error('Redirecting to Google sign-in...');
  }

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);

  if (result.type !== 'success' || !result.url) {
    throw new Error('Google sign-in was cancelled.');
  }

  const session = await completeOAuthUrl(result.url, role);
  if (!session) {
    throw new Error('Google sign-in completed, but no Supabase session was returned.');
  }

  return session;
}

export async function completeOAuthSessionFromUrl(url: string): Promise<Session | null> {
  return completeOAuthUrl(url);
}

export async function getCurrentSupabaseSession(): Promise<Session | null> {
  if (!isSupabaseConfigured || !supabase) {
    return null;
  }

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    return null;
  }

  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    return null;
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, auth_user_id, email, display_name, role, student_code, section, profile_image_url')
    .eq('auth_user_id', data.user.id)
    .maybeSingle<ProfileRow>();

  if (profile) {
    return buildSessionFromProfile(profile);
  }

  const pendingRole = await getPendingGoogleRole('student');
  const createdSession = await ensureProfileForUser(pendingRole);
  await AsyncStorage.removeItem(PENDING_GOOGLE_ROLE_KEY);
  return createdSession;
}

export function onSupabaseAuthSessionChange(callback: (session: Session | null) => void) {
  if (!isSupabaseConfigured || !supabase) {
    return { unsubscribe: () => undefined };
  }

  const { data } = supabase.auth.onAuthStateChange(async (event, authSession) => {
    if (event === 'SIGNED_OUT' || !authSession) {
      callback(null);
      return;
    }

    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') {
      try {
        callback(await getCurrentSupabaseSession());
      } catch {
        // The app also runs an explicit restore on launch. Avoid surfacing transient
        // profile-creation errors here while OAuth redirect handling is completing.
      }
    }
  });

  return { unsubscribe: () => data.subscription.unsubscribe() };
}

export async function signOutCurrentUser(): Promise<void> {
  await AsyncStorage.removeItem(PENDING_GOOGLE_ROLE_KEY);
  if (isSupabaseConfigured && supabase) {
    await supabase.auth.signOut();
  }
}
