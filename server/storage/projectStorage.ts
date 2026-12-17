import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  PipelineStageState,
  RecapProject,
  StudioSettings,
  SubtitleCueItem,
} from '../types.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
export const PROJECTS_ARTIFACTS_DIR = path.join(DATA_DIR, 'projects');
const PROJECTS_FILE = path.join(DATA_DIR, 'projects.json');

export function createPart3PendingStages(): PipelineStageState[] {
  return [
    {
      id: 'prepare_video',
      label: 'ဗီဒီယို ပြင်ဆင်ခြင်း',
      status: 'pending',
      detail: 'Part 3 တွင် မူရင်းဗီဒီယို အရွယ်အစားနှင့် မျက်နှာပြင်အချိုး စစ်ဆေးရန်...',
    },
    {
      id: 'sync_voiceover',
      label: 'အသံဖိုင် ချိန်ကိုက်ခြင်း',
      status: 'pending',
      detail: 'Part 3 တွင် မူရင်းအသံကို ပိတ်ပြီး Nara Mini v1 မြန်မာအသံ ချိန်ကိုက်ရန်...',
    },
    {
      id: 'render_subtitles',
      label: 'စာတန်းထိုး ထည့်သွင်းခြင်း',
      status: 'pending',
      detail: 'Part 3 တွင် Noto Sans Myanmar Unicode စာတန်းထိုး ထည့်သွင်းရန်...',
    },
    {
      id: 'encode_mp4',
      label: 'MP4 ဗီဒီယို ဖန်တီးခြင်း',
      status: 'pending',
      detail: 'Part 3 တွင် FFmpeg ဖြင့် H.264 / AAC MP4 ဖန်တီးရန်...',
    },
    {
      id: 'validate_mp4',
      label: 'နောက်ဆုံးဗီဒီယို စစ်ဆေးခြင်း',
      status: 'pending',
      detail: 'Part 3 တွင် FFprobe ဖြင့် အရည်အသွေး စစ်ဆေးရန်...',
    },
  ];
}

export function createInitialPipelineStages(): PipelineStageState[] {
  return [
    {
      id: 'upload',
      label: 'ဗီဒီယို တင်ခြင်း',
      status: 'completed',
      detail: 'မူရင်းဗီဒီယိုကို စတူဒီယိုတွင် သိမ်းဆည်းပြီးပါပြီ။',
    },
    {
      id: 'extract_audio',
      label: 'အသံဖိုင် ခွဲထုတ်ခြင်း',
      status: 'pending',
      detail: 'FFmpeg ဖြင့် အသံဖိုင် ခွဲထုတ်ရန် စောင့်ဆိုင်းနေသည်...',
    },
    {
      id: 'transcribe',
      label: 'စကားပြော စာသားပြောင်းခြင်း',
      status: 'pending',
      detail: 'AssemblyAI Universal-2 ဖြင့် စာသားပြောင်းရန် စောင့်ဆိုင်းနေသည်...',
    },
    {
      id: 'understand_story',
      label: 'ဇာတ်လမ်း စိစစ်ခြင်း',
      status: 'pending',
      detail: 'Groq ဖြင့် ဇာတ်ကောင်၊ Dialogue နှင့် Action Scene များ စိစစ်ရန်...',
    },
    {
      id: 'generate_recap',
      label: 'မြန်မာ Recap စာသား ဖန်တီးခြင်း',
      status: 'pending',
      detail: 'နေ့စဉ်သုံး မြန်မာစကားပြော Recap Script ရေးသားရန်...',
    },
    {
      id: 'generate_voiceover',
      label: 'Nara Mini အသံသွင်းခြင်း',
      status: 'pending',
      detail: 'Nara Mini v1 ဖြင့် မြန်မာအသံထုတ်လုပ်ရန် စောင့်ဆိုင်းနေသည်...',
    },
    {
      id: 'create_subtitles',
      label: 'စာတန်းထိုး ဖန်တီးခြင်း',
      status: 'pending',
      detail: 'Noto Sans Myanmar Unicode စာတန်းထိုး ဖန်တီးရန်...',
    },
    ...createPart3PendingStages(),
  ];
}

export function ensureStorageDirectories(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, {recursive: true});
  }
  if (!fs.existsSync(PROJECTS_ARTIFACTS_DIR)) {
    fs.mkdirSync(PROJECTS_ARTIFACTS_DIR, {recursive: true});
  }
}

export function getProjectArtifactDir(projectId: string): string {
  ensureStorageDirectories();
  const safeId = path.basename(projectId);
  const resolved = path.resolve(PROJECTS_ARTIFACTS_DIR, safeId);
  if (!resolved.startsWith(PROJECTS_ARTIFACTS_DIR + path.sep)) {
    throw new Error('Invalid project artifact directory.');
  }
  if (!fs.existsSync(resolved)) {
    fs.mkdirSync(resolved, {recursive: true});
  }
  return resolved;
}

export function resolveSafeUploadPath(storedFilename: string): string | null {
  if (!storedFilename || storedFilename.includes('\0')) {
    return null;
  }
  const safeName = path.basename(storedFilename);
  const resolved = path.resolve(UPLOADS_DIR, safeName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

export function resolveSafeProjectArtifactPath(
  projectId: string,
  targetPath: string | null | undefined,
): string | null {
  if (!targetPath || targetPath.includes('\0')) {
    return null;
  }
  const baseDir = getProjectArtifactDir(projectId);
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function normalizeProject(raw: Partial<RecapProject>): RecapProject {
  const existingStages = Array.isArray(raw.pipelineStages) ? raw.pipelineStages : [];
  let normalizedStages: PipelineStageState[];
  if (existingStages.length === 12) {
    normalizedStages = existingStages;
  } else if (existingStages.length === 7) {
    normalizedStages = [...existingStages, ...createPart3PendingStages()];
  } else {
    normalizedStages = createInitialPipelineStages();
  }

  const subtitles: SubtitleCueItem[] = Array.isArray(raw.subtitles)
    ? raw.subtitles.map((cue, idx) => ({
        id: typeof cue?.id === 'string' && cue.id ? cue.id : crypto.randomUUID(),
        index: typeof cue?.index === 'number' ? cue.index : idx,
        startSeconds: Number(cue?.startSeconds ?? 0),
        endSeconds: Number(cue?.endSeconds ?? 0),
        text: String(cue?.text ?? ''),
        segmentId: cue?.segmentId ?? null,
      }))
    : [];

  return {
    ...(raw as RecapProject),
    width: typeof raw.width === 'number' ? raw.width : null,
    height: typeof raw.height === 'number' ? raw.height : null,
    thumbnailPath: raw.thumbnailPath ?? null,
    thumbnailUrl: raw.thumbnailUrl ?? null,
    errorMessage: raw.errorMessage ?? null,
    finalMp4Path: raw.finalMp4Path ?? null,
    finalMp4Url: raw.finalMp4Url ?? null,
    finalDownloadUrl: raw.finalDownloadUrl ?? null,
    finalVideoDurationSeconds: raw.finalVideoDurationSeconds ?? null,
    finalFileSize: raw.finalFileSize ?? null,
    finalWidth: raw.finalWidth ?? null,
    finalHeight: raw.finalHeight ?? null,
    finalVideoCodec: raw.finalVideoCodec ?? null,
    finalAudioCodec: raw.finalAudioCodec ?? null,
    finalPixFmt: raw.finalPixFmt ?? null,
    finalFps: raw.finalFps ?? null,
    finalAudioStreamCount: raw.finalAudioStreamCount ?? null,
    finalOriginalAudioMuted: raw.finalOriginalAudioMuted ?? false,
    finalSubtitlesBurned: raw.finalSubtitlesBurned ?? false,
    extractedAudioPath: raw.extractedAudioPath ?? null,
    transcript: raw.transcript ?? null,
    storySummary: raw.storySummary ?? null,
    storyAnalysis: raw.storyAnalysis ?? null,
    characterVoices: Array.isArray(raw.characterVoices) ? raw.characterVoices : [],
    segments: Array.isArray(raw.segments)
      ? raw.segments.map((seg) => ({
          ...seg,
          sceneType: seg.sceneType ?? (seg.isNonDialogueScene ? 'action' : 'dialogue'),
          characterLabel: seg.characterLabel ?? null,
          speakingTone: seg.speakingTone ?? null,
          voiceId: seg.voiceId ?? null,
          originalDurationSeconds:
            typeof seg.originalDurationSeconds === 'number'
              ? seg.originalDurationSeconds
              : Math.round(Math.max(0, seg.sourceEndSeconds - seg.sourceStartSeconds) * 1000) / 1000,
        }))
      : [],
    subtitles,
    subtitleFilePath: raw.subtitleFilePath ?? null,
    subtitleUrl: raw.subtitleUrl ?? null,
    combinedVoiceoverPath: raw.combinedVoiceoverPath ?? null,
    combinedVoiceoverUrl: raw.combinedVoiceoverUrl ?? null,
    pipelineStages: normalizedStages,
    settings: {
      ...(raw.settings as StudioSettings),
      subtitleOutline: raw.settings?.subtitleOutline ?? 'medium',
      subtitlePosition: raw.settings?.subtitlePosition ?? 'bottom',
    },
  };
}

function readProjectsFile(): RecapProject[] {
  ensureStorageDirectories();
  if (!fs.existsSync(PROJECTS_FILE)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(PROJECTS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((item) => normalizeProject(item as Partial<RecapProject>))
      : [];
  } catch {
    return [];
  }
}

function writeProjectsFile(projects: RecapProject[]): void {
  ensureStorageDirectories();
  fs.writeFileSync(PROJECTS_FILE, JSON.stringify(projects, null, 2), 'utf8');
}

export function listProjects(): RecapProject[] {
  const projects = readProjectsFile();
  return projects.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
}

export function getProjectById(id: string): RecapProject | null {
  const projects = readProjectsFile();
  return projects.find((project) => project.id === id) ?? null;
}

export function createProject(params: {
  id?: string;
  title: string;
  filename: string;
  storedFilename: string;
  mimeType: string;
  fileSize: number;
  durationSeconds: number;
  width?: number | null;
  height?: number | null;
  thumbnailPath?: string | null;
  settings: StudioSettings;
}): RecapProject {
  const id = params.id || crypto.randomUUID();
  const now = new Date().toISOString();
  const project: RecapProject = {
    id,
    title: params.title,
    filename: params.filename,
    storedFilename: params.storedFilename,
    mimeType: params.mimeType,
    fileSize: params.fileSize,
    durationSeconds: params.durationSeconds,
    width: params.width ?? null,
    height: params.height ?? null,
    thumbnailPath: params.thumbnailPath ?? null,
    thumbnailUrl: params.thumbnailPath ? `/api/projects/${id}/thumbnail` : null,
    videoUrl: `/api/projects/${id}/video`,
    createdAt: now,
    updatedAt: now,
    status: 'uploaded',
    statusNote: 'ဗီဒီယို တင်ပြီးပါပြီ။ ဇာတ်လမ်းစိစစ်မှု စတင်ရန် အသင့်ဖြစ်နေပါပြီ။',
    errorMessage: null,
    finalMp4Path: null,
    finalMp4Url: null,
    finalDownloadUrl: null,
    finalVideoDurationSeconds: null,
    finalFileSize: null,
    finalWidth: null,
    finalHeight: null,
    finalVideoCodec: null,
    finalAudioCodec: null,
    finalPixFmt: null,
    finalFps: null,
    finalAudioStreamCount: null,
    finalOriginalAudioMuted: false,
    finalSubtitlesBurned: false,
    extractedAudioPath: null,
    transcript: null,
    storySummary: null,
    storyAnalysis: null,
    characterVoices: [],
    segments: [],
    subtitles: [],
    subtitleFilePath: null,
    subtitleUrl: null,
    combinedVoiceoverPath: null,
    combinedVoiceoverUrl: null,
    pipelineStages: createInitialPipelineStages(),
    settings: {
      ...params.settings,
      subtitleOutline: params.settings.subtitleOutline ?? 'medium',
      subtitlePosition: params.settings.subtitlePosition ?? 'bottom',
    },
  };
  const projects = readProjectsFile();
  projects.unshift(project);
  writeProjectsFile(projects);
  return project;
}

export function updateProject(
  id: string,
  patch: Partial<
    Pick<
      RecapProject,
      | 'title'
      | 'status'
      | 'statusNote'
      | 'errorMessage'
      | 'durationSeconds'
      | 'width'
      | 'height'
      | 'thumbnailPath'
      | 'thumbnailUrl'
      | 'finalMp4Path'
      | 'finalMp4Url'
      | 'finalDownloadUrl'
      | 'finalVideoDurationSeconds'
      | 'finalFileSize'
      | 'finalWidth'
      | 'finalHeight'
      | 'finalVideoCodec'
      | 'finalAudioCodec'
      | 'finalPixFmt'
      | 'finalFps'
      | 'finalAudioStreamCount'
      | 'finalOriginalAudioMuted'
      | 'finalSubtitlesBurned'
      | 'extractedAudioPath'
      | 'transcript'
      | 'storySummary'
      | 'storyAnalysis'
      | 'characterVoices'
      | 'segments'
      | 'subtitles'
      | 'subtitleFilePath'
      | 'subtitleUrl'
      | 'combinedVoiceoverPath'
      | 'combinedVoiceoverUrl'
      | 'pipelineStages'
      | 'settings'
    >
  >,
): RecapProject | null {
  const projects = readProjectsFile();
  const index = projects.findIndex((p) => p.id === id);
  if (index === -1) {
    return null;
  }
  const existing = projects[index];
  const updated: RecapProject = {
    ...existing,
    ...patch,
    settings: patch.settings ? {...existing.settings, ...patch.settings} : existing.settings,
    updatedAt: new Date().toISOString(),
  };
  projects[index] = updated;
  writeProjectsFile(projects);
  return updated;
}

export function deleteProject(id: string): boolean {
  const projects = readProjectsFile();
  const target = projects.find((p) => p.id === id);
  if (!target) {
    return false;
  }
  const remaining = projects.filter((p) => p.id !== id);
  writeProjectsFile(remaining);

  const filePath = resolveSafeUploadPath(target.storedFilename);
  if (filePath && fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // Ignore unlink failure if file already removed
    }
  }

  const artifactDir = path.resolve(PROJECTS_ARTIFACTS_DIR, path.basename(id));
  if (
    artifactDir.startsWith(PROJECTS_ARTIFACTS_DIR + path.sep) &&
    fs.existsSync(artifactDir)
  ) {
    try {
      fs.rmSync(artifactDir, {recursive: true, force: true});
    } catch {
      // Ignore cleanup errors
    }
  }
  return true;
}

const INTERRUPTED_STATUSES = new Set([
  'queued',
  'extracting_audio',
  'transcribing',
  'understanding',
  'scripting',
  'synthesizing',
  'subtitling',
  'rendering',
]);

/**
 * Cleans up leftover temporary render/audio files and recovers projects
 * that were mid-processing if the app/server restarted unexpectedly.
 */
export function recoverInterruptedProjects(): number {
  const projects = readProjectsFile();
  let recoveredCount = 0;

  const updated = projects.map((project) => {
    const artifactDir = path.resolve(PROJECTS_ARTIFACTS_DIR, path.basename(project.id));
    if (fs.existsSync(artifactDir)) {
      try {
        for (const entry of fs.readdirSync(artifactDir)) {
          if (entry.endsWith('.tmp.mp4') || entry.endsWith('.tempo.wav')) {
            try {
              fs.unlinkSync(path.join(artifactDir, entry));
            } catch {
              // ignore individual temp cleanup error
            }
          }
        }
      } catch {
        // ignore directory scan error
      }
    }

    if (!INTERRUPTED_STATUSES.has(project.status)) {
      return project;
    }

    recoveredCount++;
    const hasCompletedMp4 =
      Boolean(project.finalMp4Path) &&
      fs.existsSync(project.finalMp4Path!) &&
      fs.statSync(project.finalMp4Path!).size > 0;

    if (hasCompletedMp4) {
      return {
        ...project,
        status: 'completed' as const,
        statusNote: 'ဆာဗာ ပြန်လည်စတင်ပြီးနောက် နောက်ဆုံး MP4 ဖိုင်ကို ပြန်လည်ရယူပြီးပါပြီ။',
        errorMessage: null,
        updatedAt: new Date().toISOString(),
      };
    }

    const hasPart2Outputs =
      Boolean(project.combinedVoiceoverPath) &&
      fs.existsSync(project.combinedVoiceoverPath!) &&
      project.segments.length > 0;

    const resetStages = project.pipelineStages.map((st, idx) => {
      if (hasPart2Outputs && idx < 7) {
        return st.status === 'in_progress'
          ? {...st, status: 'completed' as const}
          : st;
      }
      if (st.status === 'in_progress') {
        return {
          ...st,
          status: 'pending' as const,
          detail: 'App/Server ပြန်လည်စတင်သဖြင့် ပြန်လည်လုပ်ဆောင်ရန် အသင့်ဖြစ်နေပါသည်။',
        };
      }
      return st;
    });

    if (hasPart2Outputs) {
      return {
        ...project,
        status: 'ready_for_render' as const,
        statusNote:
          'App ပြန်လည်စတင်ပြီးနောက် Part 2 ဒေတာများကို ပြန်လည်ရယူပြီး 720×1280 Render လုပ်ရန် အသင့်ဖြစ်နေပါပြီ။',
        errorMessage: null,
        pipelineStages: resetStages,
        updatedAt: new Date().toISOString(),
      };
    }

    return {
      ...project,
      status: 'uploaded' as const,
      statusNote:
        'လုပ်ဆောင်နေစဉ် App ပိတ်သွားသဖြင့် ပြန်လည်စတင်ရန် အသင့်အနေအထားသို့ ပြန်လည်ရယူပြီးပါပြီ။',
      errorMessage: null,
      pipelineStages: resetStages,
      updatedAt: new Date().toISOString(),
    };
  });

  if (recoveredCount > 0) {
    writeProjectsFile(updated);
  }
  return recoveredCount;
}
