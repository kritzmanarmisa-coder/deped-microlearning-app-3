export type VideoSourceType = 'file' | 'link';

export type Subject = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
};

export type Intervention = {
  id: string;
  subjectId: string;
  subjectName: string;
  topic: string;
  competency: string;
  description: string;
  videoSourceType: VideoSourceType;
  videoUri: string;
  videoName?: string;
  videoSizeBytes?: number;
  createdAt: string;
  updatedAt: string;
};

export type InterventionInput = {
  subjectId: string;
  subjectName: string;
  topic: string;
  competency: string;
  description: string;
  videoSourceType: VideoSourceType;
  videoUri: string;
  videoName?: string;
  videoSizeBytes?: number;
};
