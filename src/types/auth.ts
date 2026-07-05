export type UserRole = 'student' | 'admin';
export type SessionSource = 'supabase';

export type StudentSession = {
  role: 'student';
  profileId?: string;
  authUserId?: string;
  email: string;
  studentCode?: string;
  displayName: string;
  section?: string;
  loggedInAt: string;
  source: SessionSource;
};

export type AdminSession = {
  role: 'admin';
  profileId?: string;
  authUserId?: string;
  email: string;
  displayName: string;
  loggedInAt: string;
  source: SessionSource;
};

export type Session = StudentSession | AdminSession;
