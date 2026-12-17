import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  PipelineStageState,
  RecapProject,
  StudioSettings,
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
      detail: 'မူရင်းဗီဒီယို အရွယ်အစား၊ မျက်နှာပြင်အချိုးနှင့် သိုလှောင်မှု စစ်ဆေးရန် စောင့်ဆိုင်းနေသည်...',
    },
    {
      id: 'sync_voiceover',
      label: 'အသံဖိုင် ချိန်ကိုက်ခြင်း',
      status: 'pending',
      detail: 'မူရင်းအသံကို ပိတ်ပြီး Nara Mini v1 မြန်မာအသံ ချိန်ကိုက်ရန် စောင့်ဆိုင်းနေသည်...',
    },
    {
      id: 'render_subtitles',
      label: 'စာတန်းထိုး ထည့်သွင်းခြင်း',
      status: 'pending',
      detail: 'Zawgyi-One စာတန်းထိုးလမ်းကြောင်း ပြင်ဆင်ရန် စောင့်ဆိုင်းနေသည်...',
    },
    {
      id: 'encode_mp4',
      label: 'MP4 ဗီဒီယို ဖန်တီးခြင်း',
      status: 'pending',
      detail: 'FFmpeg ဖြင့် H.264 / AAC MP4 ဖန်တီးရန် စောင့်ဆိုင်းနေသည်...',
    },
    {
      id: 'validate_mp4',
      label: 'နောက်ဆုံးဗီဒီယို စစ်ဆေးခြင်း',
      status: 'pending',
      detail: 'FFprobe ဖြင့် အရည်အသွေးနှင့် ကြာချိန် စစ်ဆေးရန် စောင့်ဆိုင်းနေသည်...',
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
      detail: 'AssemblyAI ဖြင့် စကားပြောစာသားပြောင်းရန် စောင့်ဆိုင်းနေသည်...',
    },
    {
      id: 'understand_story',
      label: 'ဇာတ်ကောင်စကားပြော စိစစ်ခြင်း',
      status: 'pending',
      detail: 'Groq ဖြင့် ဇာတ်ကောင်စကားပြောနှင့် အချိန်ကိုက် စိစစ်ရန် စောင့်ဆိုင်းနေသည်...',
    },
    {
      id: 'generate_recap',
      label: 'မြန်မာစကားပြော ဘာသာပြန်ခြင်း',
      status: 'pending',
      detail: 'သဘာဝကျသော မြန်မာစကားပြောသို့ ဘာသာပြန်ရန် စောင့်ဆိုင်းနေသည်...',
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
      detail: 'တိုင်းတာပြီး အချိန်ကိုက် မြန်မာ SRT စာတန်းထိုး ဖန်တီးရန် စောင့်ဆိုင်းနေသည်...',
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
    extractedAudioPath: raw.extractedAudioPath ?? null,
    transcript: raw.transcript ?? null,
    storySummary: raw.storySummary ?? null,
    segments: Array.isArray(raw.segments)
      ? raw.segments.map((seg) => ({
          ...seg,
          originalDurationSeconds:
            typeof seg.originalDurationSeconds === 'number'
              ? seg.originalDurationSeconds
              : Math.round(Math.max(0, seg.sourceEndSeconds - seg.sourceStartSeconds) * 1000) / 1000,
        }))
      : [],
    subtitleFilePath: raw.subtitleFilePath ?? null,
    subtitleUrl: raw.subtitleUrl ?? null,
    combinedVoiceoverPath: raw.combinedVoiceoverPath ?? null,
    combinedVoiceoverUrl: raw.combinedVoiceoverUrl ?? null,
    pipelineStages: normalizedStages,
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
    extractedAudioPath: null,
    transcript: null,
    storySummary: null,
    segments: [],
    subtitleFilePath: null,
    subtitleUrl: null,
    combinedVoiceoverPath: null,
    combinedVoiceoverUrl: null,
    pipelineStages: createInitialPipelineStages(),
    settings: params.settings,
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
      | 'extractedAudioPath'
      | 'transcript'
      | 'storySummary'
      | 'segments'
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
