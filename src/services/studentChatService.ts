import {
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
} from '@supabase/supabase-js';

import { requireSupabase } from '../lib/supabase';
import { StudentSession } from '../types/auth';
import { AssignedIntervention } from './studentPortalService';

export type TutorMessageRole = 'student' | 'assistant';
export type TutorLanguage = 'english' | 'hiligaynon' | 'mixed';
export type TutorStage = 'language_selection' | 'questions' | 'assessment' | 'remediation' | 'completed';

export type TutorMessage = {
  id: string;
  role: TutorMessageRole;
  content: string;
  createdAt: string;
  imageUrl?: string;
  messageType?: 'text' | 'visualization' | 'assessment';
};

export type InterventionProgress = {
  highestWatchedSeconds: number;
  durationSeconds: number;
  progressPercent: number;
  videoCompleted: boolean;
  videoCompletedAt?: string;
};

export type TutorSessionState = {
  id?: string;
  languagePreference?: TutorLanguage;
  stage: TutorStage;
  completed: boolean;
  completedAt?: string;
  masteryScore?: number;
  masterySummary?: string;
  skillGaps: string[];
  attemptCount: number;
};

export type AssessmentChoiceLabel = 'A' | 'B' | 'C' | 'D';

export type AssessmentItem = {
  id: string;
  itemNumber: number;
  question: string;
  choices: Record<AssessmentChoiceLabel, string>;
  skill: string;
  studentAnswer?: AssessmentChoiceLabel;
};

export type AssessmentAttempt = {
  id: string;
  attemptNumber: number;
  status: 'in_progress' | 'completed' | 'passed';
  score?: number;
  percentage?: number;
  items: AssessmentItem[];
};

export type IncorrectAssessmentItem = {
  itemNumber: number;
  question: string;
  selectedAnswer: AssessmentChoiceLabel;
  correctAnswer: AssessmentChoiceLabel;
  correctAnswerText: string;
  explanation: string;
  skill: string;
};

export type AssessmentResult = {
  attemptId: string;
  attemptNumber: number;
  score: number;
  totalItems: number;
  percentage: number;
  passed: boolean;
  incorrectItems: IncorrectAssessmentItem[];
  skillGaps: string[];
  feedbackMessage: TutorMessage;
};

export type StudentLearningState = {
  progress: InterventionProgress;
  messages: TutorMessage[];
  tutorSession: TutorSessionState;
  activeAssessment?: AssessmentAttempt;
};

type TeacherPerformanceFeedback = {
  overallPerformance: string;
  demonstratedStrengths: string[];
  skillsNeedingImprovement: string[];
  commonMisconceptions: string[];
  recommendedEnrichment: string[];
  suggestedTeacherIntervention: string;
};

type AiTutorResponse = {
  answer?: unknown;
  error?: unknown;
  code?: unknown;
  type?: unknown;
  imageUrl?: unknown;
  assessment?: unknown;
  teacherFeedback?: unknown;
  promptVersion?: unknown;
};

type GeneratedAssessmentItem = {
  question: string;
  choices: Record<AssessmentChoiceLabel, string>;
  correctAnswer: AssessmentChoiceLabel;
  explanation: string;
  skill: string;
};

const DEFAULT_TUTOR_SESSION: TutorSessionState = {
  stage: 'language_selection',
  completed: false,
  skillGaps: [],
  attemptCount: 0,
};

function ensureProfileId(session: StudentSession) {
  if (!session.profileId) {
    throw new Error('Your student profile is unavailable. Please sign in again.');
  }
  return session.profileId;
}

function normalizeLearnerMessage(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\u0000/g, '')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .trim();
}

function toMessage(row: any): TutorMessage {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    createdAt: row.created_at,
    imageUrl: row.image_url || undefined,
    messageType: row.message_type || 'text',
  };
}

function toTutorSession(row: any): TutorSessionState {
  if (!row) return { ...DEFAULT_TUTOR_SESSION };
  return {
    id: row.id,
    languagePreference: row.language_preference || undefined,
    stage: row.stage || 'language_selection',
    completed: Boolean(row.completed),
    completedAt: row.completed_at || undefined,
    masteryScore: row.mastery_score == null ? undefined : Number(row.mastery_score),
    masterySummary: row.mastery_summary || undefined,
    skillGaps: Array.isArray(row.skill_gaps) ? row.skill_gaps.map(String) : [],
    attemptCount: Number(row.assessment_attempt_count || 0),
  };
}

function toAssessmentItem(row: any): AssessmentItem {
  return {
    id: row.id,
    itemNumber: Number(row.item_number),
    question: row.question,
    choices: row.choices,
    skill: row.skill || 'Target competency',
    studentAnswer: row.student_answer || undefined,
  };
}

function getErrorMessage(details: unknown, fallback: string): string {
  if (typeof details === 'string' && details.trim()) return details.trim();
  if (details && typeof details === 'object') {
    const record = details as Record<string, unknown>;
    if (typeof record.error === 'string' && record.error.trim()) return record.error.trim();
    if (typeof record.message === 'string' && record.message.trim()) return record.message.trim();
  }
  return fallback;
}

async function parseFunctionHttpError(error: FunctionsHttpError): Promise<string> {
  try {
    const response = error.context;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const details = await response.json();
      console.error('AI tutor Edge Function HTTP error:', details);
      return getErrorMessage(details, `The AI tutor returned HTTP ${response.status}.`);
    }
    const text = await response.text();
    console.error('AI tutor Edge Function HTTP error:', text);
    return getErrorMessage(text, `The AI tutor returned HTTP ${response.status}.`);
  } catch (parseError) {
    console.error('Unable to read AI tutor Edge Function error response:', parseError);
    return 'The AI tutor returned an unsuccessful response.';
  }
}

async function invokeTutorFunction<T extends AiTutorResponse>(body: Record<string, unknown>): Promise<T> {
  const client = requireSupabase();
  const { data: authData, error: authError } = await client.auth.getSession();
  if (authError) throw new Error(authError.message || 'Unable to verify your login session.');
  if (!authData.session?.access_token) {
    throw new Error('Your login session has expired. Please log out and sign in with Google again.');
  }

  const { data, error } = await client.functions.invoke<T>('ai-tutor', {
    headers: { Authorization: `Bearer ${authData.session.access_token}` },
    body,
  });

  if (error) {
    if (error instanceof FunctionsHttpError) throw new Error(await parseFunctionHttpError(error));
    if (error instanceof FunctionsRelayError) throw new Error('The Supabase AI service could not be reached. Please try again.');
    if (error instanceof FunctionsFetchError) throw new Error('Unable to connect to the AI tutor service. Check your connection and try again.');
    throw new Error(error.message || 'The AI tutor could not process the request.');
  }

  if (!data) throw new Error('The AI tutor returned no response.');
  if (data.error) throw new Error(getErrorMessage(data, 'The AI tutor could not process the request.'));
  return data;
}

async function ensureTutorSessionRow(
  session: StudentSession,
  assignment: AssignedIntervention,
): Promise<TutorSessionState> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  const { data, error } = await client
    .from('student_tutor_sessions')
    .upsert({
      profile_id: profileId,
      class_id: assignment.classId,
      intervention_id: assignment.interventionId,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'profile_id,class_id,intervention_id' })
    .select('id, language_preference, stage, completed, completed_at, mastery_score, mastery_summary, skill_gaps, assessment_attempt_count')
    .single();

  if (error || !data) throw new Error(error?.message || 'Unable to prepare the AI tutor session.');
  return toTutorSession(data);
}

async function getActiveAssessment(sessionId: string): Promise<AssessmentAttempt | undefined> {
  const client = requireSupabase();
  const { data: attemptRow, error } = await client
    .from('assessment_attempts')
    .select('id, attempt_number, status, score, percentage')
    .eq('tutor_session_id', sessionId)
    .eq('status', 'in_progress')
    .order('attempt_number', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(error.message || 'Unable to restore the assessment.');
  if (!attemptRow) return undefined;

  const { data: itemRows, error: itemError } = await client
    .from('assessment_items')
    .select('id, item_number, question, choices, skill, student_answer')
    .eq('attempt_id', attemptRow.id)
    .order('item_number', { ascending: true });

  if (itemError) throw new Error(itemError.message || 'Unable to restore assessment items.');
  return {
    id: attemptRow.id,
    attemptNumber: Number(attemptRow.attempt_number),
    status: attemptRow.status,
    score: attemptRow.score == null ? undefined : Number(attemptRow.score),
    percentage: attemptRow.percentage == null ? undefined : Number(attemptRow.percentage),
    items: (itemRows ?? []).map(toAssessmentItem),
  };
}

export async function getStudentLearningState(
  session: StudentSession,
  assignment: AssignedIntervention,
): Promise<StudentLearningState> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);

  const [{ data: progressRow, error: progressError }, { data: messageRows, error: messagesError }, { data: tutorRow, error: tutorError }] = await Promise.all([
    client
      .from('student_intervention_progress')
      .select('highest_watched_seconds, duration_seconds, progress_percent, video_completed, video_completed_at')
      .eq('profile_id', profileId)
      .eq('class_id', assignment.classId)
      .eq('intervention_id', assignment.interventionId)
      .maybeSingle(),
    client
      .from('ai_conversation_messages')
      .select('id, role, content, image_url, message_type, created_at')
      .eq('profile_id', profileId)
      .eq('class_id', assignment.classId)
      .eq('intervention_id', assignment.interventionId)
      .order('created_at', { ascending: true }),
    client
      .from('student_tutor_sessions')
      .select('id, language_preference, stage, completed, completed_at, mastery_score, mastery_summary, skill_gaps, assessment_attempt_count')
      .eq('profile_id', profileId)
      .eq('class_id', assignment.classId)
      .eq('intervention_id', assignment.interventionId)
      .maybeSingle(),
  ]);

  if (progressError) throw new Error(progressError.message || 'Unable to load video progress.');
  if (messagesError) throw new Error(messagesError.message || 'Unable to restore the AI tutor conversation.');
  if (tutorError) throw new Error(tutorError.message || 'Unable to restore the AI tutor session.');

  const tutorSession = toTutorSession(tutorRow);
  const activeAssessment = tutorSession.id ? await getActiveAssessment(tutorSession.id) : undefined;

  return {
    progress: {
      highestWatchedSeconds: Number(progressRow?.highest_watched_seconds || 0),
      durationSeconds: Number(progressRow?.duration_seconds || 0),
      progressPercent: Number(progressRow?.progress_percent || 0),
      videoCompleted: Boolean(progressRow?.video_completed),
      videoCompletedAt: progressRow?.video_completed_at || undefined,
    },
    messages: (messageRows ?? []).map(toMessage),
    tutorSession,
    activeAssessment,
  };
}

export async function saveStudentVideoProgress(
  session: StudentSession,
  assignment: AssignedIntervention,
  input: {
    highestWatchedSeconds: number;
    durationSeconds: number;
    progressPercent: number;
    videoCompleted?: boolean;
  },
): Promise<InterventionProgress> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  const completed = Boolean(input.videoCompleted || input.progressPercent >= 95);
  const now = new Date().toISOString();

  const { data, error } = await client
    .from('student_intervention_progress')
    .upsert({
      profile_id: profileId,
      class_id: assignment.classId,
      intervention_id: assignment.interventionId,
      highest_watched_seconds: Math.max(0, input.highestWatchedSeconds),
      duration_seconds: Math.max(0, input.durationSeconds),
      progress_percent: Math.min(100, Math.max(0, input.progressPercent)),
      video_completed: completed,
      video_completed_at: completed ? now : null,
      updated_at: now,
    }, { onConflict: 'profile_id,class_id,intervention_id' })
    .select('highest_watched_seconds, duration_seconds, progress_percent, video_completed, video_completed_at')
    .single();

  if (error || !data) throw new Error(error?.message || 'Unable to save video progress.');
  return {
    highestWatchedSeconds: Number(data.highest_watched_seconds || 0),
    durationSeconds: Number(data.duration_seconds || 0),
    progressPercent: Number(data.progress_percent || 0),
    videoCompleted: Boolean(data.video_completed),
    videoCompletedAt: data.video_completed_at || undefined,
  };
}

export async function ensureTutorGreeting(
  session: StudentSession,
  assignment: AssignedIntervention,
): Promise<{ messages: TutorMessage[]; tutorSession: TutorSessionState }> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  const tutorSession = await ensureTutorSessionRow(session, assignment);
  const { data: existing, error: existingError } = await client
    .from('ai_conversation_messages')
    .select('id, role, content, image_url, message_type, created_at')
    .eq('profile_id', profileId)
    .eq('class_id', assignment.classId)
    .eq('intervention_id', assignment.interventionId)
    .order('created_at', { ascending: true });

  if (existingError) throw new Error(existingError.message || 'Unable to load the tutor conversation.');
  if ((existing ?? []).length > 0) return { messages: (existing ?? []).map(toMessage), tutorSession };

  const greeting = `Great work finishing the video on “${assignment.topic}.” Welcome to Buluhaton AI. Before we begin, which language do you prefer: English, Hiligaynon (Ilonggo), or mixed English and Hiligaynon?`;
  const { data, error } = await client
    .from('ai_conversation_messages')
    .insert({
      profile_id: profileId,
      class_id: assignment.classId,
      intervention_id: assignment.interventionId,
      role: 'assistant',
      content: greeting,
      message_type: 'text',
    })
    .select('id, role, content, image_url, message_type, created_at')
    .single();

  if (error || !data) throw new Error(error?.message || 'Unable to start the AI tutor conversation.');
  return { messages: [toMessage(data)], tutorSession };
}

export async function setTutorLanguage(
  session: StudentSession,
  assignment: AssignedIntervention,
  language: TutorLanguage,
): Promise<{ messages: TutorMessage[]; tutorSession: TutorSessionState }> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  const tutorSession = await ensureTutorSessionRow(session, assignment);
  const label = language === 'english' ? 'English' : language === 'hiligaynon' ? 'Hiligaynon (Ilonggo)' : 'mixed English and Hiligaynon';
  const reply = language === 'english'
    ? 'Thank you. I will use English and keep important academic terms clear. What questions do you have about the video? You may ask for an example, a simpler explanation, or start the assessment when you are ready.'
    : language === 'hiligaynon'
      ? 'Salamat. Hiligaynon (Ilonggo) ang gamiton ko, pero ang importante nga academic terms magapabilin sa English. Ano ang pamangkot mo parte sa video? Pwede ka mangayo sang halimbawa, mas simple nga pagpaathag, ukon magsugod sang assessment kon handa ka na.'
      : 'Salamat. I will use a mix of English and Hiligaynon, while keeping important academic terms in English. Ano ang questions mo about the video? You may ask for an example, a simpler explanation, or start the assessment when ready.';

  const { data: updated, error: updateError } = await client
    .from('student_tutor_sessions')
    .update({ language_preference: language, stage: 'questions', updated_at: new Date().toISOString() })
    .eq('id', tutorSession.id)
    .select('id, language_preference, stage, completed, completed_at, mastery_score, mastery_summary, skill_gaps, assessment_attempt_count')
    .single();
  if (updateError || !updated) throw new Error(updateError?.message || 'Unable to save your language preference.');

  const { data: rows, error } = await client
    .from('ai_conversation_messages')
    .insert([
      { profile_id: profileId, class_id: assignment.classId, intervention_id: assignment.interventionId, role: 'student', content: `I prefer ${label}.`, message_type: 'text' },
      { profile_id: profileId, class_id: assignment.classId, intervention_id: assignment.interventionId, role: 'assistant', content: reply, message_type: 'text' },
    ])
    .select('id, role, content, image_url, message_type, created_at');
  if (error || !rows) throw new Error(error?.message || 'Unable to continue the tutor conversation.');
  return { messages: rows.map(toMessage), tutorSession: toTutorSession(updated) };
}

export async function sendMessageToTutor(
  session: StudentSession,
  assignment: AssignedIntervention,
  content: string,
  currentMessages: TutorMessage[],
  tutorSession: TutorSessionState,
): Promise<{ studentMessage: TutorMessage; assistantMessage: TutorMessage }> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  const trimmed = normalizeLearnerMessage(content);
  if (!trimmed) throw new Error('Type a question before sending.');
  if (trimmed.length > 2000) throw new Error('Please keep the question under 2,000 characters.');
  if (tutorSession.completed) throw new Error('This intervention is already completed and is now read-only.');

  const recentHistory = [
    ...currentMessages.filter((message) => !message.id.startsWith('pending-')),
    { id: 'current-question', role: 'student' as const, content: trimmed, createdAt: new Date().toISOString() },
  ].slice(-20).map((message) => ({ role: message.role, content: message.content }));

  const functionData = await invokeTutorFunction<AiTutorResponse>({
    action: 'chat',
    topic: assignment.topic,
    competency: assignment.competency,
    description: assignment.description,
    language: tutorSession.languagePreference || 'english',
    stage: tutorSession.stage,
    messages: recentHistory,
  });

  const answer = typeof functionData.answer === 'string' ? functionData.answer.trim() : '';
  if (!answer) throw new Error('The AI tutor returned an empty response. Please try again.');
  const imageUrl = typeof functionData.imageUrl === 'string' ? functionData.imageUrl : undefined;

  const { data: savedRows, error: saveError } = await client
    .from('ai_conversation_messages')
    .insert([
      { profile_id: profileId, class_id: assignment.classId, intervention_id: assignment.interventionId, role: 'student', content: trimmed, message_type: 'text' },
      { profile_id: profileId, class_id: assignment.classId, intervention_id: assignment.interventionId, role: 'assistant', content: answer, image_url: imageUrl || null, message_type: imageUrl ? 'visualization' : 'text' },
    ])
    .select('id, role, content, image_url, message_type, created_at');

  if (saveError || !savedRows || savedRows.length < 2) throw new Error(saveError?.message || 'The conversation could not be saved.');
  const studentRow = savedRows.find((row) => row.role === 'student');
  const assistantRow = savedRows.find((row) => row.role === 'assistant');
  if (!studentRow || !assistantRow) throw new Error('The saved conversation response was incomplete.');
  return { studentMessage: toMessage(studentRow), assistantMessage: toMessage(assistantRow) };
}

function validateGeneratedAssessment(value: unknown): GeneratedAssessmentItem[] {
  const items = (value as any)?.items;
  if (!Array.isArray(items) || items.length !== 15) {
    throw new Error('The AI tutor could not prepare a complete 15-item assessment. Please try again.');
  }
  return items.map((item: any) => {
    const choices = item?.choices;
    const correctAnswer = String(item?.correctAnswer || '') as AssessmentChoiceLabel;
    if (!item?.question || !choices?.A || !choices?.B || !choices?.C || !choices?.D || !['A', 'B', 'C', 'D'].includes(correctAnswer)) {
      throw new Error('The generated assessment contained an invalid item. Please try again.');
    }
    return {
      question: String(item.question),
      choices: { A: String(choices.A), B: String(choices.B), C: String(choices.C), D: String(choices.D) },
      correctAnswer,
      explanation: String(item.explanation || 'Review the target competency and the situation described in the item.'),
      skill: String(item.skill || 'Target competency'),
    };
  });
}

export async function startAssessment(
  session: StudentSession,
  assignment: AssignedIntervention,
  tutorSession: TutorSessionState,
): Promise<{ assessment: AssessmentAttempt; tutorSession: TutorSessionState }> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  if (tutorSession.completed) throw new Error('This intervention has already been completed.');
  const ensured = tutorSession.id ? tutorSession : await ensureTutorSessionRow(session, assignment);

  const { data: priorAttempts, error: priorAttemptError } = await client
    .from('assessment_attempts')
    .select('id')
    .eq('tutor_session_id', ensured.id!);
  if (priorAttemptError) throw new Error(priorAttemptError.message || 'Unable to review previous assessment attempts.');
  const priorAttemptIds = (priorAttempts ?? []).map((row: any) => row.id);
  let priorRows: Array<{ question: string }> = [];
  if (priorAttemptIds.length > 0) {
    const { data, error: priorError } = await client
      .from('assessment_items')
      .select('question')
      .in('attempt_id', priorAttemptIds);
    if (priorError) throw new Error(priorError.message || 'Unable to review previous assessment items.');
    priorRows = (data ?? []) as Array<{ question: string }>;
  }

  const functionData = await invokeTutorFunction<AiTutorResponse>({
    action: 'generate_assessment',
    topic: assignment.topic,
    competency: assignment.competency,
    description: assignment.description,
    language: ensured.languagePreference || 'english',
    previousQuestions: (priorRows ?? []).map((row: any) => row.question).slice(-60),
    attemptNumber: ensured.attemptCount + 1,
  });

  const generated = validateGeneratedAssessment(functionData.assessment);
  const nextAttemptNumber = ensured.attemptCount + 1;
  const { data: attemptRow, error: attemptError } = await client
    .from('assessment_attempts')
    .insert({
      tutor_session_id: ensured.id,
      profile_id: profileId,
      class_id: assignment.classId,
      intervention_id: assignment.interventionId,
      attempt_number: nextAttemptNumber,
      status: 'in_progress',
      total_items: 15,
      prompt_version: 'buluhaton-tutor-v2.1-hiligaynon',
    })
    .select('id, attempt_number, status')
    .single();
  if (attemptError || !attemptRow) throw new Error(attemptError?.message || 'Unable to start the assessment.');

  const { data: itemRows, error: itemError } = await client
    .from('assessment_items')
    .insert(generated.map((item, index) => ({
      attempt_id: attemptRow.id,
      item_number: index + 1,
      question: item.question,
      choices: item.choices,
      correct_answer: item.correctAnswer,
      explanation: item.explanation,
      skill: item.skill,
    })))
    .select('id, item_number, question, choices, skill, student_answer');
  if (itemError || !itemRows) throw new Error(itemError?.message || 'Unable to save the assessment items.');

  const { data: updatedSession, error: sessionError } = await client
    .from('student_tutor_sessions')
    .update({ stage: 'assessment', assessment_attempt_count: nextAttemptNumber, updated_at: new Date().toISOString() })
    .eq('id', ensured.id)
    .select('id, language_preference, stage, completed, completed_at, mastery_score, mastery_summary, skill_gaps, assessment_attempt_count')
    .single();
  if (sessionError || !updatedSession) throw new Error(sessionError?.message || 'Unable to update the tutor session.');

  return {
    assessment: { id: attemptRow.id, attemptNumber: nextAttemptNumber, status: 'in_progress', items: itemRows.map(toAssessmentItem) },
    tutorSession: toTutorSession(updatedSession),
  };
}

export async function saveAssessmentAnswer(
  assessmentItemId: string,
  answer: AssessmentChoiceLabel,
): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('assessment_items')
    .update({ student_answer: answer, updated_at: new Date().toISOString() })
    .eq('id', assessmentItemId);
  if (error) throw new Error(error.message || 'Unable to save your answer.');
}

export async function getAssessmentHint(
  assignment: AssignedIntervention,
  tutorSession: TutorSessionState,
  item: AssessmentItem,
): Promise<string> {
  const data = await invokeTutorFunction<AiTutorResponse>({
    action: 'hint',
    topic: assignment.topic,
    competency: assignment.competency,
    description: assignment.description,
    language: tutorSession.languagePreference || 'english',
    question: item.question,
    choices: item.choices,
    skill: item.skill,
  });
  const answer = typeof data.answer === 'string' ? data.answer.trim() : '';
  if (!answer) throw new Error('The AI tutor could not prepare a hint.');
  return answer;
}

export async function completeAssessmentAttempt(
  session: StudentSession,
  assignment: AssignedIntervention,
  tutorSession: TutorSessionState,
  attempt: AssessmentAttempt,
): Promise<{ result: AssessmentResult; tutorSession: TutorSessionState }> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  const { data: itemRows, error } = await client
    .from('assessment_items')
    .select('id, item_number, question, choices, correct_answer, explanation, skill, student_answer')
    .eq('attempt_id', attempt.id)
    .order('item_number', { ascending: true });
  if (error || !itemRows) throw new Error(error?.message || 'Unable to evaluate the assessment.');
  if (itemRows.length !== 15 || itemRows.some((row) => !row.student_answer)) {
    throw new Error('Please answer all 15 items before submitting the assessment.');
  }

  const incorrectItems: IncorrectAssessmentItem[] = [];
  const updates = itemRows.map((row) => {
    const isCorrect = row.student_answer === row.correct_answer;
    if (!isCorrect) {
      incorrectItems.push({
        itemNumber: Number(row.item_number),
        question: row.question,
        selectedAnswer: row.student_answer,
        correctAnswer: row.correct_answer,
        correctAnswerText: row.choices[row.correct_answer],
        explanation: row.explanation,
        skill: row.skill || 'Target competency',
      });
    }
    return client.from('assessment_items').update({ is_correct: isCorrect, updated_at: new Date().toISOString() }).eq('id', row.id);
  });
  await Promise.all(updates);

  const score = 15 - incorrectItems.length;
  const percentage = Math.round((score / 15) * 100);
  const passed = score >= 13;
  const skillGaps = Array.from(new Set(incorrectItems.map((item) => item.skill)));
  const completedAt = new Date().toISOString();

  const { error: attemptError } = await client
    .from('assessment_attempts')
    .update({
      status: passed ? 'passed' : 'completed',
      score,
      percentage,
      skill_gaps: skillGaps,
      completed_at: completedAt,
      updated_at: completedAt,
    })
    .eq('id', attempt.id);
  if (attemptError) throw new Error(attemptError.message || 'Unable to save your assessment result.');

  const functionData = await invokeTutorFunction<AiTutorResponse>({
    action: 'assessment_feedback',
    topic: assignment.topic,
    competency: assignment.competency,
    description: assignment.description,
    language: tutorSession.languagePreference || 'english',
    score,
    totalItems: 15,
    passed,
    incorrectItems,
    skillGaps,
  });
  const feedback = typeof functionData.answer === 'string' && functionData.answer.trim()
    ? functionData.answer.trim()
    : passed
      ? `You reached ${score}/15 and completed this Buluhaton. Review the feedback for any missed items to strengthen your mastery.`
      : `You reached ${score}/15. We will focus on the skills connected to the missed items, then you can try a new assessment.`;

  const rawTeacherFeedback = functionData.teacherFeedback && typeof functionData.teacherFeedback === 'object'
    ? functionData.teacherFeedback as Partial<TeacherPerformanceFeedback>
    : {};
  const teacherFeedback: TeacherPerformanceFeedback = {
    overallPerformance: String(rawTeacherFeedback.overallPerformance || `The learner scored ${score}/15 (${percentage}%) and is currently ${passed ? 'at mastery threshold' : 'below the mastery threshold'}.`),
    demonstratedStrengths: Array.isArray(rawTeacherFeedback.demonstratedStrengths)
      ? rawTeacherFeedback.demonstratedStrengths.map(String).filter(Boolean)
      : passed ? ['Demonstrated sufficient understanding of the target competency.'] : ['Completed the full assessment and provided evidence of partial understanding.'],
    skillsNeedingImprovement: Array.isArray(rawTeacherFeedback.skillsNeedingImprovement)
      ? rawTeacherFeedback.skillsNeedingImprovement.map(String).filter(Boolean)
      : skillGaps,
    commonMisconceptions: Array.isArray(rawTeacherFeedback.commonMisconceptions)
      ? rawTeacherFeedback.commonMisconceptions.map(String).filter(Boolean)
      : incorrectItems.slice(0, 4).map((item) => `Needs clarification on ${item.skill}.`),
    recommendedEnrichment: Array.isArray(rawTeacherFeedback.recommendedEnrichment)
      ? rawTeacherFeedback.recommendedEnrichment.map(String).filter(Boolean)
      : ['Use a short guided practice task based on the missed skills.', 'Ask the learner to explain one example in their own words.'],
    suggestedTeacherIntervention: String(rawTeacherFeedback.suggestedTeacherIntervention || 'Review the identified skill gaps using a brief scaffolded example, then provide another situational practice item.'),
  };

  const masterySummary = passed
    ? `Mastery achieved with ${score}/15 (${percentage}%).`
    : `Current score: ${score}/15 (${percentage}%). Further guided practice is needed.`;

  const { data: updatedSession, error: sessionError } = await client
    .from('student_tutor_sessions')
    .update({
      stage: passed ? 'completed' : 'remediation',
      completed: passed,
      completed_at: passed ? completedAt : null,
      mastery_score: score,
      mastery_summary: masterySummary,
      skill_gaps: skillGaps,
      updated_at: completedAt,
    })
    .eq('id', tutorSession.id)
    .select('id, language_preference, stage, completed, completed_at, mastery_score, mastery_summary, skill_gaps, assessment_attempt_count')
    .single();
  if (sessionError || !updatedSession) throw new Error(sessionError?.message || 'Unable to update your mastery status.');

  await client.from('student_intervention_progress').update({
    mastery_completed: passed,
    mastery_completed_at: passed ? completedAt : null,
    latest_score: score,
    assessment_attempt_count: tutorSession.attemptCount,
    updated_at: completedAt,
  }).eq('profile_id', profileId).eq('class_id', assignment.classId).eq('intervention_id', assignment.interventionId);

  const { data: feedbackRow, error: feedbackError } = await client
    .from('ai_conversation_messages')
    .insert({
      profile_id: profileId,
      class_id: assignment.classId,
      intervention_id: assignment.interventionId,
      role: 'assistant',
      content: feedback,
      message_type: 'assessment',
      metadata: { attempt_id: attempt.id, score, percentage, passed, skill_gaps: skillGaps },
    })
    .select('id, role, content, image_url, message_type, created_at')
    .single();
  if (feedbackError || !feedbackRow) throw new Error(feedbackError?.message || 'Unable to save assessment feedback.');


  const { error: performanceFeedbackError } = await client
    .from('student_performance_feedback')
    .upsert({
      attempt_id: attempt.id,
      profile_id: profileId,
      class_id: assignment.classId,
      intervention_id: assignment.interventionId,
      score,
      percentage,
      passed,
      overall_performance: teacherFeedback.overallPerformance,
      demonstrated_strengths: teacherFeedback.demonstratedStrengths,
      skills_needing_improvement: teacherFeedback.skillsNeedingImprovement,
      common_misconceptions: teacherFeedback.commonMisconceptions,
      recommended_enrichment: teacherFeedback.recommendedEnrichment,
      suggested_teacher_intervention: teacherFeedback.suggestedTeacherIntervention,
      learner_feedback: feedback,
      prompt_version: typeof functionData.promptVersion === 'string' ? functionData.promptVersion : 'buluhaton-tutor-v3.0-feedback',
      updated_at: completedAt,
    }, { onConflict: 'attempt_id' });
  if (performanceFeedbackError) {
    throw new Error(performanceFeedbackError.message || 'Unable to save the teacher performance feedback.');
  }

  return {
    result: {
      attemptId: attempt.id,
      attemptNumber: attempt.attemptNumber,
      score,
      totalItems: 15,
      percentage,
      passed,
      incorrectItems,
      skillGaps,
      feedbackMessage: toMessage(feedbackRow),
    },
    tutorSession: toTutorSession(updatedSession),
  };
}
