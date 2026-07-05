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

function parseAuthTokensFromUrl(url: string) {
  const hash = url.includes('#') ? url.split('#')[1] : '';
  const query = url.includes('?') ? url.split('?')[1].split('#')[0] : '';
  const params = new URLSearchParams(`${query}${query && hash ? '&' : ''}${hash}`);
  return {
    access_token: params.get('access_token'),
    refresh_token: params.get('refresh_token'),
  };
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

export async function signInWithGoogle(role: UserRole): Promise<Session> {
  if (!isSupabaseConfigured) {
    throw new Error('Google sign-in needs Supabase configuration first. Set up your .env file and enable Google OAuth in Supabase.');
  }

  const client = requireSupabase();
  const redirectTo = Linking.createURL('auth/callback');
  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: true,
    },
  });

  if (error || !data.url) {
    throw new Error(error?.message || 'Unable to start Google sign-in.');
  }

  await AsyncStorage.setItem(PENDING_GOOGLE_ROLE_KEY, role);

  if (Platform.OS === 'web') {
    window.location.href = data.url;
    throw new Error('Redirecting to Google sign-in...');
  }

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);

  if (result.type !== 'success' || !result.url) {
    throw new Error('Google sign-in was cancelled.');
  }

  const tokens = parseAuthTokensFromUrl(result.url);
  if (tokens.access_token && tokens.refresh_token) {
    const { error: sessionError } = await client.auth.setSession({
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
    });

    if (sessionError) {
      throw new Error(sessionError.message || 'Unable to save Google session.');
    }
  }

  const session = await ensureProfileForUser(role);
  await AsyncStorage.removeItem(PENDING_GOOGLE_ROLE_KEY);
  return session;
}

export async function completeWebOAuthSession(role: UserRole): Promise<Session | null> {
  if (!isSupabaseConfigured || !supabase) {
    return null;
  }

  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    return null;
  }

  return ensureProfileForUser(role);
}

export async function getCurrentSupabaseSession(): Promise<Session | null> {
  if (!isSupabaseConfigured || !supabase) {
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

  const pendingRole = ((await AsyncStorage.getItem(PENDING_GOOGLE_ROLE_KEY)) || 'student') as UserRole;
  const createdSession = await ensureProfileForUser(pendingRole);
  await AsyncStorage.removeItem(PENDING_GOOGLE_ROLE_KEY);
  return createdSession;
}

export async function signOutCurrentUser(): Promise<void> {
  if (isSupabaseConfigured && supabase) {
    await supabase.auth.signOut();
  }
}
