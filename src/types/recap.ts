export type ScreenId =
  | 'dashboard'
  | 'import'
  | 'analysis'
  | 'script'
  | 'voiceover'
  | 'subtitles'
  | 'preview'
  | 'export'
  | 'history'
  | 'settings';

export type RecapLanguage = 'my';
export type TtsEngine = 'nara-mini-v1';
export type SubtitleFontSize = 'small' | 'medium' | 'large';
export type SubtitleColor = '#FFFFFF' | '#FACC15' | '#67E8F9';
export type SubtitleOutline = 'thin' | 'medium' | 'thick';
export type SubtitlePosition = 'bottom' | 'middle' | 'top';

export type ProjectStatus =
  | 'uploaded'
  | 'queued'
  | 'extracting_audio'
  | 'transcribing'
  | 'understanding'
  | 'scripting'
  | 'synthesizing'
  | 'subtitling'
  | 'ready_for_render'
  | 'rendering'
  | 'completed'
  | 'blocked'
  | 'error';

export type PipelineStageId =
  | 'upload'
  | 'extract_audio'
  | 'transcribe'
  | 'understand_story'
  | 'generate_recap'
  | 'generate_voiceover'
  | 'create_subtitles'
  | 'prepare_video'
  | 'sync_voiceover'
  | 'render_subtitles'
  | 'encode_mp4'
  | 'validate_mp4';

export type PipelineStageStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'blocked';

export interface PipelineStageState {
  id: PipelineStageId;
  label: string;
  status: PipelineStageStatus;
  detail: string;
  progressCurrent?: number;
  progressTotal?: number;
}

export interface TranscriptUtterance {
  id: string;
  startSeconds: number;
  endSeconds: number;
  text: string;
  speakerId: string | null;
}

export interface TranscriptWord {
  startSeconds: number;
  endSeconds: number;
  text: string;
  speakerId: string | null;
}

export interface ProjectTranscript {
  text: string;
  languageCode: string | null;
  utterances: TranscriptUtterance[];
  words: TranscriptWord[];
}

export interface StoryCharacter {
  speakerId: string | null;
  label: string;
  role: string;
  gender?: 'Female' | 'Male' | 'Unknown';
  relationship?: string;
}

export interface CharacterVoiceAssignment {
  speakerId: string;
  characterLabel: string;
  role: string;
  gender: 'Female' | 'Male' | 'Unknown';
  relationship?: string;
  voiceId: string;
  utteranceCount?: number;
}

export interface StoryAnalysis {
  summary: string;
  characters: StoryCharacter[];
  importantDialogueCount: number;
  importantActionCount: number;
  sceneConnections: string;
}

export interface RecapSegment {
  id: string;
  index: number;
  sceneType?: 'dialogue' | 'action';
  sourceStartSeconds: number;
  sourceEndSeconds: number;
  originalDurationSeconds?: number;
  timelineStartSeconds: number;
  timelineEndSeconds: number;
  originalTranscript: string;
  burmeseText: string;
  speakerId: string | null;
  characterLabel?: string | null;
  speakingTone?: string | null;
  voiceId?: string | null;
  audioDurationSeconds: number;
  audioFilePath: string | null;
  audioUrl: string | null;
  timingConflict: boolean;
  timingNote: string | null;
  isNonDialogueScene: boolean;
  compressionRatioApplied?: number | null;
  rewriteAttempts?: number;
}

export interface SubtitleCueItem {
  id: string;
  index: number;
  startSeconds: number;
  endSeconds: number;
  text: string;
  segmentId?: string | null;
}

export interface StudioSettings {
  language: RecapLanguage;
  ttsEngine: TtsEngine;
  voiceId: string;
  speechSpeed: number;
  subtitlesEnabled: boolean;
  subtitleFontSize: SubtitleFontSize;
  subtitleColor: SubtitleColor;
  subtitleOutline?: SubtitleOutline;
  subtitlePosition?: SubtitlePosition;
}

export interface RecapProject {
  id: string;
  title: string;
  filename: string;
  storedFilename: string;
  mimeType: string;
  fileSize: number;
  durationSeconds: number;
  width?: number | null;
  height?: number | null;
  thumbnailPath?: string | null;
  thumbnailUrl?: string | null;
  videoUrl: string;
  createdAt: string;
  updatedAt: string;
  status: ProjectStatus;
  statusNote: string;
  errorMessage: string | null;
  finalMp4Path: string | null;
  finalMp4Url: string | null;
  finalDownloadUrl: string | null;
  finalVideoDurationSeconds: number | null;
  finalFileSize: number | null;
  finalWidth: number | null;
  finalHeight: number | null;
  finalVideoCodec: string | null;
  finalAudioCodec: string | null;
  finalPixFmt?: string | null;
  finalFps?: number | null;
  finalAudioStreamCount?: number | null;
  finalOriginalAudioMuted?: boolean;
  finalSubtitlesBurned?: boolean;
  extractedAudioPath: string | null;
  transcript: ProjectTranscript | null;
  storySummary: string | null;
  storyAnalysis?: StoryAnalysis | null;
  characterVoices?: CharacterVoiceAssignment[];
  segments: RecapSegment[];
  subtitles?: SubtitleCueItem[];
  subtitleFilePath: string | null;
  subtitleUrl: string | null;
  combinedVoiceoverPath: string | null;
  combinedVoiceoverUrl: string | null;
  pipelineStages: PipelineStageState[];
  settings: StudioSettings;
}

export interface NaraVoiceOption {
  id: string;
  label: string;
  language: string;
  gender: 'Female' | 'Male';
  description: string;
}

export interface MaskedKeyStatus {
  configured: boolean;
  source: 'env' | 'settings' | 'none';
  maskedHint: string;
}

export type PreparationCheckId =
  | 'video_file'
  | 'video_playable'
  | 'ffmpeg'
  | 'storage'
  | 'api_config'
  | 'network';

export interface PreparationCheckItem {
  id: PreparationCheckId;
  label: string;
  ok: boolean;
  detail: string;
}

export interface PreparationReport {
  ready: boolean;
  checkedAt: string;
  checks: PreparationCheckItem[];
}

export interface SettingsStatusResponse {
  groq: {
    provider: 'Groq';
    keyStatus: MaskedKeyStatus;
    selectedModel: string;
    availableModels: string[];
    targetLanguage: 'Myanmar';
    pipelineReadyInPart1: false;
    costNote: string;
  };
  assemblyAi: {
    provider: 'AssemblyAI';
    keyStatus: MaskedKeyStatus;
    pipelineReadyInPart1: false;
    costNote: string;
  };
  naraMiniV1: {
    engineId: 'nara-mini-v1';
    engineName: 'Nara Mini v1';
    modelId: string;
    mode: 'local-onnx' | 'remote-endpoint';
    connectionState: 'CONNECTED' | 'NOT CONNECTED';
    endpointUrl: string;
    hfTokenStatus: MaskedKeyStatus;
    available: boolean;
    loaded: boolean;
    loadedVoiceId: string | null;
    weightsDetected: boolean;
    cachedVoices: string[];
    synthesisVerified: boolean;
    freeMemoryMb: number;
    freeStorageMb: number;
    insufficientResources: boolean;
    statusLabel: string;
    detail: string;
    costNote: string;
  };
  voices: NaraVoiceOption[];
  defaultVoiceId: string;
  ffmpeg: {
    available: boolean;
    ffprobeAvailable: boolean;
    version: string;
    costNote: string;
  };
}
