import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, {type NextFunction, type Request, type Response} from 'express';
import multer from 'multer';
import {
  generateVideoThumbnail,
  getFfmpegStatus,
  probeVideoDuration,
  probeVideoMediaInfo,
  validateFinalMp4,
} from '../services/ffmpegService.ts';
import {getGroqServiceInfo, testGroqConnection} from '../services/groqRecapService.ts';
import {
  isProjectProcessing,
  reassembleAudioAndSubtitlesFromSegments,
  runAudioExtractionOnly,
  runRecapPipelinePart2,
  runRenderPipelinePart3Only,
  runSingleSegmentRedub,
  runVoiceoverAndSubtitlesRegen,
} from '../services/pipelineService.ts';
import {runPreparationChecks} from '../services/preparationService.ts';
import {
  ALLOWED_SUBTITLE_COLORS,
  writeSubtitlesSrtFromCues,
} from '../services/subtitleService.ts';
import {
  getTranscriptionServiceInfo,
  testAssemblyAiConnection,
} from '../services/transcriptionService.ts';
import {
  NARA_MINI_VOICES,
  assertVerifiedNaraVoice,
  getNaraModelStatus,
  isVerifiedNaraVoice,
  resetNaraEndpointVerification,
  testNaraConnection,
  testNaraVoiceSynthesis,
} from '../services/ttsService.ts';
import {
  UPLOADS_DIR,
  createProject,
  deleteProject,
  ensureStorageDirectories,
  getProjectArtifactDir,
  getProjectById,
  listProjects,
  resolveSafeProjectArtifactPath,
  resolveSafeUploadPath,
  updateProject,
} from '../storage/projectStorage.ts';
import {
  getPreferences,
  saveApiKeys,
  savePreferences,
} from '../storage/secretStorage.ts';
import type {
  CharacterVoiceAssignment,
  StudioSettings,
  SubtitleColor,
  SubtitleCueItem,
  SubtitleFontSize,
  SubtitleOutline,
  SubtitlePosition,
} from '../types.ts';
import {logger} from '../utils/logger.ts';

ensureStorageDirectories();

const MAX_VIDEO_BYTES = 500 * 1024 * 1024; // 500 MB
const ALLOWED_EXTENSIONS = new Set(['.mp4', '.mov', '.mkv']);
const ALLOWED_MIME_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/x-matroska',
  'video/matroska',
  'video/x-m4v',
  'application/octet-stream',
]);

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureStorageDirectories();
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.mp4';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const uploadMiddleware = multer({
  storage: uploadStorage,
  limits: {
    fileSize: MAX_VIDEO_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = file.mimetype.toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error('ပံ့ပိုးမထားသော ဖိုင်အမျိုးအစား ဖြစ်ပါသည်။ MP4, MOV သို့မဟုတ် MKV ဗီဒီယိုကို ရွေးချယ်ပါ။'));
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(mime)) {
      cb(new Error('ပံ့ပိုးမထားသော ဗီဒီယို MIME အမျိုးအစား ဖြစ်ပါသည်။ MP4, MOV နှင့် MKV ဗီဒီယိုများကိုသာ ခွင့်ပြုပါသည်။'));
      return;
    }
    cb(null, true);
  },
});

function sanitizeSettings(
  raw: Partial<StudioSettings> | undefined,
  fallbackVoiceId: string,
): StudioSettings {
  const voiceId =
    typeof raw?.voiceId === 'string' && isVerifiedNaraVoice(raw.voiceId)
      ? raw.voiceId
      : isVerifiedNaraVoice(fallbackVoiceId)
        ? fallbackVoiceId
        : NARA_MINI_VOICES[0].id;

  const rawSpeed = Number(raw?.speechSpeed);
  const speechSpeed = Number.isFinite(rawSpeed)
    ? Math.min(1.5, Math.max(0.75, Math.round(rawSpeed * 100) / 100))
    : 1.0;

  const fontSize: SubtitleFontSize =
    raw?.subtitleFontSize === 'small' ||
    raw?.subtitleFontSize === 'medium' ||
    raw?.subtitleFontSize === 'large'
      ? raw.subtitleFontSize
      : 'medium';

  const subtitleColor: SubtitleColor = ALLOWED_SUBTITLE_COLORS.includes(
    raw?.subtitleColor as SubtitleColor,
  )
    ? (raw?.subtitleColor as SubtitleColor)
    : '#FFFFFF';

  const subtitleOutline: SubtitleOutline =
    raw?.subtitleOutline === 'thin' ||
    raw?.subtitleOutline === 'medium' ||
    raw?.subtitleOutline === 'thick'
      ? raw.subtitleOutline
      : 'medium';

  const subtitlePosition: SubtitlePosition =
    raw?.subtitlePosition === 'bottom' ||
    raw?.subtitlePosition === 'middle' ||
    raw?.subtitlePosition === 'top'
      ? raw.subtitlePosition
      : 'bottom';

  return {
    language: 'my',
    ttsEngine: 'nara-mini-v1',
    voiceId,
    speechSpeed,
    subtitlesEnabled: typeof raw?.subtitlesEnabled === 'boolean' ? raw.subtitlesEnabled : true,
    subtitleFontSize: fontSize,
    subtitleColor,
    subtitleOutline,
    subtitlePosition,
  };
}

function deriveTitleFromFilename(filename: string): string {
  const base = path.basename(filename, path.extname(filename)).trim();
  return base || 'အမည်မသတ်မှတ်ရသေးသော ဗီဒီယို';
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({ok: true, app: 'NT Recap', phase: 'Part 3'});
  });

  router.get('/system/prepare', async (_req: Request, res: Response) => {
    const report = await runPreparationChecks(null);
    res.json(report);
  });

  // Projects
  router.get('/projects', (_req: Request, res: Response) => {
    res.json({projects: listProjects()});
  });

  router.get('/projects/:id', (req: Request, res: Response) => {
    const project = getProjectById(String(req.params.id));
    if (!project) {
      res.status(404).json({error: 'ပရောဂျက်ကို ရှာမတွေ့ပါ။'});
      return;
    }
    res.json({project});
  });

  router.post(
    '/projects/upload',
    (req: Request, res: Response, next: NextFunction) => {
      uploadMiddleware.single('video')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            res.status(400).json({
              error: 'ဗီဒီယိုဖိုင်သည် 500 MB ကန့်သတ်ချက်ထက် ကျော်လွန်နေပါသည်။',
            });
            return;
          }
          res.status(400).json({error: err.message});
          return;
        }
        if (err instanceof Error) {
          res.status(400).json({error: err.message});
          return;
        }
        next();
      });
    },
    async (req: Request, res: Response) => {
      const file = req.file;
      if (!file) {
        res.status(400).json({error: 'ဗီဒီယိုဖိုင် မရရှိပါ။'});
        return;
      }

      if (file.size <= 0) {
        try {
          fs.unlinkSync(file.path);
        } catch {
          // ignore
        }
        res.status(400).json({error: 'တင်လိုက်သော ဗီဒီယိုဖိုင်သည် ဗလာဖြစ်နေပါသည်။'});
        return;
      }

      let parsedSettings: Partial<StudioSettings> | undefined;
      if (typeof req.body?.settings === 'string') {
        try {
          parsedSettings = JSON.parse(req.body.settings) as Partial<StudioSettings>;
        } catch {
          parsedSettings = undefined;
        }
      }

      const prefs = getPreferences();
      const settings = sanitizeSettings(parsedSettings, prefs.defaultVoiceId);

      const clientDuration = Number(req.body?.durationSeconds);
      let probedInfo: Awaited<ReturnType<typeof probeVideoMediaInfo>> | null = null;
      try {
        probedInfo = await probeVideoMediaInfo(file.path);
      } catch {
        probedInfo = null;
      }

      if (
        !probedInfo ||
        !probedInfo.videoCodec ||
        probedInfo.width <= 0 ||
        probedInfo.height <= 0
      ) {
        try {
          fs.unlinkSync(file.path);
        } catch {
          // ignore
        }
        logger.warn('Upload', 'Rejected unreadable video upload', {
          filename: path.basename(file.originalname),
        });
        res.status(400).json({
          error:
            'ဤဗီဒီယိုဖိုင်ကို ဖတ်၍မရပါ (Video stream ပျက်စီးနေသည် သို့မဟုတ် ဖော်မတ် မမှန်ကန်ပါ)။',
        });
        return;
      }

      const fallbackDuration = await probeVideoDuration(file.path);
      const durationSeconds =
        probedInfo.durationSeconds > 0
          ? probedInfo.durationSeconds
          : fallbackDuration > 0
            ? fallbackDuration
            : Number.isFinite(clientDuration) && clientDuration > 0
              ? Math.round(clientDuration * 10) / 10
              : 0;

      const replaceProjectId =
        typeof req.body?.replaceProjectId === 'string' && req.body.replaceProjectId.trim()
          ? req.body.replaceProjectId.trim()
          : null;

      if (replaceProjectId) {
        deleteProject(replaceProjectId);
      }

      const ext = path.extname(file.originalname).toLowerCase();
      const normalizedMime =
        ext === '.mov'
          ? 'video/quicktime'
          : ext === '.mkv'
            ? 'video/x-matroska'
            : file.mimetype === 'application/octet-stream'
              ? 'video/mp4'
              : file.mimetype;

      const projectId = crypto.randomUUID();
      const artifactDir = getProjectArtifactDir(projectId);
      const thumbPath = await generateVideoThumbnail(
        file.path,
        path.join(artifactDir, 'thumbnail.jpg'),
      );

      const project = createProject({
        id: projectId,
        title: deriveTitleFromFilename(file.originalname),
        filename: path.basename(file.originalname),
        storedFilename: file.filename,
        mimeType: normalizedMime,
        fileSize: file.size,
        durationSeconds,
        width: probedInfo.width,
        height: probedInfo.height,
        thumbnailPath: thumbPath,
        settings,
      });

      logger.info('Upload', 'Video project imported successfully', {
        projectId: project.id,
        width: probedInfo.width,
        height: probedInfo.height,
        durationSeconds,
      });

      res.status(201).json({project});
    },
  );

  router.get('/projects/:id/prepare', async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const project = getProjectById(id);
    if (!project) {
      res.status(404).json({error: 'ပရောဂျက်ကို ရှာမတွေ့ပါ။'});
      return;
    }
    const report = await runPreparationChecks(id);
    res.json(report);
  });

  router.get('/projects/:id/thumbnail', (req: Request, res: Response) => {
    const project = getProjectById(String(req.params.id));
    if (!project || !project.thumbnailPath) {
      res.status(404).json({error: 'ဗီဒီယို Thumbnail မတွေ့ရှိပါ။'});
      return;
    }
    const safePath = resolveSafeProjectArtifactPath(project.id, project.thumbnailPath);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({error: 'ဗီဒီယို Thumbnail ဖိုင် မရှိပါ။'});
      return;
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.sendFile(safePath);
  });

  router.get('/projects/:id/video', (req: Request, res: Response) => {
    const project = getProjectById(String(req.params.id));
    if (!project) {
      res.status(404).json({error: 'ပရောဂျက်ကို ရှာမတွေ့ပါ။'});
      return;
    }

    const filePath = resolveSafeUploadPath(project.storedFilename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({error: 'ဆာဗာပေါ်တွင် ဗီဒီယိုဖိုင်ကို ရှာမတွေ့ပါ။'});
      return;
    }

    const stat = fs.statSync(filePath);
    const total = stat.size;
    const range = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', project.mimeType || 'video/mp4');

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = Number.parseInt(parts[0] ?? '0', 10);
      const end = parts[1] ? Number.parseInt(parts[1], 10) : total - 1;

      if (
        Number.isNaN(start) ||
        Number.isNaN(end) ||
        start < 0 ||
        end >= total ||
        start > end
      ) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }

      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', chunkSize);
      fs.createReadStream(filePath, {start, end}).pipe(res);
      return;
    }

    res.setHeader('Content-Length', total);
    fs.createReadStream(filePath).pipe(res);
  });

  router.patch('/projects/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = getProjectById(id);
    if (!existing) {
      res.status(404).json({error: 'ပရောဂျက်ကို ရှာမတွေ့ပါ။'});
      return;
    }

    const body = (req.body ?? {}) as {
      title?: unknown;
      durationSeconds?: unknown;
      settings?: Partial<StudioSettings>;
      characterVoices?: Array<{
        speakerId?: unknown;
        characterLabel?: unknown;
        role?: unknown;
        gender?: unknown;
        relationship?: unknown;
        voiceId?: unknown;
      }>;
      segmentEdits?: Array<{
        id: string;
        burmeseText?: string;
        voiceId?: string;
        characterLabel?: string;
        timelineStartSeconds?: number;
        timelineEndSeconds?: number;
      }>;
      deleteSegmentIds?: string[];
      subtitleCues?: Array<{
        id?: unknown;
        startSeconds?: unknown;
        endSeconds?: unknown;
        text?: unknown;
        segmentId?: unknown;
      }>;
    };

    const nextTitle =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 120)
        : existing.title;

    const nextDuration =
      typeof body.durationSeconds === 'number' &&
      Number.isFinite(body.durationSeconds) &&
      body.durationSeconds > 0
        ? Math.round(body.durationSeconds * 10) / 10
        : existing.durationSeconds;

    if (body.settings?.voiceId !== undefined) {
      try {
        assertVerifiedNaraVoice(String(body.settings.voiceId));
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Voice မမှန်ကန်ပါ။'});
        return;
      }
    }

    const nextSettings = body.settings
      ? sanitizeSettings({...existing.settings, ...body.settings}, existing.settings.voiceId)
      : existing.settings;

    // 1) Handle character voice assignments update (strict validation — NO silent fallback)
    let nextCharacterVoices: CharacterVoiceAssignment[] | undefined = existing.characterVoices;
    const updatedSpeakerVoiceMap = new Map<string, {voiceId: string; label?: string}>();

    if (Array.isArray(body.characterVoices)) {
      const existingBySpeaker = new Map(
        (existing.characterVoices ?? []).map((cv) => [cv.speakerId, cv]),
      );
      const parsedList: CharacterVoiceAssignment[] = [];
      for (const item of body.characterVoices) {
        const speakerId = typeof item?.speakerId === 'string' ? item.speakerId.trim() : '';
        const rawVoice = typeof item?.voiceId === 'string' ? item.voiceId.trim() : '';
        if (!speakerId) continue;
        try {
          const verified = assertVerifiedNaraVoice(rawVoice);
          const prev = existingBySpeaker.get(speakerId);
          const characterLabel =
            typeof item?.characterLabel === 'string' && item.characterLabel.trim()
              ? item.characterLabel.trim()
              : prev?.characterLabel || `ဇာတ်ကောင် ${speakerId}`;
          parsedList.push({
            speakerId,
            characterLabel,
            role:
              typeof item?.role === 'string' && item.role.trim()
                ? item.role.trim()
                : prev?.role || 'ဇာတ်ကောင်',
            gender:
              item?.gender === 'Female' || item?.gender === 'Male' || item?.gender === 'Unknown'
                ? item.gender
                : prev?.gender ?? 'Unknown',
            relationship:
              typeof item?.relationship === 'string' && item.relationship.trim()
                ? item.relationship.trim()
                : prev?.relationship,
            voiceId: verified.id,
            utteranceCount: prev?.utteranceCount,
          });
          updatedSpeakerVoiceMap.set(speakerId, {voiceId: verified.id, label: characterLabel});
        } catch (err) {
          res.status(400).json({error: err instanceof Error ? err.message : 'Character voice မမှန်ကန်ပါ။'});
          return;
        }
      }
      nextCharacterVoices = parsedList;
    }

    let nextSegments = [...existing.segments];
    let timelineNeedsReassemble = false;

    if (updatedSpeakerVoiceMap.size > 0) {
      nextSegments = nextSegments.map((seg) => {
        if (!seg.speakerId || !updatedSpeakerVoiceMap.has(seg.speakerId)) {
          return seg;
        }
        const mapped = updatedSpeakerVoiceMap.get(seg.speakerId)!;
        return {
          ...seg,
          voiceId: mapped.voiceId,
          characterLabel: mapped.label ?? seg.characterLabel,
        };
      });
    }

    // 2) Handle segment deletions
    if (Array.isArray(body.deleteSegmentIds) && body.deleteSegmentIds.length > 0) {
      const deleteSet = new Set(body.deleteSegmentIds.filter((s) => typeof s === 'string'));
      for (const seg of nextSegments) {
        if (deleteSet.has(seg.id) && seg.audioFilePath) {
          const safeSegAudio = resolveSafeProjectArtifactPath(id, seg.audioFilePath);
          if (safeSegAudio && fs.existsSync(safeSegAudio)) {
            try {
              fs.unlinkSync(safeSegAudio);
            } catch {
              // ignore cleanup errors
            }
          }
        }
      }
      const beforeCount = nextSegments.length;
      nextSegments = nextSegments.filter((seg) => !deleteSet.has(seg.id));
      if (nextSegments.length !== beforeCount) {
        timelineNeedsReassemble = true;
      }
    }

    // 3) Handle per-segment edits (text, voiceId, timing, characterLabel)
    if (Array.isArray(body.segmentEdits) && body.segmentEdits.length > 0) {
      const editMap = new Map<
        string,
        {
          burmeseText?: string;
          voiceId?: string;
          characterLabel?: string;
          timelineStartSeconds?: number;
          timelineEndSeconds?: number;
        }
      >();
      for (const item of body.segmentEdits) {
        if (typeof item?.id !== 'string') continue;
        if (typeof item.voiceId === 'string' && item.voiceId.trim()) {
          try {
            assertVerifiedNaraVoice(item.voiceId);
          } catch (err) {
            res.status(400).json({error: err instanceof Error ? err.message : 'Segment voice မမှန်ကန်ပါ။'});
            return;
          }
        }
        editMap.set(item.id, item);
      }

      nextSegments = nextSegments.map((seg) => {
        const edit = editMap.get(seg.id);
        if (!edit) return seg;
        const nextText =
          typeof edit.burmeseText === 'string' && edit.burmeseText.trim()
            ? edit.burmeseText.trim()
            : seg.burmeseText;
        const nextVoice =
          typeof edit.voiceId === 'string' && edit.voiceId.trim()
            ? assertVerifiedNaraVoice(edit.voiceId).id
            : seg.voiceId;
        const nextLabel =
          typeof edit.characterLabel === 'string' && edit.characterLabel.trim()
            ? edit.characterLabel.trim()
            : seg.characterLabel;

        let nextStart = seg.timelineStartSeconds;
        let nextEnd = seg.timelineEndSeconds;
        if (
          typeof edit.timelineStartSeconds === 'number' &&
          Number.isFinite(edit.timelineStartSeconds) &&
          edit.timelineStartSeconds >= 0
        ) {
          const rounded = Math.round(edit.timelineStartSeconds * 1000) / 1000;
          if (Math.abs(rounded - seg.timelineStartSeconds) > 0.005) {
            nextStart = rounded;
            timelineNeedsReassemble = true;
          }
        }
        if (
          typeof edit.timelineEndSeconds === 'number' &&
          Number.isFinite(edit.timelineEndSeconds) &&
          edit.timelineEndSeconds > nextStart + 0.1
        ) {
          const roundedEnd = Math.round(edit.timelineEndSeconds * 1000) / 1000;
          if (Math.abs(roundedEnd - seg.timelineEndSeconds) > 0.005) {
            nextEnd = roundedEnd;
            timelineNeedsReassemble = true;
          }
        }
        if (nextEnd <= nextStart) {
          nextEnd = Math.round((nextStart + Math.max(0.25, seg.audioDurationSeconds || 1.0)) * 1000) / 1000;
        }

        return {
          ...seg,
          burmeseText: nextText,
          voiceId: nextVoice,
          characterLabel: nextLabel,
          timelineStartSeconds: nextStart,
          timelineEndSeconds: nextEnd,
        };
      });
    }

    let nextSubtitles = existing.subtitles;
    let nextSubtitleFilePath = existing.subtitleFilePath;
    let nextSubtitleUrl = existing.subtitleUrl;
    let nextCombinedVoiceoverPath = existing.combinedVoiceoverPath;
    let nextCombinedVoiceoverUrl = existing.combinedVoiceoverUrl;

    if (timelineNeedsReassemble) {
      const syncedPatch = await reassembleAudioAndSubtitlesFromSegments(id, nextSegments);
      nextSegments = syncedPatch.segments ?? nextSegments;
      nextCombinedVoiceoverPath = syncedPatch.combinedVoiceoverPath ?? null;
      nextCombinedVoiceoverUrl = syncedPatch.combinedVoiceoverUrl ?? null;
      nextSubtitles = syncedPatch.subtitles ?? [];
      nextSubtitleFilePath = syncedPatch.subtitleFilePath ?? null;
      nextSubtitleUrl = syncedPatch.subtitleUrl ?? null;
    }

    if (Array.isArray(body.subtitleCues)) {
      const rawCues: SubtitleCueItem[] = body.subtitleCues
        .map((c, idx) => {
          const text = typeof c?.text === 'string' ? c.text.trim() : '';
          const startNum = Number(c?.startSeconds);
          const endNum = Number(c?.endSeconds);
          const startSeconds = Number.isFinite(startNum) ? Math.max(0, startNum) : 0;
          const endSeconds = Number.isFinite(endNum)
            ? Math.max(startSeconds + 0.2, endNum)
            : startSeconds + 1.5;
          return {
            id:
              typeof c?.id === 'string' && c.id.trim()
                ? c.id.trim()
                : crypto.randomUUID(),
            index: idx,
            startSeconds,
            endSeconds,
            text,
            segmentId: typeof c?.segmentId === 'string' ? c.segmentId : null,
          };
        })
        .filter((c) => c.text.length > 0);

      const subtitlePath = path.join(getProjectArtifactDir(id), 'subtitles.srt');
      const srtResult = writeSubtitlesSrtFromCues(rawCues, subtitlePath);
      nextSubtitles = srtResult.cues;
      nextSubtitleFilePath = srtResult.outputSrtPath;
      nextSubtitleUrl = `/api/projects/${id}/subtitles`;
    }

    const updated = updateProject(id, {
      title: nextTitle,
      durationSeconds: nextDuration,
      settings: nextSettings,
      characterVoices: nextCharacterVoices,
      segments: nextSegments,
      combinedVoiceoverPath: nextCombinedVoiceoverPath,
      combinedVoiceoverUrl: nextCombinedVoiceoverUrl,
      subtitles: nextSubtitles,
      subtitleFilePath: nextSubtitleFilePath,
      subtitleUrl: nextSubtitleUrl,
    });

    res.json({project: updated});
  });

  function buildSafeDispositionFilename(title: string, ext: 'mp4' | 'srt'): string {
    const cleanProjectName =
      title.replace(/[\r\n"/\\<>:*?|]/g, '_').trim().slice(0, 64) || 'Project';
    const asciiBase = cleanProjectName
      .normalize('NFKD')
      .replace(/[^\x20-\x7E]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 56);
    const fallbackName =
      ext === 'mp4'
        ? `NT_Recap_${asciiBase || 'Project'}.mp4`
        : `NT_Recap_${asciiBase || 'Project'}.srt`;
    const encodedUtf8 = encodeURIComponent(
      ext === 'mp4'
        ? `NT_Recap_${cleanProjectName}.mp4`
        : `NT_Recap_${cleanProjectName}.srt`,
    );
    return `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodedUtf8}`;
  }

  function streamMp4File(
    req: Request,
    res: Response,
    filePath: string,
    options: {asAttachment: boolean; title: string},
  ): void {
    if (!fs.existsSync(filePath)) {
      res.status(404).json({error: 'ဖန်တီးထားသော MP4 ဖိုင်ကို ဆာဗာပေါ်တွင် ရှာမတွေ့ပါ။'});
      return;
    }

    let stat: fs.Stats;
    try {
      fs.accessSync(filePath, fs.constants.R_OK);
      stat = fs.statSync(filePath);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'MP4 ဖိုင်ကို ဖတ်၍မရပါ။';
      res.status(500).json({error: `နောက်ဆုံး MP4 ဖိုင်ကို ဖတ်၍မရပါ: ${msg}`});
      return;
    }

    if (!stat.isFile() || stat.size <= 0) {
      res.status(500).json({error: 'ဆာဗာပေါ်ရှိ နောက်ဆုံး MP4 ဖိုင်သည် ဗလာဖြစ်နေသည် သို့မဟုတ် မှားယွင်းနေပါသည်။'});
      return;
    }

    const total = stat.size;
    const range = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'no-store');
    if (options.asAttachment) {
      res.setHeader(
        'Content-Disposition',
        buildSafeDispositionFilename(options.title, 'mp4'),
      );
    }

    if (req.method === 'HEAD') {
      res.setHeader('Content-Length', total);
      res.status(200).end();
      return;
    }

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = Number.parseInt(parts[0] ?? '0', 10);
      const end = parts[1] ? Number.parseInt(parts[1], 10) : total - 1;

      if (
        Number.isNaN(start) ||
        Number.isNaN(end) ||
        start < 0 ||
        end >= total ||
        start > end
      ) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }

      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', chunkSize);

      const stream = fs.createReadStream(filePath, {start, end});
      stream.on('error', (err) => {
        console.error('MP4 range stream error:', err);
        if (!res.headersSent) {
          res.status(500).json({error: `MP4 ဖိုင် ပေးပို့၍မရပါ: ${err.message}`});
        } else {
          res.destroy(err);
        }
      });
      res.on('close', () => {
        if (!stream.destroyed) {
          stream.destroy();
        }
      });
      stream.pipe(res);
      return;
    }

    res.setHeader('Content-Length', total);
    const stream = fs.createReadStream(filePath);
    stream.on('error', (err) => {
      console.error('MP4 download stream error:', err);
      if (!res.headersSent) {
        res.status(500).json({error: `MP4 ဖိုင် ပေးပို့၍မရပါ: ${err.message}`});
      } else {
        res.destroy(err);
      }
    });
    res.on('close', () => {
      if (!stream.destroyed) {
        stream.destroy();
      }
    });
    stream.pipe(res);
  }

  router.post('/projects/:id/start', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = getProjectById(id);
    if (!existing) {
      res.status(404).json({error: 'ပရောဂျက်ကို ရှာမတွေ့ပါ။'});
      return;
    }

    if (isProjectProcessing(id)) {
      res.json({project: existing});
      return;
    }

    const body = (req.body ?? {}) as {settings?: Partial<StudioSettings>};
    const nextSettings = body.settings
      ? sanitizeSettings({...existing.settings, ...body.settings}, existing.settings.voiceId)
      : existing.settings;

    const updated = updateProject(id, {
      settings: nextSettings,
      status: 'queued',
      statusNote: 'Part 2 AI စိစစ်မှုနှင့် Voiceover လုပ်ငန်းစဉ် စတင်နေသည်...',
      errorMessage: null,
    });

    void runRecapPipelinePart2(id);

    res.json({
      project: updated,
    });
  });

  router.post('/projects/:id/extract-audio', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = getProjectById(id);
    if (!existing) {
      res.status(404).json({error: 'ပရောဂျက်ကို ရှာမတွေ့ပါ။'});
      return;
    }

    if (isProjectProcessing(id)) {
      res.json({project: existing});
      return;
    }

    const updated = updateProject(id, {
      status: 'extracting_audio',
      statusNote: 'FFmpeg ဖြင့် အသံဖိုင် ခွဲထုတ်ရန် ပြင်ဆင်နေသည်...',
      errorMessage: null,
    });

    void runAudioExtractionOnly(id);
    res.json({project: updated});
  });

  router.post('/projects/:id/regenerate-voiceover', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = getProjectById(id);
    if (!existing) {
      res.status(404).json({error: 'ပရောဂျက်ကို ရှာမတွေ့ပါ။'});
      return;
    }

    if (isProjectProcessing(id)) {
      res.json({project: existing});
      return;
    }

    if (existing.segments.length === 0) {
      res.status(400).json({
        error: 'Recap Script အပိုင်းများ မရှိသေးပါ။ ဦးစွာ Part 2 လုပ်ငန်းစဉ်ကို စတင်ပါ။',
      });
      return;
    }

    const body = (req.body ?? {}) as {settings?: Partial<StudioSettings>};
    const nextSettings = body.settings
      ? sanitizeSettings({...existing.settings, ...body.settings}, existing.settings.voiceId)
      : existing.settings;

    const updated = updateProject(id, {
      settings: nextSettings,
      status: 'synthesizing',
      statusNote: 'Nara Mini v1 ဖြင့် Voiceover နှင့် စာတန်းထိုးများ အသစ်ပြန်ထုတ်နေသည်...',
      errorMessage: null,
    });

    void runVoiceoverAndSubtitlesRegen(id);
    res.json({project: updated});
  });

  router.post('/projects/:id/render', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = getProjectById(id);
    if (!existing) {
      res.status(404).json({error: 'ပရောဂျက်ကို ရှာမတွေ့ပါ။'});
      return;
    }

    if (isProjectProcessing(id)) {
      res.status(409).json({
        error:
          'လုပ်ငန်းစဉ်တစ်ခု လုပ်ဆောင်နေဆဲဖြစ်ပါသည် — Duplicate Render Job ကို ကာကွယ်ထားပါသည်။',
        project: existing,
      });
      return;
    }

    const voiceoverPath = resolveSafeProjectArtifactPath(
      id,
      existing.combinedVoiceoverPath,
    );
    if (!voiceoverPath || !fs.existsSync(voiceoverPath)) {
      res.status(400).json({
        error:
          'Voiceover အသံဖိုင် အဆင်သင့်မဖြစ်သေးပါ။ ဦးစွာ Part 2 လုပ်ငန်းစဉ်ကို ပြီးစီးအောင် လုပ်ဆောင်ပါ။',
      });
      return;
    }

    const body = (req.body ?? {}) as {settings?: Partial<StudioSettings>};
    const nextSettings = body.settings
      ? sanitizeSettings({...existing.settings, ...body.settings}, existing.settings.voiceId)
      : existing.settings;

    const updated = updateProject(id, {
      settings: nextSettings,
      status: 'rendering',
      statusNote: '720×1280 (9:16) နောက်ဆုံး MP4 ဖန်တီးရန် ပြင်ဆင်နေသည်...',
      errorMessage: null,
    });

    void runRenderPipelinePart3Only(id);
    res.json({project: updated});
  });

  router.get('/projects/:id/final-video', (req: Request, res: Response) => {
    const project = getProjectById(String(req.params.id));
    if (!project) {
      res.status(404).json({error: 'ပရောဂျက်ကို ရှာမတွေ့ပါ။'});
      return;
    }
    if (!project.finalMp4Path) {
      res.status(404).json({error: 'ဤပရောဂျက်အတွက် နောက်ဆုံး MP4 ဖိုင် မဖန်တီးရသေးပါ။'});
      return;
    }
    const safePath = resolveSafeProjectArtifactPath(project.id, project.finalMp4Path);
    if (!safePath) {
      res.status(403).json({error: 'နောက်ဆုံးဗီဒီယို လမ်းကြောင်း မမှန်ကန်ပါ။'});
      return;
    }
    streamMp4File(req, res, safePath, {
      asAttachment: req.query.download === '1',
      title: project.title,
    });
  });

  router.get('/projects/:id/download', async (req: Request, res: Response) => {
    const project = getProjectById(String(req.params.id));
    if (!project) {
      res.status(404).json({error: 'ပရောဂျက်ကို ရှာမတွေ့ပါ။'});
      return;
    }
    if (!project.finalMp4Path) {
      res.status(404).json({error: 'ဤပရောဂျက်အတွက် နောက်ဆုံး MP4 ဖိုင် မဖန်တီးရသေးပါ။'});
      return;
    }
    const safePath = resolveSafeProjectArtifactPath(project.id, project.finalMp4Path);
    if (!safePath) {
      res.status(403).json({error: 'နောက်ဆုံးဗီဒီယို လမ်းကြောင်း မမှန်ကန်ပါ။'});
      return;
    }

    // Validate MP4 integrity with FFprobe before delivering final download
    if (!req.headers.range) {
      try {
        await validateFinalMp4(safePath, 0.5, {
          require720x1280: true,
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'FFprobe စစ်ဆေးမှု မအောင်မြင်သောကြောင့် ဒေါင်းလုဒ်မလုပ်နိုင်ပါ။';
        res.status(422).json({error: msg});
        return;
      }
    }

    streamMp4File(req, res, safePath, {
      asAttachment: true,
      title: project.title,
    });
  });

  router.get('/projects/:id/segments/:segmentId/audio', (req: Request, res: Response) => {
    const project = getProjectById(String(req.params.id));
    if (!project) {
      res.status(404).json({error: 'ပရောဂျက်ကို ရှာမတွေ့ပါ။'});
      return;
    }
    const segment = project.segments.find((s) => s.id === String(req.params.segmentId));
    if (!segment || !segment.audioFilePath) {
      res.status(404).json({error: 'အပိုင်းလိုက် အသံဖိုင်ကို ရှာမတွေ့ပါ။'});
      return;
    }
    const safePath = resolveSafeProjectArtifactPath(project.id, segment.audioFilePath);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({error: 'ဆာဗာပေါ်တွင် အပိုင်းလိုက် အသံဖိုင် မရှိပါ။'});
      return;
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(safePath);
  });

  router.post(
    '/projects/:id/segments/:segmentId/redub',
    async (req: Request, res: Response) => {
      const id = String(req.params.id);
      const segmentId = String(req.params.segmentId);
      const existing = getProjectById(id);
      if (!existing) {
        res.status(404).json({error: 'ပရောဂျက်ကို ရှာမတွေ့ပါ။'});
        return;
      }
      if (isProjectProcessing(id)) {
        res.status(409).json({
          error: 'လုပ်ငန်းစဉ်တစ်ခု လုပ်ဆောင်နေဆဲဖြစ်ပါသည်။ ပြီးဆုံးမှ ထပ်မံကြိုးစားပါ။',
        });
        return;
      }

      const segIndex = existing.segments.findIndex((s) => s.id === segmentId);
      if (segIndex === -1) {
        res.status(404).json({error: 'သက်ဆိုင်ရာ Dialogue အပိုင်းကို ရှာမတွေ့ပါ။'});
        return;
      }

      const body = (req.body ?? {}) as {
        burmeseText?: unknown;
        voiceId?: unknown;
        timelineStartSeconds?: unknown;
        timelineEndSeconds?: unknown;
      };

      const targetSeg = existing.segments[segIndex];
      let nextVoiceId = targetSeg.voiceId;
      if (typeof body.voiceId === 'string' && body.voiceId.trim()) {
        try {
          nextVoiceId = assertVerifiedNaraVoice(body.voiceId).id;
        } catch (err) {
          res.status(400).json({error: err instanceof Error ? err.message : 'Voice မမှန်ကန်ပါ။'});
          return;
        }
      }

      const nextText =
        typeof body.burmeseText === 'string' && body.burmeseText.trim()
          ? body.burmeseText.trim()
          : targetSeg.burmeseText;

      const nextStart =
        typeof body.timelineStartSeconds === 'number' &&
        Number.isFinite(body.timelineStartSeconds) &&
        body.timelineStartSeconds >= 0
          ? Math.round(body.timelineStartSeconds * 1000) / 1000
          : targetSeg.timelineStartSeconds;

      const nextEnd =
        typeof body.timelineEndSeconds === 'number' &&
        Number.isFinite(body.timelineEndSeconds) &&
        body.timelineEndSeconds > nextStart + 0.1
          ? Math.round(body.timelineEndSeconds * 1000) / 1000
          : targetSeg.timelineEndSeconds;

      updateProject(id, {
        segments: existing.segments.map((s) =>
          s.id === segmentId
            ? {
                ...s,
                burmeseText: nextText,
                voiceId: nextVoiceId,
                timelineStartSeconds: nextStart,
                timelineEndSeconds: nextEnd,
              }
            : s,
        ),
      });

      try {
        const updatedProject = await runSingleSegmentRedub(id, segmentId);
        res.json({project: updatedProject});
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Dialogue အပိုင်းကို အသံပြန်သွင်း၍မရပါ။',
        });
      }
    },
  );

  router.get('/projects/:id/voiceover', (req: Request, res: Response) => {
    const project = getProjectById(String(req.params.id));
    if (!project || !project.combinedVoiceoverPath) {
      res.status(404).json({error: 'ချိန်ကိုက်ထားသော အသံဖိုင် မရှိသေးပါ။'});
      return;
    }
    const safePath = resolveSafeProjectArtifactPath(
      project.id,
      project.combinedVoiceoverPath,
    );
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({error: 'ဆာဗာပေါ်တွင် အသံဖိုင် မရှိပါ။'});
      return;
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.sendFile(safePath);
  });

  router.get('/projects/:id/subtitles', (req: Request, res: Response) => {
    const project = getProjectById(String(req.params.id));
    if (!project || !project.subtitleFilePath) {
      res.status(404).json({error: 'စာတန်းထိုးဖိုင် မရှိသေးပါ။'});
      return;
    }
    const safePath = resolveSafeProjectArtifactPath(project.id, project.subtitleFilePath);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({error: 'ဆာဗာပေါ်တွင် စာတန်းထိုးဖိုင် မရှိပါ။'});
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    if (req.query.download === '1') {
      res.setHeader(
        'Content-Disposition',
        buildSafeDispositionFilename(project.title, 'srt'),
      );
    }
    res.sendFile(safePath);
  });

  router.delete('/projects/:id', (req: Request, res: Response) => {
    const deleted = deleteProject(String(req.params.id));
    if (!deleted) {
      res.status(404).json({error: 'ပရောဂျက်ကို ရှာမတွေ့ပါ။'});
      return;
    }
    res.json({ok: true});
  });

  // Settings & services
  router.get('/settings/status', async (_req: Request, res: Response) => {
    const prefs = getPreferences();
    const ffmpeg = await getFfmpegStatus();
    res.json({
      groq: getGroqServiceInfo(),
      assemblyAi: getTranscriptionServiceInfo(),
      naraMiniV1: getNaraModelStatus(),
      voices: NARA_MINI_VOICES,
      defaultVoiceId: isVerifiedNaraVoice(prefs.defaultVoiceId)
        ? prefs.defaultVoiceId
        : NARA_MINI_VOICES[0].id,
      ffmpeg,
    });
  });

  router.post('/settings/keys', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      groqApiKey?: unknown;
      assemblyAiApiKey?: unknown;
      hfToken?: unknown;
      clearGroq?: unknown;
      clearAssemblyAi?: unknown;
      clearHfToken?: unknown;
      defaultVoiceId?: unknown;
      groqModel?: unknown;
      naraEndpoint?: unknown;
    };

    saveApiKeys({
      groqApiKey: typeof body.groqApiKey === 'string' ? body.groqApiKey : undefined,
      assemblyAiApiKey:
        typeof body.assemblyAiApiKey === 'string' ? body.assemblyAiApiKey : undefined,
      hfToken: typeof body.hfToken === 'string' ? body.hfToken : undefined,
      clearGroq: body.clearGroq === true,
      clearAssemblyAi: body.clearAssemblyAi === true,
      clearHfToken: body.clearHfToken === true,
    });

    const prefPatch: {
      defaultVoiceId?: string;
      groqModel?: string;
      naraEndpoint?: string;
    } = {};

    if (typeof body.defaultVoiceId === 'string' && isVerifiedNaraVoice(body.defaultVoiceId)) {
      prefPatch.defaultVoiceId = body.defaultVoiceId;
    }
    if (typeof body.groqModel === 'string' && body.groqModel.trim()) {
      prefPatch.groqModel = body.groqModel.trim();
    }
    if (typeof body.naraEndpoint === 'string') {
      prefPatch.naraEndpoint = body.naraEndpoint.trim();
      resetNaraEndpointVerification();
    }

    if (Object.keys(prefPatch).length > 0) {
      savePreferences(prefPatch);
    }

    logger.info('Settings', 'Updated backend API settings/preferences');

    const prefs = getPreferences();
    const ffmpeg = await getFfmpegStatus();
    res.json({
      ok: true,
      groq: getGroqServiceInfo(),
      assemblyAi: getTranscriptionServiceInfo(),
      naraMiniV1: getNaraModelStatus(),
      voices: NARA_MINI_VOICES,
      defaultVoiceId: prefs.defaultVoiceId,
      ffmpeg,
    });
  });

  router.post('/settings/test-connection', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {service?: unknown};
    if (body.service === 'groq') {
      const result = await testGroqConnection();
      res.json(result);
      return;
    }
    if (body.service === 'assemblyai') {
      const result = await testAssemblyAiConnection();
      res.json(result);
      return;
    }
    if (body.service === 'nara') {
      const result = await testNaraConnection();
      res.json(result);
      return;
    }
    res.status(400).json({ok: false, message: 'တောင်းဆိုထားသော ဝန်ဆောင်မှု မမှန်ကန်ပါ။'});
  });

  router.post('/tts/test', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {voiceId?: unknown};
    const requestedRaw =
      typeof body.voiceId === 'string' && body.voiceId.trim()
        ? body.voiceId.trim()
        : getPreferences().defaultVoiceId;

    try {
      assertVerifiedNaraVoice(requestedRaw);
    } catch (err) {
      res.status(400).json({
        ok: false,
        engine: 'Nara Mini v1',
        message: err instanceof Error ? err.message : 'ရွေးချယ်ထားသော Voice မမှန်ကန်ပါ။',
      });
      return;
    }

    const result = await testNaraVoiceSynthesis(requestedRaw);
    res.status(result.statusCode).json({
      ok: result.ok,
      engine: 'Nara Mini v1',
      voice: result.voice,
      audioBase64: result.audioBase64,
      durationSeconds: result.durationSeconds,
      message: result.message,
    });
  });

  router.use((_req: Request, res: Response) => {
    res.status(404).json({error: 'API လမ်းကြောင်းကို ရှာမတွေ့ပါ။'});
  });

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    logger.error('API', 'Unhandled API route error', err);
    if (res.headersSent) {
      return;
    }
    const message = err instanceof Error ? err.message : 'ဆာဗာအတွင်းပိုင်း အမှားဖြစ်ပေါ်နေပါသည်။';
    res.status(500).json({error: message});
  });

  return router;
}
