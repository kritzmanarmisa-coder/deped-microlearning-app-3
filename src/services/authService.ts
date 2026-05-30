import { demoAdmin } from '../data/demoCredentials';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { AdminSession, StudentSession } from '../types/auth';
import { timestampNow } from '../utils/validation';

type StudentLoginInput = {
  studentCode: string;
  displayName: string;
  section: string;
};

type AdminLoginInput = {
  email: string;
  password: string;
};

type StudentLoginRpcResponse = {
  profile_id: string;
  student_code: string;
  display_name: string;
  section: string;
  logged_in_at: string;
};

type AdminProfile = {
  id: string;
  display_name: string | null;
  role: string;
};

export async function signInStudent(input: StudentLoginInput): Promise<StudentSession> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      role: 'student',
      studentCode: input.studentCode,
      displayName: input.displayName,
      section: input.section,
      loggedInAt: timestampNow(),
      source: 'local-demo',
    };
  }

  const { data, error } = await supabase.rpc('student_login', {
    p_student_code: input.studentCode,
    p_display_name: input.displayName,
    p_section: input.section,
  });

  if (error) {
    throw new Error(error.message || 'Unable to sign in student.');
  }

  const row = Array.isArray(data) ? (data[0] as StudentLoginRpcResponse | undefined) : undefined;

  if (!row) {
    throw new Error('Student login did not return a profile. Please check the Supabase SQL setup.');
  }

  return {
    role: 'student',
    profileId: row.profile_id,
    studentCode: row.student_code,
    displayName: row.display_name,
    section: row.section,
    loggedInAt: row.logged_in_at,
    source: 'supabase',
  };
}

export async function signInAdmin(input: AdminLoginInput): Promise<AdminSession> {
  if (!isSupabaseConfigured || !supabase) {
    if (input.email !== demoAdmin.email || input.password !== demoAdmin.password) {
      throw new Error('Invalid demo admin credentials.');
    }

    return {
      role: 'admin',
      email: input.email,
      displayName: demoAdmin.displayName,
      loggedInAt: timestampNow(),
      source: 'local-demo',
    };
  }

  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: input.email,
    password: input.password,
  });

  if (authError) {
    throw new Error(authError.message || 'Unable to sign in admin.');
  }

  const user = authData.user;

  if (!user) {
    throw new Error('No Supabase user was returned.');
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, display_name, role')
    .eq('auth_user_id', user.id)
    .eq('role', 'admin')
    .maybeSingle<AdminProfile>();

  if (profileError) {
    throw new Error(profileError.message || 'Unable to load admin profile.');
  }

  if (!profile) {
    await supabase.auth.signOut();
    throw new Error('This account is not registered as an admin in the profiles table.');
  }

  await supabase.from('activity_logs').insert({
    profile_id: profile.id,
    event_type: 'admin_login',
    event_value: input.email,
    metadata: {
      source: 'expo_app',
      auth_user_id: user.id,
    },
  });

  return {
    role: 'admin',
    profileId: profile.id,
    authUserId: user.id,
    email: user.email ?? input.email,
    displayName: profile.display_name || user.user_metadata?.display_name || 'Admin',
    loggedInAt: timestampNow(),
    source: 'supabase',
  };
}

export async function signOutCurrentUser(): Promise<void> {
  if (isSupabaseConfigured && supabase) {
    await supabase.auth.signOut();
  }
}
