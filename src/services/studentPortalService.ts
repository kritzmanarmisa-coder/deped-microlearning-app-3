import { requireSupabase } from '../lib/supabase';
import { StudentSession } from '../types/auth';

export type StudentProfile = {
  profileId: string;
  email: string;
  displayName: string;
  school: string;
  studentCode: string;
  section: string;
  profileImageUri?: string;
};

export type AssignedIntervention = {
  assignmentId: string;
  classId: string;
  classSection: string;
  schoolYearKey: string;
  assignedAt: string;
  interventionId: string;
  subjectName: string;
  topic: string;
  competency: string;
  description: string;
  videoSourceType: 'file' | 'link';
  videoUri: string;
  videoName?: string;
  createdAt: string;
  updatedAt: string;
  learningCompleted?: boolean;
  masteryScore?: number;
  attemptCount?: number;
};

type StudentRecordRow = {
  id: string;
  profile_id: string | null;
  email: string | null;
};

type ClassStudentRow = {
  class_id: string;
  student_id: string;
};

type ClassRecordRow = {
  id: string;
  section: string;
  school_year_key: string;
  intervention_id: string | null;
  created_at: string;
};

type InterventionRow = {
  id: string;
  subject_name: string;
  topic: string;
  competency: string;
  description: string;
  video_source_type: 'file' | 'link';
  video_uri: string;
  video_name: string | null;
  created_at: string;
  updated_at: string;
};

function ensureProfileId(session: StudentSession) {
  if (!session.profileId) {
    throw new Error('Student profile was not loaded. Please sign in again with Google.');
  }
  return session.profileId;
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

async function findStudentRecords(session: StudentSession): Promise<StudentRecordRow[]> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  const email = normalizeEmail(session.email);

  const { data: profileMatches, error: profileMatchError } = await client
    .from('student_records')
    .select('id, profile_id, email')
    .eq('profile_id', profileId);

  if (profileMatchError) {
    throw new Error(profileMatchError.message || 'Unable to find your linked student record.');
  }

  let emailMatches: StudentRecordRow[] = [];
  if (email) {
    const { data, error } = await client
      .from('student_records')
      .select('id, profile_id, email')
      .ilike('email', email);

    if (error) {
      throw new Error(error.message || 'Unable to find the student record for your Google email.');
    }
    emailMatches = (data ?? []) as StudentRecordRow[];
  }

  const rowMap = new Map<string, StudentRecordRow>();
  for (const row of [...((profileMatches ?? []) as StudentRecordRow[]), ...emailMatches]) {
    rowMap.set(row.id, row);
  }
  const rows = Array.from(rowMap.values());
  const unlinkedIds = rows.filter((row) => !row.profile_id).map((row) => row.id);

  if (unlinkedIds.length > 0) {
    const { error: linkError } = await client
      .from('student_records')
      .update({ profile_id: profileId, updated_at: new Date().toISOString() })
      .in('id', unlinkedIds);

    if (linkError) {
      throw new Error(linkError.message || 'Unable to link your Google account to the student record.');
    }
  }

  return rows.map((row) => ({ ...row, profile_id: row.profile_id || profileId }));
}

export async function getStudentProfile(session: StudentSession): Promise<StudentProfile> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  const { data, error } = await client
    .from('profiles')
    .select('id, email, display_name, school, student_code, section, profile_image_url')
    .eq('id', profileId)
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to load your student profile.');
  }

  await findStudentRecords(session);

  return {
    profileId: data.id,
    email: data.email || session.email,
    displayName: data.display_name || session.displayName,
    school: data.school || '',
    studentCode: data.student_code || '',
    section: data.section || '',
    profileImageUri: data.profile_image_url || undefined,
  };
}

async function uploadStudentProfileImage(profileId: string, imageUri?: string): Promise<string | undefined> {
  if (!imageUri || imageUri.startsWith('http://') || imageUri.startsWith('https://')) {
    return imageUri;
  }

  const client = requireSupabase();
  const extensionMatch = imageUri.match(/\.([a-zA-Z0-9]+)(?:\?|$)/);
  const extension = (extensionMatch?.[1] || 'jpg').toLowerCase();
  const path = `students/${profileId}/${Date.now()}.${extension}`;
  const response = await fetch(imageUri);

  if (!response.ok) {
    throw new Error('Unable to read the selected profile picture.');
  }

  const blob = await response.blob();
  const { error } = await client.storage.from('profile-images').upload(path, blob, {
    contentType: blob.type || 'image/jpeg',
    upsert: true,
  });

  if (error) {
    throw new Error(error.message || 'Unable to upload the profile picture.');
  }

  const { data } = client.storage.from('profile-images').getPublicUrl(path);
  return data.publicUrl;
}

export async function saveStudentProfile(
  session: StudentSession,
  profile: Omit<StudentProfile, 'profileId' | 'email'>,
): Promise<StudentProfile> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  const displayName = profile.displayName.trim() || session.displayName;
  const school = profile.school.trim();
  const studentCode = profile.studentCode.trim();
  const section = profile.section.trim();
  const profileImageUri = await uploadStudentProfileImage(profileId, profile.profileImageUri);
  const updatedAt = new Date().toISOString();

  const { data, error } = await client
    .from('profiles')
    .update({
      display_name: displayName,
      school: school || null,
      student_code: studentCode || null,
      section: section || null,
      profile_image_url: profileImageUri || null,
      updated_at: updatedAt,
    })
    .eq('id', profileId)
    .select('id, email, display_name, school, student_code, section, profile_image_url')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to save your student profile.');
  }

  const email = normalizeEmail(session.email);
  const matchingRecords = await findStudentRecords(session);
  if (matchingRecords.length > 0) {
    const { error: recordError } = await client
      .from('student_records')
      .update({
        profile_id: profileId,
        full_name: displayName,
        student_code: studentCode || null,
        section: section || null,
        updated_at: updatedAt,
      })
      .in('id', matchingRecords.map((record) => record.id));

    if (recordError) {
      throw new Error(recordError.message || 'Your profile was saved, but the class record could not be synchronized.');
    }
  } else if (email) {
    // A student record is normally created by the teacher. Do not create an
    // unassigned record here because it would not belong to an admin/class.
  }

  return {
    profileId: data.id,
    email: data.email || session.email,
    displayName: data.display_name || displayName,
    school: data.school || '',
    studentCode: data.student_code || '',
    section: data.section || '',
    profileImageUri: data.profile_image_url || undefined,
  };
}

export async function getAssignedInterventions(session: StudentSession): Promise<AssignedIntervention[]> {
  const client = requireSupabase();
  const studentRecords = await findStudentRecords(session);

  if (studentRecords.length === 0) {
    return [];
  }

  const studentRecordIds = studentRecords.map((record) => record.id);
  const { data: membershipData, error: membershipError } = await client
    .from('class_students')
    .select('class_id, student_id')
    .in('student_id', studentRecordIds);

  if (membershipError) {
    throw new Error(membershipError.message || 'Unable to load your class memberships.');
  }

  const memberships = (membershipData ?? []) as ClassStudentRow[];
  const classIds = Array.from(new Set(memberships.map((membership) => membership.class_id)));
  if (classIds.length === 0) {
    return [];
  }

  const { data: classData, error: classError } = await client
    .from('class_records')
    .select('id, section, school_year_key, intervention_id, created_at')
    .in('id', classIds)
    .order('created_at', { ascending: false });

  if (classError) {
    throw new Error(classError.message || 'Unable to load your assigned classes.');
  }

  const classes = (classData ?? []) as ClassRecordRow[];
  const interventionIds = Array.from(
    new Set(classes.map((classRecord) => classRecord.intervention_id).filter((id): id is string => Boolean(id))),
  );

  if (interventionIds.length === 0) {
    return [];
  }

  const { data: interventionData, error: interventionError } = await client
    .from('interventions')
    .select('id, subject_name, topic, competency, description, video_source_type, video_uri, video_name, created_at, updated_at')
    .in('id', interventionIds);

  if (interventionError) {
    throw new Error(interventionError.message || 'Unable to load your assigned interventions.');
  }

  const interventions = (interventionData ?? []) as InterventionRow[];
  const interventionMap = new Map(interventions.map((intervention) => [intervention.id, intervention]));

  const baseAssignments = classes.flatMap((classRecord) => {
    if (!classRecord.intervention_id) return [];
    const intervention = interventionMap.get(classRecord.intervention_id);
    if (!intervention) return [];
    return [{
      assignmentId: `${classRecord.id}-${intervention.id}`,
      classId: classRecord.id,
      classSection: classRecord.section,
      schoolYearKey: classRecord.school_year_key,
      assignedAt: classRecord.created_at,
      interventionId: intervention.id,
      subjectName: intervention.subject_name,
      topic: intervention.topic,
      competency: intervention.competency,
      description: intervention.description,
      videoSourceType: intervention.video_source_type,
      videoUri: intervention.video_uri,
      videoName: intervention.video_name || undefined,
      createdAt: intervention.created_at,
      updatedAt: intervention.updated_at,
    }];
  });

  const profileId = ensureProfileId(session);
  const { data: tutorSessions, error: tutorSessionError } = await client
    .from('student_tutor_sessions')
    .select('class_id, intervention_id, completed, mastery_score, assessment_attempt_count')
    .eq('profile_id', profileId)
    .in('class_id', classIds);

  if (tutorSessionError) {
    throw new Error(tutorSessionError.message || 'Unable to load intervention completion status.');
  }

  const statusMap = new Map(
    (tutorSessions ?? []).map((row: any) => [
      `${row.class_id}-${row.intervention_id}`,
      {
        learningCompleted: Boolean(row.completed),
        masteryScore: row.mastery_score == null ? undefined : Number(row.mastery_score),
        attemptCount: Number(row.assessment_attempt_count || 0),
      },
    ]),
  );

  return baseAssignments.map((assignment) => ({
    ...assignment,
    ...(statusMap.get(`${assignment.classId}-${assignment.interventionId}`) || {}),
  }));
}

export async function logStudentPortalEvent(
  session: StudentSession,
  eventType: string,
  eventValue?: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('activity_logs').insert({
    profile_id: session.profileId || null,
    learner_code: session.studentCode || null,
    event_type: eventType,
    event_value: eventValue || null,
    metadata,
  });

  if (error) {
    throw new Error(error.message || 'Unable to save the student activity log.');
  }
}

export type ClassJoinPreview = {
  classId: string;
  classSection: string;
  schoolYearKey: string;
  interventionId: string;
  interventionTopic: string;
  ownerProfileId: string;
  alreadyEnrolled: boolean;
};

type ClassJoinRow = {
  id: string;
  owner_profile_id: string;
  section: string;
  school_year_key: string;
  intervention_id: string | null;
  intervention_topic: string;
  join_enabled: boolean;
};

async function getClassByJoinToken(joinToken: string): Promise<ClassJoinRow> {
  const client = requireSupabase();
  const token = joinToken.trim();

  if (!token) {
    throw new Error('The class QR link is incomplete. Please scan it again.');
  }

  const { data, error } = await client
    .from('class_records')
    .select('id, owner_profile_id, section, school_year_key, intervention_id, intervention_topic, join_enabled')
    .eq('join_token', token)
    .maybeSingle<ClassJoinRow>();

  if (error) {
    throw new Error(error.message || 'Unable to verify the class QR link.');
  }

  if (!data || !data.join_enabled || !data.intervention_id) {
    throw new Error('This class QR link is no longer available. Ask your teacher for a new QR code.');
  }

  return data;
}

async function findEnrollmentStudentRecord(
  session: StudentSession,
  classRecord: ClassJoinRow,
): Promise<{ id: string; fullName: string } | null> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  const email = normalizeEmail(session.email);

  const { data, error } = await client
    .from('student_records')
    .select('id, full_name, profile_id, email')
    .eq('owner_profile_id', classRecord.owner_profile_id)
    .or(`profile_id.eq.${profileId},email.ilike.${email}`);

  if (error) {
    throw new Error(error.message || 'Unable to check your class enrollment.');
  }

  const rows = (data ?? []) as Array<{ id: string; full_name: string; profile_id: string | null; email: string | null }>;
  if (rows.length === 0) {
    return null;
  }

  const matched = rows[0];
  return { id: matched.id, fullName: matched.full_name };
}

export async function getClassJoinPreview(
  session: StudentSession,
  joinToken: string,
): Promise<ClassJoinPreview> {
  const client = requireSupabase();
  const classRecord = await getClassByJoinToken(joinToken);
  const studentRecord = await findEnrollmentStudentRecord(session, classRecord);
  let alreadyEnrolled = false;

  if (studentRecord) {
    const { data, error } = await client
      .from('class_students')
      .select('class_id')
      .eq('class_id', classRecord.id)
      .eq('student_id', studentRecord.id)
      .maybeSingle();

    if (error) {
      throw new Error(error.message || 'Unable to check your class membership.');
    }
    alreadyEnrolled = Boolean(data);
  }

  return {
    classId: classRecord.id,
    classSection: classRecord.section,
    schoolYearKey: classRecord.school_year_key,
    interventionId: classRecord.intervention_id!,
    interventionTopic: classRecord.intervention_topic,
    ownerProfileId: classRecord.owner_profile_id,
    alreadyEnrolled,
  };
}

export async function joinClassFromQr(
  session: StudentSession,
  joinToken: string,
  fullName: string,
): Promise<ClassJoinPreview> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  const email = normalizeEmail(session.email);
  const cleanedName = fullName.trim();
  const classRecord = await getClassByJoinToken(joinToken);

  if (!cleanedName) {
    throw new Error('Please enter your full name before joining the class.');
  }

  let studentRecord = await findEnrollmentStudentRecord(session, classRecord);

  if (studentRecord) {
    const { error: updateError } = await client
      .from('student_records')
      .update({
        profile_id: profileId,
        full_name: cleanedName,
        email,
        section: classRecord.section,
        updated_at: new Date().toISOString(),
      })
      .eq('id', studentRecord.id);

    if (updateError) {
      throw new Error(updateError.message || 'Unable to update your student record.');
    }
  } else {
    const { data, error } = await client
      .from('student_records')
      .insert({
        owner_profile_id: classRecord.owner_profile_id,
        profile_id: profileId,
        student_code: null,
        full_name: cleanedName,
        email,
        section: classRecord.section,
      })
      .select('id, full_name')
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'Unable to create your student record.');
    }
    studentRecord = { id: data.id, fullName: data.full_name };
  }

  const { error: enrollmentError } = await client
    .from('class_students')
    .upsert(
      { class_id: classRecord.id, student_id: studentRecord.id },
      { onConflict: 'class_id,student_id', ignoreDuplicates: true },
    );

  if (enrollmentError) {
    throw new Error(enrollmentError.message || 'Unable to enroll you in the class.');
  }

  const { error: profileError } = await client
    .from('profiles')
    .update({
      display_name: cleanedName,
      section: classRecord.section,
      updated_at: new Date().toISOString(),
    })
    .eq('id', profileId);

  if (profileError) {
    throw new Error(profileError.message || 'You joined the class, but your student profile could not be updated.');
  }

  await client.from('activity_logs').insert({
    profile_id: profileId,
    event_type: 'class_joined_via_qr',
    event_value: classRecord.id,
    metadata: {
      class_id: classRecord.id,
      intervention_id: classRecord.intervention_id,
      section: classRecord.section,
      school_year_key: classRecord.school_year_key,
      email,
    },
  });

  return {
    classId: classRecord.id,
    classSection: classRecord.section,
    schoolYearKey: classRecord.school_year_key,
    interventionId: classRecord.intervention_id!,
    interventionTopic: classRecord.intervention_topic,
    ownerProfileId: classRecord.owner_profile_id,
    alreadyEnrolled: true,
  };
}
