import {
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
} from '@supabase/supabase-js';

import { requireSupabase } from '../lib/supabase';
import { StudentSession } from '../types/auth';
import { AssignedIntervention } from './studentPortalService';

export type TutorMessageRole = 'student' | 'assistant';

export type TutorMessage = {
  id: string;
  role: TutorMessageRole;
  content: string;
  createdAt: string;
};

export type InterventionProgress = {
  highestWatchedSeconds: number;
  durationSeconds: number;
  progressPercent: number;
  videoCompleted: boolean;
  videoCompletedAt?: string;
};

export type StudentLearningState = {
  progress: InterventionProgress;
  messages: TutorMessage[];
};

type AiTutorResponse = {
  answer?: unknown;
  error?: unknown;
  code?: unknown;
  type?: unknown;
};

function ensureProfileId(session: StudentSession) {
  if (!session.profileId) {
    throw new Error('Your student profile is unavailable. Please sign in again.');
  }
  return session.profileId;
}

function toMessage(row: any): TutorMessage {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    createdAt: row.created_at,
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

export async function getStudentLearningState(
  session: StudentSession,
  assignment: AssignedIntervention,
): Promise<StudentLearningState> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);

  const [{ data: progressRow, error: progressError }, { data: messageRows, error: messagesError }] = await Promise.all([
    client
      .from('student_intervention_progress')
      .select('highest_watched_seconds, duration_seconds, progress_percent, video_completed, video_completed_at')
      .eq('profile_id', profileId)
      .eq('class_id', assignment.classId)
      .eq('intervention_id', assignment.interventionId)
      .maybeSingle(),
    client
      .from('ai_conversation_messages')
      .select('id, role, content, created_at')
      .eq('profile_id', profileId)
      .eq('class_id', assignment.classId)
      .eq('intervention_id', assignment.interventionId)
      .order('created_at', { ascending: true }),
  ]);

  if (progressError) throw new Error(progressError.message || 'Unable to load video progress.');
  if (messagesError) throw new Error(messagesError.message || 'Unable to restore the AI tutor conversation.');

  return {
    progress: {
      highestWatchedSeconds: Number(progressRow?.highest_watched_seconds || 0),
      durationSeconds: Number(progressRow?.duration_seconds || 0),
      progressPercent: Number(progressRow?.progress_percent || 0),
      videoCompleted: Boolean(progressRow?.video_completed),
      videoCompletedAt: progressRow?.video_completed_at || undefined,
    },
    messages: (messageRows ?? []).map(toMessage),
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
): Promise<TutorMessage[]> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  const { data: existing, error: existingError } = await client
    .from('ai_conversation_messages')
    .select('id, role, content, created_at')
    .eq('profile_id', profileId)
    .eq('class_id', assignment.classId)
    .eq('intervention_id', assignment.interventionId)
    .order('created_at', { ascending: true });

  if (existingError) throw new Error(existingError.message || 'Unable to load the tutor conversation.');
  if ((existing ?? []).length > 0) return (existing ?? []).map(toMessage);

  const greeting = `Great work finishing the video on “${assignment.topic}.” I am your Buluhaton AI tutor. Ask me about the lesson, request another example, or tell me which part you want explained step by step.`;
  const { data, error } = await client
    .from('ai_conversation_messages')
    .insert({
      profile_id: profileId,
      class_id: assignment.classId,
      intervention_id: assignment.interventionId,
      role: 'assistant',
      content: greeting,
    })
    .select('id, role, content, created_at')
    .single();

  if (error || !data) throw new Error(error?.message || 'Unable to start the AI tutor conversation.');
  return [toMessage(data)];
}

export async function sendMessageToTutor(
  session: StudentSession,
  assignment: AssignedIntervention,
  content: string,
  currentMessages: TutorMessage[],
): Promise<{ studentMessage: TutorMessage; assistantMessage: TutorMessage }> {
  const client = requireSupabase();
  const profileId = ensureProfileId(session);
  const trimmed = content.trim();

  if (!trimmed) throw new Error('Type a question before sending.');
  if (trimmed.length > 2000) throw new Error('Please keep the question under 2,000 characters.');

  const { data: authData, error: authError } = await client.auth.getSession();
  if (authError) throw new Error(authError.message || 'Unable to verify your login session.');
  if (!authData.session?.access_token) {
    throw new Error('Your login session has expired. Please log out and sign in with Google again.');
  }

  const recentHistory = [
    ...currentMessages.filter((message) => !message.id.startsWith('pending-')),
    {
      id: 'current-question',
      role: 'student' as const,
      content: trimmed,
      createdAt: new Date().toISOString(),
    },
  ]
    .slice(-20)
    .map((message) => ({
      role: message.role,
      content: message.content,
    }));

  const { data: functionData, error: functionError } = await client.functions.invoke<AiTutorResponse>('ai-tutor', {
    headers: {
      Authorization: `Bearer ${authData.session.access_token}`,
    },
    body: {
      topic: assignment.topic,
      competency: assignment.competency,
      description: assignment.description,
      messages: recentHistory,
    },
  });

  if (functionError) {
    if (functionError instanceof FunctionsHttpError) {
      throw new Error(await parseFunctionHttpError(functionError));
    }

    if (functionError instanceof FunctionsRelayError) {
      console.error('AI tutor relay error:', functionError);
      throw new Error('The Supabase AI service could not be reached. Please try again.');
    }

    if (functionError instanceof FunctionsFetchError) {
      console.error('AI tutor network error:', functionError);
      throw new Error('Unable to connect to the AI tutor service. Check your connection and try again.');
    }

    console.error('Unknown AI tutor function error:', functionError);
    throw new Error(functionError.message || 'The AI tutor could not process your question.');
  }

  if (functionData?.error) {
    throw new Error(getErrorMessage(functionData, 'The AI tutor could not process your question.'));
  }

  const answer = typeof functionData?.answer === 'string' ? functionData.answer.trim() : '';
  if (!answer) {
    console.error('AI tutor returned an invalid payload:', functionData);
    throw new Error('The AI tutor returned an empty response. Please try again.');
  }

  const { data: savedRows, error: saveError } = await client
    .from('ai_conversation_messages')
    .insert([
      {
        profile_id: profileId,
        class_id: assignment.classId,
        intervention_id: assignment.interventionId,
        role: 'student',
        content: trimmed,
      },
      {
        profile_id: profileId,
        class_id: assignment.classId,
        intervention_id: assignment.interventionId,
        role: 'assistant',
        content: answer,
      },
    ])
    .select('id, role, content, created_at');

  if (saveError || !savedRows || savedRows.length < 2) {
    throw new Error(saveError?.message || 'The conversation could not be saved.');
  }

  const studentRow = savedRows.find((row) => row.role === 'student');
  const assistantRow = savedRows.find((row) => row.role === 'assistant');

  if (!studentRow || !assistantRow) {
    throw new Error('The saved conversation response was incomplete.');
  }

  return {
    studentMessage: toMessage(studentRow),
    assistantMessage: toMessage(assistantRow),
  };
}
