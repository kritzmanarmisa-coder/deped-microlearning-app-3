import { requireSupabase } from '../lib/supabase';

export type AdminProfileRecord = {
  displayName: string;
  school: string;
  roleTitle: string;
  department: string;
  profileImageUri?: string;
};

export type SchoolYearRecord = {
  beginningYear: number;
  endingYear: number;
};

export type StudentRecordDb = {
  id: string;
  studentCode?: string;
  fullName: string;
  section?: string;
  email?: string;
  createdAt: string;
  updatedAt: string;
};

export type ClassRecordDb = {
  id: string;
  schoolYearKey: string;
  section: string;
  interventionId: string;
  interventionTopic: string;
  joinToken: string;
  studentIds: string[];
  createdAt: string;
  updatedAt: string;
};

let currentOwnerProfileId: string | undefined;

export function setAdminDataOwner(profileId?: string) {
  currentOwnerProfileId = profileId;
}

function ownerId() {
  if (!currentOwnerProfileId) {
    throw new Error('Admin profile was not loaded. Please sign in again with Google.');
  }
  return currentOwnerProfileId;
}

function toProfile(row: any, fallbackName: string): AdminProfileRecord {
  return {
    displayName: row.display_name || fallbackName,
    school: row.school || 'Editable soon',
    roleTitle: row.role_title || 'Admin / Teacher',
    department: row.department || 'Editable soon',
    profileImageUri: row.profile_image_url || undefined,
  };
}

export async function getAdminProfile(fallbackName: string): Promise<AdminProfileRecord> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('profiles')
    .select('display_name, school, role_title, department, profile_image_url')
    .eq('id', ownerId())
    .single();

  if (error) {
    throw new Error(error.message || 'Unable to load admin profile.');
  }

  return toProfile(data, fallbackName);
}

async function uploadProfileImageIfNeeded(profile: AdminProfileRecord): Promise<string | undefined> {
  if (!profile.profileImageUri || profile.profileImageUri.startsWith('http')) {
    return profile.profileImageUri;
  }

  const client = requireSupabase();
  const response = await fetch(profile.profileImageUri);
  const blob = await response.blob();
  const extension = blob.type?.split('/')[1] || 'jpg';
  const filePath = `${ownerId()}/${Date.now()}.${extension}`;
  const { error } = await client.storage.from('profile-images').upload(filePath, blob, {
    contentType: blob.type || 'image/jpeg',
    upsert: true,
  });

  if (error) {
    throw new Error(error.message || 'Unable to upload profile picture.');
  }

  const { data } = client.storage.from('profile-images').getPublicUrl(filePath);
  return data.publicUrl;
}

export async function saveAdminProfile(profile: AdminProfileRecord): Promise<AdminProfileRecord> {
  const client = requireSupabase();
  const imageUrl = await uploadProfileImageIfNeeded(profile);
  const { data, error } = await client
    .from('profiles')
    .update({
      display_name: profile.displayName,
      school: profile.school,
      role_title: profile.roleTitle,
      department: profile.department,
      profile_image_url: imageUrl ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', ownerId())
    .select('display_name, school, role_title, department, profile_image_url')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to save admin profile.');
  }

  return toProfile(data, profile.displayName);
}

export async function getSchoolYear(defaultYear: SchoolYearRecord): Promise<SchoolYearRecord> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('admin_settings')
    .select('school_year_beginning, school_year_ending')
    .eq('owner_profile_id', ownerId())
    .maybeSingle();

  if (error) {
    throw new Error(error.message || 'Unable to load school year.');
  }

  return data
    ? { beginningYear: data.school_year_beginning, endingYear: data.school_year_ending }
    : defaultYear;
}

export async function saveSchoolYear(schoolYear: SchoolYearRecord): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('admin_settings').upsert({
    owner_profile_id: ownerId(),
    school_year_beginning: schoolYear.beginningYear,
    school_year_ending: schoolYear.endingYear,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'owner_profile_id' });

  if (error) {
    throw new Error(error.message || 'Unable to save school year.');
  }
}

function toStudent(row: any): StudentRecordDb {
  return {
    id: row.id,
    studentCode: row.student_code || undefined,
    fullName: row.full_name,
    section: row.section || undefined,
    email: row.email || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getStudentRecords(): Promise<StudentRecordDb[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('student_records')
    .select('id, student_code, full_name, section, email, created_at, updated_at')
    .eq('owner_profile_id', ownerId())
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Unable to load students.');
  }

  return (data ?? []).map(toStudent);
}

export async function createStudentRecord(input: Omit<StudentRecordDb, 'id' | 'createdAt' | 'updatedAt'>): Promise<StudentRecordDb> {
  const client = requireSupabase();
  const normalizedEmail = input.email?.trim().toLowerCase() || null;

  if (!normalizedEmail) {
    throw new Error('A Gmail address is required.');
  }

  const { data: existing, error: lookupError } = await client
    .from('student_records')
    .select('id, student_code, full_name, section, email, created_at, updated_at')
    .eq('owner_profile_id', ownerId())
    .ilike('email', normalizedEmail)
    .limit(1)
    .maybeSingle();

  if (lookupError) {
    throw new Error(lookupError.message || 'Unable to check the student Gmail address.');
  }

  const payload = {
    owner_profile_id: ownerId(),
    student_code: null,
    full_name: input.fullName,
    section: input.section || null,
    email: normalizedEmail,
    updated_at: new Date().toISOString(),
  };

  const query = existing
    ? client.from('student_records').update(payload).eq('id', existing.id)
    : client.from('student_records').insert(payload);

  const { data, error } = await query
    .select('id, student_code, full_name, section, email, created_at, updated_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to add student.');
  }

  return toStudent(data);
}

export async function deleteStudentRecord(studentId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('student_records').delete().eq('id', studentId);
  if (error) {
    throw new Error(error.message || 'Unable to delete student.');
  }
}

function toClass(row: any): ClassRecordDb {
  return {
    id: row.id,
    schoolYearKey: row.school_year_key,
    section: row.section,
    interventionId: row.intervention_id,
    interventionTopic: row.intervention_topic,
    joinToken: row.join_token,
    studentIds: (row.class_students ?? []).map((item: any) => item.student_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getClassRecords(): Promise<ClassRecordDb[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('class_records')
    .select('id, school_year_key, section, intervention_id, intervention_topic, join_token, created_at, updated_at, class_students(student_id)')
    .eq('owner_profile_id', ownerId())
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Unable to load classes.');
  }

  return (data ?? []).map(toClass);
}

export async function saveClassRecord(input: {
  id?: string;
  schoolYearKey: string;
  section: string;
  interventionId: string;
  interventionTopic: string;
  studentIds: string[];
}): Promise<ClassRecordDb> {
  const client = requireSupabase();
  const classPayload = {
    owner_profile_id: ownerId(),
    school_year_key: input.schoolYearKey,
    section: input.section,
    intervention_id: input.interventionId,
    intervention_topic: input.interventionTopic,
    updated_at: new Date().toISOString(),
  };

  const query = input.id
    ? client.from('class_records').update(classPayload).eq('id', input.id)
    : client.from('class_records').insert(classPayload);

  const { data, error } = await query
    .select('id, school_year_key, section, intervention_id, intervention_topic, join_token, created_at, updated_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to save class.');
  }

  await client.from('class_students').delete().eq('class_id', data.id);
  if (input.studentIds.length > 0) {
    const { error: studentError } = await client.from('class_students').insert(
      input.studentIds.map((studentId) => ({ class_id: data.id, student_id: studentId })),
    );
    if (studentError) {
      throw new Error(studentError.message || 'Unable to save selected students.');
    }
  }

  return {
    id: data.id,
    schoolYearKey: data.school_year_key,
    section: data.section,
    interventionId: data.intervention_id,
    interventionTopic: data.intervention_topic,
    joinToken: data.join_token,
    studentIds: input.studentIds,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function deleteClassRecord(classId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('class_records').delete().eq('id', classId);
  if (error) {
    throw new Error(error.message || 'Unable to delete class.');
  }
}
