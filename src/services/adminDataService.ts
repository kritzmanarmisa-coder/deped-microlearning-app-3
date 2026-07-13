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

export type PerformanceFeedbackRecord = {
  overallPerformance: string;
  demonstratedStrengths: string[];
  skillsNeedingImprovement: string[];
  commonMisconceptions: string[];
  recommendedEnrichment: string[];
  suggestedTeacherIntervention: string;
  createdAt?: string;
};

export type ClassLearningResult = {
  studentRecordId: string;
  profileId?: string;
  email?: string;
  lrn: string;
  learnerName: string;
  numberOfTakes: number;
  score?: number;
  percentage?: number;
  rating: string;
  remarks: 'Completed' | 'In-progress';
  conversation: Array<{ speaker: string; text: string; createdAt: string; messageType: string }>;
  performanceFeedback?: PerformanceFeedbackRecord;
};

export type ClassDetailAnalytics = {
  totalLearners: number;
  learnersWithActivity: number;
  completionRate: number;
  videoCompletionRate: number;
  averageAssessmentScore: number;
  totalAssessmentAttempts: number;
  totalAiQuestions: number;
  masteryDistribution: {
    mastered: number;
    veryProficient: number;
    proficient: number;
    inProgress: number;
  };
  commonSkillGaps: Array<{ skill: string; count: number }>;
};

export type AdminLearningAnalytics = {
  totalAttempts: number;
  completedLearners: number;
  inProgressLearners: number;
  averagePercentage: number;
};

function ratingLabel(score?: number) {
  if (score == null) return 'No score yet';
  const percentage = Math.round((score / 15) * 100);
  if (percentage >= 96) return `${percentage}% - Mastered`;
  if (percentage >= 90) return `${percentage}% - Very Proficient`;
  if (percentage >= 85) return `${percentage}% - Proficient`;
  return `${percentage}% - In-progress`;
}

export async function getClassLearningResults(classId: string): Promise<ClassLearningResult[]> {
  const client = requireSupabase();
  const { data: membershipRows, error: membershipError } = await client
    .from('class_students')
    .select('student_id')
    .eq('class_id', classId);
  if (membershipError) throw new Error(membershipError.message || 'Unable to load class members.');

  const studentIds = (membershipRows ?? []).map((row: any) => row.student_id);
  if (studentIds.length === 0) return [];

  const { data: studentRows, error: studentError } = await client
    .from('student_records')
    .select('id, profile_id, student_code, full_name, email')
    .in('id', studentIds);
  if (studentError) throw new Error(studentError.message || 'Unable to load class learners.');

  const profileIds = (studentRows ?? []).map((row: any) => row.profile_id).filter(Boolean);
  const [
    { data: sessionRows, error: sessionError },
    { data: attemptRows, error: attemptError },
    { data: messageRows, error: messageError },
    { data: feedbackRows, error: feedbackError },
  ] = await Promise.all([
    profileIds.length > 0
      ? client.from('student_tutor_sessions').select('profile_id, completed, mastery_score, assessment_attempt_count').eq('class_id', classId).in('profile_id', profileIds)
      : Promise.resolve({ data: [], error: null } as any),
    profileIds.length > 0
      ? client.from('assessment_attempts').select('profile_id, attempt_number, score, percentage, status, completed_at').eq('class_id', classId).in('profile_id', profileIds).order('attempt_number', { ascending: true })
      : Promise.resolve({ data: [], error: null } as any),
    profileIds.length > 0
      ? client.from('ai_conversation_messages').select('profile_id, role, content, message_type, created_at').eq('class_id', classId).in('profile_id', profileIds).order('created_at', { ascending: true })
      : Promise.resolve({ data: [], error: null } as any),
    profileIds.length > 0
      ? client.from('student_performance_feedback').select('profile_id, overall_performance, demonstrated_strengths, skills_needing_improvement, common_misconceptions, recommended_enrichment, suggested_teacher_intervention, created_at').eq('class_id', classId).in('profile_id', profileIds).order('created_at', { ascending: true })
      : Promise.resolve({ data: [], error: null } as any),
  ]);

  if (sessionError) throw new Error(sessionError.message || 'Unable to load learner mastery status.');
  if (attemptError) throw new Error(attemptError.message || 'Unable to load assessment attempts.');
  if (messageError) throw new Error(messageError.message || 'Unable to load AI conversations.');
  if (feedbackError) throw new Error(feedbackError.message || 'Unable to load AI performance feedback.');

  const sessionMap = new Map((sessionRows ?? []).map((row: any) => [row.profile_id, row]));
  const attemptsByProfile = new Map<string, any[]>();
  for (const row of attemptRows ?? []) {
    const list = attemptsByProfile.get((row as any).profile_id) || [];
    list.push(row);
    attemptsByProfile.set((row as any).profile_id, list);
  }
  const messagesByProfile = new Map<string, any[]>();
  for (const row of messageRows ?? []) {
    const list = messagesByProfile.get((row as any).profile_id) || [];
    list.push(row);
    messagesByProfile.set((row as any).profile_id, list);
  }
  const feedbackByProfile = new Map<string, any>();
  for (const row of feedbackRows ?? []) {
    feedbackByProfile.set((row as any).profile_id, row);
  }

  return (studentRows ?? []).map((student: any) => {
    const profileId = student.profile_id || undefined;
    const attempts = profileId ? attemptsByProfile.get(profileId) || [] : [];
    const scoredAttempts = attempts.filter((attempt) => attempt.score != null);
    const latestAttempt = scoredAttempts.length > 0 ? scoredAttempts[scoredAttempts.length - 1] : undefined;
    const tutorSession = profileId ? sessionMap.get(profileId) as any : undefined;
    const score = latestAttempt?.score == null ? undefined : Number(latestAttempt.score);
    const conversation = profileId
      ? (messagesByProfile.get(profileId) || [])
          .filter((message) => message.message_type !== 'assessment')
          .map((message) => ({
            speaker: message.role === 'assistant' ? 'AI Tutor' : student.full_name,
            text: message.content,
            createdAt: message.created_at,
            messageType: message.message_type || 'text',
          }))
      : [];
    const feedbackRow = profileId ? feedbackByProfile.get(profileId) : undefined;
    const performanceFeedback = feedbackRow ? {
      overallPerformance: feedbackRow.overall_performance,
      demonstratedStrengths: Array.isArray(feedbackRow.demonstrated_strengths) ? feedbackRow.demonstrated_strengths.map(String) : [],
      skillsNeedingImprovement: Array.isArray(feedbackRow.skills_needing_improvement) ? feedbackRow.skills_needing_improvement.map(String) : [],
      commonMisconceptions: Array.isArray(feedbackRow.common_misconceptions) ? feedbackRow.common_misconceptions.map(String) : [],
      recommendedEnrichment: Array.isArray(feedbackRow.recommended_enrichment) ? feedbackRow.recommended_enrichment.map(String) : [],
      suggestedTeacherIntervention: feedbackRow.suggested_teacher_intervention,
      createdAt: feedbackRow.created_at,
    } : undefined;

    return {
      studentRecordId: student.id,
      profileId,
      email: student.email || undefined,
      lrn: student.student_code || student.email || 'Not assigned',
      learnerName: student.full_name,
      numberOfTakes: attempts.length,
      score,
      percentage: latestAttempt?.percentage == null ? undefined : Number(latestAttempt.percentage),
      rating: ratingLabel(score),
      remarks: tutorSession?.completed ? 'Completed' : 'In-progress',
      conversation,
      performanceFeedback,
    };
  });
}

export async function getClassDetailAnalytics(classId: string): Promise<ClassDetailAnalytics> {
  const client = requireSupabase();
  const { data: membershipRows, error: membershipError } = await client
    .from('class_students')
    .select('student_id')
    .eq('class_id', classId);
  if (membershipError) throw new Error(membershipError.message || 'Unable to load class membership analytics.');

  const totalLearners = (membershipRows ?? []).length;
  const [
    { data: sessions, error: sessionError },
    { data: attempts, error: attemptError },
    { data: progressRows, error: progressError },
    { data: questionRows, error: questionError },
  ] = await Promise.all([
    client.from('student_tutor_sessions').select('profile_id, completed, mastery_score, skill_gaps').eq('class_id', classId),
    client.from('assessment_attempts').select('profile_id, attempt_number, percentage, score, skill_gaps, completed_at').eq('class_id', classId).not('score', 'is', null).order('attempt_number', { ascending: true }),
    client.from('student_intervention_progress').select('profile_id, video_completed, progress_percent').eq('class_id', classId),
    client.from('ai_conversation_messages').select('id').eq('class_id', classId).eq('role', 'student').neq('message_type', 'assessment'),
  ]);
  if (sessionError) throw new Error(sessionError.message || 'Unable to load class mastery analytics.');
  if (attemptError) throw new Error(attemptError.message || 'Unable to load class assessment analytics.');
  if (progressError) throw new Error(progressError.message || 'Unable to load video analytics.');
  if (questionError) throw new Error(questionError.message || 'Unable to load AI-question analytics.');

  const latestAttemptByProfile = new Map<string, any>();
  for (const attempt of attempts ?? []) latestAttemptByProfile.set((attempt as any).profile_id, attempt);
  const latestAttempts = Array.from(latestAttemptByProfile.values());
  const percentages = latestAttempts.map((attempt) => Number(attempt.percentage || 0));
  const completedLearners = (sessions ?? []).filter((row: any) => row.completed).length;
  const videoCompleted = (progressRows ?? []).filter((row: any) => row.video_completed).length;
  const activeProfileIds = new Set<string>();
  for (const row of sessions ?? []) activeProfileIds.add((row as any).profile_id);
  for (const row of progressRows ?? []) activeProfileIds.add((row as any).profile_id);
  for (const row of attempts ?? []) activeProfileIds.add((row as any).profile_id);

  const distribution = { mastered: 0, veryProficient: 0, proficient: 0, inProgress: 0 };
  for (const percentage of percentages) {
    if (percentage >= 96) distribution.mastered += 1;
    else if (percentage >= 90) distribution.veryProficient += 1;
    else if (percentage >= 85) distribution.proficient += 1;
    else distribution.inProgress += 1;
  }
  distribution.inProgress += Math.max(0, totalLearners - percentages.length);

  const skillCounts = new Map<string, number>();
  for (const row of sessions ?? []) {
    const gaps = Array.isArray((row as any).skill_gaps) ? (row as any).skill_gaps : [];
    for (const skill of gaps.map(String).filter(Boolean)) skillCounts.set(skill, (skillCounts.get(skill) || 0) + 1);
  }

  return {
    totalLearners,
    learnersWithActivity: activeProfileIds.size,
    completionRate: totalLearners ? Math.round((completedLearners / totalLearners) * 100) : 0,
    videoCompletionRate: totalLearners ? Math.round((videoCompleted / totalLearners) * 100) : 0,
    averageAssessmentScore: percentages.length ? Math.round(percentages.reduce((sum, value) => sum + value, 0) / percentages.length) : 0,
    totalAssessmentAttempts: (attempts ?? []).length,
    totalAiQuestions: (questionRows ?? []).length,
    masteryDistribution: distribution,
    commonSkillGaps: Array.from(skillCounts.entries())
      .map(([skill, count]) => ({ skill, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
  };
}

export async function getAdminLearningAnalytics(): Promise<AdminLearningAnalytics> {
  const client = requireSupabase();
  const { data: classes, error: classError } = await client
    .from('class_records')
    .select('id')
    .eq('owner_profile_id', ownerId());
  if (classError) throw new Error(classError.message || 'Unable to load analytics classes.');
  const classIds = (classes ?? []).map((row: any) => row.id);
  if (classIds.length === 0) return { totalAttempts: 0, completedLearners: 0, inProgressLearners: 0, averagePercentage: 0 };

  const [{ data: attempts, error: attemptError }, { data: sessions, error: sessionError }] = await Promise.all([
    client.from('assessment_attempts').select('percentage').in('class_id', classIds).not('score', 'is', null),
    client.from('student_tutor_sessions').select('completed').in('class_id', classIds),
  ]);
  if (attemptError) throw new Error(attemptError.message || 'Unable to load assessment analytics.');
  if (sessionError) throw new Error(sessionError.message || 'Unable to load mastery analytics.');

  const percentages = (attempts ?? []).map((row: any) => Number(row.percentage || 0));
  const completedLearners = (sessions ?? []).filter((row: any) => row.completed).length;
  return {
    totalAttempts: percentages.length,
    completedLearners,
    inProgressLearners: Math.max(0, (sessions ?? []).length - completedLearners),
    averagePercentage: percentages.length ? Math.round(percentages.reduce((sum, value) => sum + value, 0) / percentages.length) : 0,
  };
}
