import { requireSupabase } from '../lib/supabase';
import { Intervention, InterventionInput, Subject } from '../types/intervention';

let currentOwnerProfileId: string | undefined;

export function setInterventionOwner(profileId?: string) {
  currentOwnerProfileId = profileId;
}

function ownerId() {
  if (!currentOwnerProfileId) {
    throw new Error('Admin profile was not loaded. Please sign in again with Google.');
  }
  return currentOwnerProfileId;
}

function toSubject(row: any): Subject {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toIntervention(row: any): Intervention {
  return {
    id: row.id,
    subjectId: row.subject_id,
    subjectName: row.subject_name || row.subjects?.name || 'Uncategorized',
    topic: row.topic,
    competency: row.competency,
    description: row.description,
    videoSourceType: row.video_source_type,
    videoUri: row.video_uri,
    videoName: row.video_name ?? undefined,
    videoSizeBytes: row.video_size_bytes ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function uploadInterventionVideo(input: InterventionInput): Promise<InterventionInput> {
  if (input.videoSourceType !== 'file' || !input.videoUri || input.videoUri.startsWith('http')) {
    return input;
  }

  const client = requireSupabase();
  const ext = (input.videoName?.split('.').pop() || 'mp4').toLowerCase();
  const fileName = `${ownerId()}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const response = await fetch(input.videoUri);
  const blob = await response.blob();

  const { error } = await client.storage.from('intervention-videos').upload(fileName, blob, {
    cacheControl: '86400',
    contentType: blob.type || 'video/mp4',
    upsert: false,
  });

  if (error) {
    throw new Error(error.message || 'Unable to upload video to Supabase Storage.');
  }

  const { data } = client.storage.from('intervention-videos').getPublicUrl(fileName);
  return {
    ...input,
    videoUri: data.publicUrl,
    videoName: input.videoName || fileName,
  };
}

export async function getSubjects(): Promise<Subject[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('subjects')
    .select('id, name, created_at, updated_at')
    .eq('owner_profile_id', ownerId())
    .order('name', { ascending: true });

  if (error) {
    throw new Error(error.message || 'Unable to load subjects.');
  }

  return (data ?? []).map(toSubject);
}

export async function createSubject(name: string): Promise<Subject> {
  const trimmedName = name.trim();
  if (!trimmedName) {
    throw new Error('Subject name is required.');
  }

  const client = requireSupabase();
  const { data: existing } = await client
    .from('subjects')
    .select('id, name, created_at, updated_at')
    .eq('owner_profile_id', ownerId())
    .ilike('name', trimmedName)
    .maybeSingle();

  if (existing) {
    return toSubject(existing);
  }

  const { data, error } = await client
    .from('subjects')
    .insert({ owner_profile_id: ownerId(), name: trimmedName })
    .select('id, name, created_at, updated_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to create subject.');
  }

  return toSubject(data);
}

export async function updateSubject(id: string, name: string): Promise<Subject> {
  const trimmedName = name.trim();
  if (!trimmedName) {
    throw new Error('Subject name is required.');
  }

  const client = requireSupabase();
  const { data, error } = await client
    .from('subjects')
    .update({ name: trimmedName, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id, name, created_at, updated_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to update subject.');
  }

  return toSubject(data);
}

export async function deleteSubject(id: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('subjects').delete().eq('id', id);
  if (error) {
    throw new Error(error.message || 'Unable to delete subject.');
  }
}

export async function getInterventions(): Promise<Intervention[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('interventions')
    .select('id, subject_id, subject_name, topic, competency, description, video_source_type, video_uri, video_name, video_size_bytes, created_at, updated_at')
    .eq('owner_profile_id', ownerId())
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Unable to load interventions.');
  }

  return (data ?? []).map(toIntervention);
}

export async function createIntervention(input: InterventionInput): Promise<Intervention> {
  const client = requireSupabase();
  const preparedInput = await uploadInterventionVideo(input);
  const { data, error } = await client
    .from('interventions')
    .insert({
      owner_profile_id: ownerId(),
      subject_id: preparedInput.subjectId,
      subject_name: preparedInput.subjectName,
      topic: preparedInput.topic,
      competency: preparedInput.competency,
      description: preparedInput.description,
      video_source_type: preparedInput.videoSourceType,
      video_uri: preparedInput.videoUri,
      video_name: preparedInput.videoName ?? null,
      video_size_bytes: preparedInput.videoSizeBytes ?? null,
    })
    .select('id, subject_id, subject_name, topic, competency, description, video_source_type, video_uri, video_name, video_size_bytes, created_at, updated_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to create intervention.');
  }

  return toIntervention(data);
}

export async function updateIntervention(id: string, input: InterventionInput): Promise<Intervention> {
  const client = requireSupabase();
  const preparedInput = await uploadInterventionVideo(input);
  const { data, error } = await client
    .from('interventions')
    .update({
      subject_id: preparedInput.subjectId,
      subject_name: preparedInput.subjectName,
      topic: preparedInput.topic,
      competency: preparedInput.competency,
      description: preparedInput.description,
      video_source_type: preparedInput.videoSourceType,
      video_uri: preparedInput.videoUri,
      video_name: preparedInput.videoName ?? null,
      video_size_bytes: preparedInput.videoSizeBytes ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('id, subject_id, subject_name, topic, competency, description, video_source_type, video_uri, video_name, video_size_bytes, created_at, updated_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to update intervention.');
  }

  return toIntervention(data);
}

export async function deleteIntervention(id: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('interventions').delete().eq('id', id);
  if (error) {
    throw new Error(error.message || 'Unable to delete intervention.');
  }
}
