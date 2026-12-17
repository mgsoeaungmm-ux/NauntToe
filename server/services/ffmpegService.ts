import {execFile, spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {promisify} from 'node:util';
import type {
  RecapSegment,
  SubtitleColor,
  SubtitleCueItem,
  SubtitleFontSize,
  SubtitleOutline,
  SubtitlePosition,
} from '../types.ts';
import {
  NOTO_MYANMAR_FONT_DIR,
  assertNotoMyanmarFontAvailable,
  writeAssSubtitlesFile,
} from './subtitleService.ts';

const execFileAsync = promisify(execFile);

export interface FfmpegStatus {
  available: boolean;
  ffprobeAvailable: boolean;
  version: string;
  costNote: string;
}

export interface VideoMediaInfo {
  durationSeconds: number;
  width: number;
  height: number;
  videoCodec: string | null;
  audioCodec: string | null;
  hasAudio: boolean;
  audioStreamCount: number;
  pixFmt: string | null;
  fps: number | null;
}

export interface ValidatedMp4Info {
  durationSeconds: number;
  fileSize: number;
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string;
  pixFmt: string;
  fps: number;
  audioStreamCount: number;
  originalAudioMuted: boolean;
  subtitlesBurned: boolean;
}

export async function getFfmpegStatus(): Promise<FfmpegStatus> {
  let available = false;
  let ffprobeAvailable = false;
  let version = 'မတွေ့ရှိပါ';

  try {
    const {stdout} = await execFileAsync('ffmpeg', ['-version'], {timeout: 3000});
    available = true;
    const firstLine = stdout.split('\n')[0]?.trim();
    if (firstLine) {
      version = firstLine;
    }
  } catch {
    available = false;
  }

  try {
    await execFileAsync('ffprobe', ['-version'], {timeout: 3000});
    ffprobeAvailable = true;
  } catch {
    ffprobeAvailable = false;
  }

  return {
    available,
    ffprobeAvailable,
    version,
    costNote: '$0 စက်တွင်း Open-Source FFmpeg ဗီဒီယို ဖန်တီးမှုစနစ်။',
  };
}

export async function probeMediaDuration(filePath: string): Promise<number> {
  try {
    const {stdout} = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ],
      {timeout: 8000},
    );
    const parsed = Number.parseFloat(stdout.trim());
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 1000) / 1000 : 0;
  } catch {
    return 0;
  }
}

export async function probeVideoDuration(filePath: string): Promise<number> {
  return probeMediaDuration(filePath);
}

export async function probeVideoMediaInfo(filePath: string): Promise<VideoMediaInfo> {
  const {stdout} = await execFileAsync(
    'ffprobe',
    [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    {timeout: 10000},
  );

  const parsed = JSON.parse(stdout) as {
    format?: {duration?: string};
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      pix_fmt?: string;
      duration?: string;
      avg_frame_rate?: string;
      r_frame_rate?: string;
    }>;
  };

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStreams = streams.filter((s) => s.codec_type === 'audio');
  const audioStream = audioStreams[0];

  const durationRaw =
    Number.parseFloat(parsed.format?.duration ?? '') ||
    Number.parseFloat(videoStream?.duration ?? '') ||
    0;

  let fps: number | null = null;
  const rawRate = videoStream?.avg_frame_rate || videoStream?.r_frame_rate || '';
  if (rawRate.includes('/')) {
    const [numStr, denStr] = rawRate.split('/');
    const num = Number.parseFloat(numStr ?? '0');
    const den = Number.parseFloat(denStr ?? '0');
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0 && num > 0) {
      fps = Math.round((num / den) * 100) / 100;
    }
  }

  return {
    durationSeconds: Number.isFinite(durationRaw) && durationRaw > 0
      ? Math.round(durationRaw * 100) / 100
      : 0,
    width: Number(videoStream?.width ?? 0),
    height: Number(videoStream?.height ?? 0),
    videoCodec: videoStream?.codec_name ?? null,
    audioCodec: audioStream?.codec_name ?? null,
    hasAudio: audioStreams.length > 0,
    audioStreamCount: audioStreams.length,
    pixFmt: videoStream?.pix_fmt ?? null,
    fps,
  };
}

export async function hasAudioStream(videoPath: string): Promise<boolean> {
  try {
    const {stdout} = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'a',
        '-show_entries',
        'stream=codec_type',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        videoPath,
      ],
      {timeout: 5000},
    );
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

export async function generateVideoThumbnail(
  videoPath: string,
  outputJpgPath: string,
): Promise<string | null> {
  fs.mkdirSync(path.dirname(outputJpgPath), {recursive: true});
  const tryAtOffset = async (offsetSec: string): Promise<boolean> => {
    try {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-ss',
          offsetSec,
          '-i',
          videoPath,
          '-frames:v',
          '1',
          '-vf',
          'scale=480:-2',
          '-q:v',
          '4',
          outputJpgPath,
        ],
        {timeout: 15000},
      );
      return fs.existsSync(outputJpgPath) && fs.statSync(outputJpgPath).size > 0;
    } catch {
      return false;
    }
  };

  if (await tryAtOffset('0.5')) {
    return outputJpgPath;
  }
  if (await tryAtOffset('0')) {
    return outputJpgPath;
  }
  return null;
}

export async function extractAudioForTranscription(
  videoPath: string,
  outputAudioPath: string,
  onProgress?: (percent: number, detail: string) => void,
): Promise<string> {
  const audioExists = await hasAudioStream(videoPath);
  if (!audioExists) {
    throw new Error(
      'ဤဗီဒီယိုတွင် အသံလမ်းကြောင်း (Audio track) မပါရှိပါ။ စကားပြောအသံပါဝင်သော ဗီဒီယိုကို တင်ပေးပါ။',
    );
  }

  fs.mkdirSync(path.dirname(outputAudioPath), {recursive: true});
  const totalSeconds = Math.max(0.5, await probeMediaDuration(videoPath));
  onProgress?.(0, 'FFmpeg ဖြင့် 16kHz မိုနို အသံဖိုင် ခွဲထုတ်နေသည် (0%)...');

  const args = [
    '-y',
    '-i',
    videoPath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-c:a',
    'pcm_s16le',
    '-progress',
    'pipe:1',
    '-nostats',
    outputAudioPath,
  ];

  await new Promise<void>((resolve, reject) => {
    const child = spawn('ffmpeg', args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdoutBuf = '';
    let stderrTail = '';
    let lastReportAt = 0;

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split('\n');
      stdoutBuf = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('out_time_us=') || trimmed.startsWith('out_time_ms=')) {
          const val = Number.parseInt(trimmed.split('=')[1] ?? '0', 10);
          if (Number.isFinite(val) && val > 0) {
            const elapsedSec = val / 1_000_000;
            const now = Date.now();
            if (now - lastReportAt >= 400) {
              lastReportAt = now;
              const pct = Math.min(99, Math.max(1, Math.round((elapsedSec / totalSeconds) * 100)));
              onProgress?.(
                pct,
                `FFmpeg ဖြင့် 16kHz မိုနို အသံဖိုင် ခွဲထုတ်နေသည် (${pct}%)...`,
              );
            }
          }
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000);
    });

    child.on('error', (err) => {
      reject(new Error(`FFmpeg ဖွင့်လှစ်၍မရပါ: ${err.message}`));
    });

    child.on('close', (code) => {
      if (code !== 0) {
        const detail = stderrTail.split('\n').map((l) => l.trim()).filter(Boolean).slice(-3).join(' | ');
        reject(
          new Error(
            detail
              ? `FFmpeg အသံဖိုင် ခွဲထုတ်မှု မအောင်မြင်ပါ (${code}): ${detail}`
              : `FFmpeg အသံဖိုင် ခွဲထုတ်မှု မအောင်မြင်ပါ (exit code ${code})။`,
          ),
        );
        return;
      }
      resolve();
    });
  });

  if (!fs.existsSync(outputAudioPath) || fs.statSync(outputAudioPath).size <= 44) {
    throw new Error('FFmpeg ဖြင့် ဗီဒီယိုမှ အသံဖိုင် ခွဲထုတ်ရာတွင် မအောင်မြင်ပါ။');
  }

  onProgress?.(100, '16kHz မိုနို WAV အသံဖိုင် ခွဲထုတ်ခြင်း ပြီးဆုံးပါပြီ (100%)။');
  return outputAudioPath;
}

/**
 * Places each synthesized segment WAV at its exact non-overlapping timelineStartSeconds
 * using FFmpeg adelay + amix so the combined voiceover aligns cleanly with the source timeline.
 */
export async function assembleVoiceoverTimelineWav(
  segments: RecapSegment[],
  outputWavPath: string,
): Promise<string | null> {
  const validSegments = segments.filter(
    (seg) => seg.audioFilePath && fs.existsSync(seg.audioFilePath) && seg.audioDurationSeconds > 0,
  );
  if (validSegments.length === 0) {
    return null;
  }

  const inputArgs: string[] = [];
  const filterParts: string[] = [];
  const mixInputs: string[] = [];

  validSegments.forEach((seg, idx) => {
    inputArgs.push('-i', seg.audioFilePath!);
    const delayMs = Math.max(0, Math.round(seg.timelineStartSeconds * 1000));
    filterParts.push(`[${idx}:a]adelay=${delayMs}|${delayMs}[a${idx}]`);
    mixInputs.push(`[a${idx}]`);
  });

  const filterComplex = `${filterParts.join(';')};${mixInputs.join('')}amix=inputs=${validSegments.length}:duration=longest:normalize=0[outa]`;

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      ...inputArgs,
      '-filter_complex',
      filterComplex,
      '-map',
      '[outa]',
      '-ac',
      '1',
      '-ar',
      '24000',
      '-c:a',
      'pcm_s16le',
      outputWavPath,
    ],
    {timeout: 120000},
  );

  return fs.existsSync(outputWavPath) ? outputWavPath : null;
}

function escapeFfmpegFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export const MAX_SAFE_DIALOGUE_ATEMPO = 1.18;

/**
 * Applies mild, explicitly bounded FFmpeg tempo adjustment to fit a segment inside its
 * original dialogue window without distorting natural Myanmar voice quality.
 */
export async function applySafeAudioTempoToWav(
  inputWavPath: string,
  outputWavPath: string,
  tempoFactor: number,
): Promise<{outputPath: string; durationSeconds: number; appliedTempo: number}> {
  if (!fs.existsSync(inputWavPath)) {
    throw new Error('အမြန်နှုန်းချိန်ညှိရန် မူရင်း WAV ဖိုင်ကို ရှာမတွေ့ပါ။');
  }
  const safeTempo = Math.min(
    MAX_SAFE_DIALOGUE_ATEMPO,
    Math.max(0.75, Math.round(tempoFactor * 10000) / 10000),
  );

  const tmpOut = `${outputWavPath}.tempo.wav`;
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputWavPath,
      '-filter:a',
      `atempo=${safeTempo.toFixed(4)}`,
      '-ac',
      '1',
      '-ar',
      '24000',
      '-c:a',
      'pcm_s16le',
      tmpOut,
    ],
    {timeout: 30000},
  );

  if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size <= 44) {
    throw new Error('FFmpeg ဖြင့် အသံအမြန်နှုန်း ချိန်ညှိမှု မအောင်မြင်ပါ။');
  }

  fs.renameSync(tmpOut, outputWavPath);
  const measured = await probeMediaDuration(outputWavPath);
  if (measured <= 0) {
    throw new Error('ချိန်ညှိပြီး WAV ဖိုင်၏ ကြာချိန်ကို FFprobe ဖြင့် စစ်ဆေး၍မရပါ။');
  }

  return {
    outputPath: outputWavPath,
    durationSeconds: measured,
    appliedTempo: safeTempo,
  };
}

export async function validateFinalMp4(
  filePath: string,
  expectedMinDurationSeconds: number,
  options?: {
    require720x1280?: boolean;
    expectSubtitlesBurned?: boolean;
    assPath?: string | null;
  },
): Promise<ValidatedMp4Info> {
  if (!fs.existsSync(filePath)) {
    throw new Error('ဖန်တီးပြီးသော MP4 ဖိုင်ကို ရှာမတွေ့ပါ။');
  }

  try {
    fs.accessSync(filePath, fs.constants.R_OK);
  } catch {
    throw new Error('ဖန်တီးပြီးသော MP4 ဖိုင်ကို ဖတ်၍မရပါ။');
  }

  const stat = fs.statSync(filePath);
  if (stat.size <= 0) {
    throw new Error('ဖန်တီးပြီးသော MP4 ဖိုင်သည် ဗလာ (0 bytes) ဖြစ်နေပါသည်။');
  }

  const info = await probeVideoMediaInfo(filePath);
  if (!info.videoCodec || info.width <= 0 || info.height <= 0) {
    throw new Error('ဖန်တီးပြီးသော MP4 တွင် မှန်ကန်သော ဗီဒီယိုလမ်းကြောင်း မပါရှိပါ။');
  }

  if (options?.require720x1280 && (info.width !== 720 || info.height !== 1280)) {
    throw new Error(
      `ဖန်တီးပြီးသော MP4 အရွယ်အစား (${info.width}×${info.height}) သည် သတ်မှတ်ထားသော 720×1280 (9:16) နှင့် မကိုက်ညီပါ။`,
    );
  }

  const supportedVideoCodecs = new Set(['h264']);
  if (!supportedVideoCodecs.has(info.videoCodec.toLowerCase())) {
    throw new Error(`H.264 ဗီဒီယို codec မဟုတ်ပါ: ${info.videoCodec}`);
  }

  if (info.pixFmt && info.pixFmt.toLowerCase() !== 'yuv420p') {
    throw new Error(`Pixel format သည် yuv420p မဟုတ်ပါ (${info.pixFmt})။`);
  }

  if (!info.hasAudio || !info.audioCodec) {
    throw new Error('ဖန်တီးပြီးသော MP4 တွင် AI Voiceover အသံလမ်းကြောင်း မပါရှိပါ။');
  }

  if (info.audioStreamCount !== 1) {
    throw new Error(
      `အသံလမ်းကြောင်း ${info.audioStreamCount} ခု တွေ့ရှိနေပါသည်။ မူရင်းအသံကို ဖယ်ရှားပြီး AI Voiceover တစ်ခုတည်းသာ ပါဝင်ရပါမည်။`,
    );
  }

  if (info.audioCodec.toLowerCase() !== 'aac') {
    throw new Error(`AAC အသံ codec မဟုတ်ပါ: ${info.audioCodec}`);
  }

  if (info.durationSeconds <= 0.3) {
    throw new Error('ဖန်တီးပြီးသော MP4 ကြာချိန် မှန်ကန်မှုမရှိပါ။');
  }

  if (
    expectedMinDurationSeconds > 2 &&
    info.durationSeconds < expectedMinDurationSeconds * 0.85
  ) {
    throw new Error(
      `ဖန်တီးပြီးသော MP4 ကြာချိန် (${info.durationSeconds.toFixed(2)}s) သည် သတ်မှတ်ထားသော အချိန်ဇယား (${expectedMinDurationSeconds.toFixed(2)}s) ထက် တိုနေပါသည်။`,
    );
  }

  let subtitlesBurned = false;
  if (options?.expectSubtitlesBurned) {
    if (!options.assPath || !fs.existsSync(options.assPath)) {
      throw new Error('Burn-in စာတန်းထိုး ASS ဖိုင် မတွေ့ရှိသောကြောင့် စာတန်းထိုး ထည့်သွင်းမှုကို အတည်မပြုနိုင်ပါ။');
    }
    const assText = fs.readFileSync(options.assPath, 'utf8');
    if (!assText.includes('Dialogue:') || !assText.includes('Noto Sans Myanmar')) {
      throw new Error('ASS စာတန်းထိုးဖိုင်တွင် Noto Sans Myanmar Dialogue cues များ မပါဝင်ပါ။');
    }
    subtitlesBurned = true;
  }

  // Verify the MP4 decodes cleanly with FFmpeg
  try {
    await execFileAsync(
      'ffmpeg',
      ['-v', 'error', '-i', filePath, '-t', '1', '-f', 'null', '-'],
      {timeout: 15000},
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'decode check failed';
    throw new Error(`ဖန်တီးပြီးသော MP4 ဖိုင် ဖွင့်ကြည့်စစ်ဆေးမှု မအောင်မြင်ပါ: ${detail}`);
  }

  return {
    durationSeconds: info.durationSeconds,
    fileSize: stat.size,
    width: info.width,
    height: info.height,
    videoCodec: info.videoCodec,
    audioCodec: info.audioCodec,
    pixFmt: info.pixFmt ?? 'yuv420p',
    fps: info.fps ?? 30,
    audioStreamCount: info.audioStreamCount,
    originalAudioMuted: true,
    subtitlesBurned,
  };
}

export interface RenderProgressInfo {
  elapsedSeconds: number;
  targetSeconds: number;
  percent: number;
}

export async function renderRecapVideo(params: {
  inputVideoPath: string;
  voiceoverAudioPath: string;
  segments: RecapSegment[];
  subtitleCues?: SubtitleCueItem[];
  subtitleSrtPath?: string | null;
  subtitlesEnabled: boolean;
  subtitleFontSize: SubtitleFontSize;
  subtitleColor: SubtitleColor;
  subtitleOutline?: SubtitleOutline;
  subtitlePosition?: SubtitlePosition;
  outputPath: string;
  onStageProgress?: (
    stage: 'prepare_video' | 'sync_voiceover' | 'render_subtitles' | 'encode_mp4' | 'validate_mp4',
    detail: string,
    progressCurrent?: number,
    progressTotal?: number,
  ) => void;
}): Promise<ValidatedMp4Info> {
  if (!fs.existsSync(params.inputVideoPath)) {
    throw new Error('တင်ထားသော မူရင်းဗီဒီယိုဖိုင်ကို ရှာမတွေ့ပါ။');
  }
  if (!fs.existsSync(params.voiceoverAudioPath)) {
    throw new Error('ချိန်ကိုက်ထားသော Nara Mini v1 အသံဖိုင် မရှိသေးပါ။');
  }

  // Stage 8: Preparing video
  params.onStageProgress?.(
    'prepare_video',
    'မူရင်းဗီဒီယို ဖွဲ့စည်းပုံ၊ 9:16 (720×1280) မျက်နှာပြင်အချိုးနှင့် သိုလှောင်မှုနေရာ စစ်ဆေးနေသည်...',
  );

  const inputStat = fs.statSync(params.inputVideoPath);
  try {
    const fsStat = fs.statfsSync(path.dirname(params.outputPath));
    const freeBytes = Number(fsStat.bavail) * Number(fsStat.bsize);
    const minRequiredBytes = Math.max(120 * 1024 * 1024, inputStat.size * 2);
    if (freeBytes < minRequiredBytes) {
      throw new Error(
        `နောက်ဆုံး MP4 ဖန်တီးရန် နေရာလွတ် မလုံလောက်ပါ (${Math.round(freeBytes / (1024 * 1024))} MB သာ ကျန်ရှိသည်)။`,
      );
    }
  } catch (err) {
    if (err instanceof Error && (err.message.includes('Insufficient disk space') || err.message.includes('နေရာလွတ် မလုံလောက်ပါ'))) {
      throw err;
    }
  }

  const videoInfo = await probeVideoMediaInfo(params.inputVideoPath);
  if (!videoInfo.videoCodec || videoInfo.width <= 0 || videoInfo.height <= 0 || videoInfo.durationSeconds <= 0) {
    throw new Error('မူရင်းဗီဒီယိုဖိုင်တွင် ဖတ်၍ရသော ဗီဒီယိုလမ်းကြောင်း မပါရှိပါ။');
  }

  const voiceoverDuration = await probeMediaDuration(params.voiceoverAudioPath);
  if (voiceoverDuration <= 0) {
    throw new Error('Voiceover WAV အသံဖိုင်၏ ကြာချိန်သည် သုည သို့မဟုတ် ဖတ်၍မရဖြစ်နေပါသည်။');
  }

  // Verify Audio-to-Timeline sync before rendering
  const lastTimedEnd = params.segments.reduce(
    (maxEnd, seg) => (seg.timelineEndSeconds > maxEnd ? seg.timelineEndSeconds : maxEnd),
    0,
  );
  if (lastTimedEnd > 0 && voiceoverDuration < lastTimedEnd * 0.75) {
    throw new Error(
      `Audio Sync မကိုက်ညီပါ — Voiceover ကြာချိန် (${voiceoverDuration.toFixed(2)}s) သည် သတ်မှတ် Timeline (${lastTimedEnd.toFixed(2)}s) ထက် သိသိသာသာ တိုနေပါသည်။ Voiceover ကို ပြန်လည်ထုတ်လုပ်ပါ။`,
    );
  }

  const targetDuration = Math.max(videoInfo.durationSeconds, voiceoverDuration);
  const padVideoSeconds = Math.max(0, voiceoverDuration - videoInfo.durationSeconds);

  // Target exact 720x1280 (9:16 portrait) output while matching source frame rate cleanly
  const targetWidth = 720;
  const targetHeight = 1280;
  const sourceFps =
    videoInfo.fps && videoInfo.fps >= 12 && videoInfo.fps <= 60
      ? Math.round(videoInfo.fps * 100) / 100
      : 30;

  // Stage 9: Synchronizing voiceover (original video audio is muted/removed completely)
  params.onStageProgress?.(
    'sync_voiceover',
    `မူရင်းဗီဒီယိုအသံကို လုံးဝပိတ်ပြီး Nara Mini v1 အသံ (${voiceoverDuration.toFixed(1)}s) ကို ${targetDuration.toFixed(1)}s အချိန်ဇယားနှင့် ချိန်ကိုက်နေသည်...`,
  );

  const hasSubtitleContent = Boolean(
    (params.subtitleCues && params.subtitleCues.some((c) => c.text.trim().length > 0)) ||
      params.segments.some(
        (seg) => seg.burmeseText.trim().length > 0 && seg.audioDurationSeconds > 0,
      ),
  );
  const willBurnSubtitles = Boolean(params.subtitlesEnabled && hasSubtitleContent);

  if (params.subtitlesEnabled && (!params.subtitleSrtPath || !fs.existsSync(params.subtitleSrtPath))) {
    throw new Error('စာတန်းထိုး ဖွင့်ထားသော်လည်း မြန်မာ SRT စာတန်းထိုးဖိုင် မရှိသေးပါ။');
  }

  let assPath: string | null = null;
  if (willBurnSubtitles) {
    assertNotoMyanmarFontAvailable();
    assPath = path.join(path.dirname(params.outputPath), 'subtitles.ass');
    writeAssSubtitlesFile({
      segments: params.segments,
      cues: params.subtitleCues,
      outputAssPath: assPath,
      videoWidth: targetWidth,
      videoHeight: targetHeight,
      fontSize: params.subtitleFontSize,
      color: params.subtitleColor,
      outline: params.subtitleOutline ?? 'medium',
      position: params.subtitlePosition ?? 'bottom',
    });
  }

  params.onStageProgress?.(
    'render_subtitles',
    willBurnSubtitles
      ? `Noto Sans Myanmar Unicode စာတန်းထိုး (${targetWidth}×${targetHeight}) ပြင်ဆင်ပြီးပါပြီ။`
      : 'စာတန်းထိုး ပိတ်ထားသောကြောင့် ဗီဒီယိုသီးသန့် ပြင်ဆင်နေပါသည်။',
  );

  // Preserve original video aspect ratio inside 720x1280 9:16 without stretching/distorting
  const videoFilterSteps: string[] = [
    `scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease`,
    `pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2:black`,
    'setsar=1',
  ];
  if (padVideoSeconds > 0.08) {
    videoFilterSteps.push(`tpad=stop_mode=clone:stop_duration=${padVideoSeconds.toFixed(3)}`);
  }
  if (willBurnSubtitles && assPath) {
    const escapedAssPath = escapeFfmpegFilterPath(assPath);
    const escapedFontsDir = escapeFfmpegFilterPath(NOTO_MYANMAR_FONT_DIR);
    videoFilterSteps.push(
      `ass=filename='${escapedAssPath}':fontsdir='${escapedFontsDir}':shaping=complex:original_size=${targetWidth}x${targetHeight}`,
    );
  }
  const videoChain = `[0:v]${videoFilterSteps.join(',')}[outv]`;

  // Original video audio ([0:a]) is NEVER mixed or mapped — final MP4 uses ONLY the Nara Mini v1 voiceover ([1:a]).
  const audioChain = `[1:a]aresample=48000:async=1:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=${targetDuration.toFixed(3)},atrim=0:${targetDuration.toFixed(3)}[outa]`;

  const filterComplex = `${videoChain};${audioChain}`;
  const tempOutputPath = `${params.outputPath}.tmp.mp4`;
  fs.mkdirSync(path.dirname(params.outputPath), {recursive: true});
  if (fs.existsSync(tempOutputPath)) {
    try {
      fs.unlinkSync(tempOutputPath);
    } catch {
      // ignore stale temp removal failure
    }
  }

  // Stage 11: Encoding MP4 with real FFmpeg progress reporting
  params.onStageProgress?.(
    'encode_mp4',
    `MP4 (${targetWidth}×${targetHeight}, H.264 / AAC, ${sourceFps}fps) ဖန်တီးနေသည် (0%)...`,
    0,
    100,
  );

  const ffmpegArgs = [
    '-y',
    '-i',
    params.inputVideoPath,
    '-i',
    params.voiceoverAudioPath,
    '-filter_complex',
    filterComplex,
    '-map',
    '[outv]',
    '-map',
    '[outa]',
    '-map_metadata',
    '-1',
    '-r',
    String(sourceFps),
    '-vsync',
    'cfr',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    '-t',
    targetDuration.toFixed(3),
    '-progress',
    'pipe:1',
    '-nostats',
    tempOutputPath,
  ];

  await new Promise<void>((resolve, reject) => {
    const child = spawn('ffmpeg', ffmpegArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderrTail = '';
    let stdoutBuf = '';
    let lastReportAt = 0;

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split('\n');
      stdoutBuf = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('out_time_us=') || trimmed.startsWith('out_time_ms=')) {
          const val = Number.parseInt(trimmed.split('=')[1] ?? '0', 10);
          if (Number.isFinite(val) && val > 0) {
            const elapsedSec = val / 1_000_000;
            const now = Date.now();
            if (now - lastReportAt >= 450) {
              lastReportAt = now;
              const pct = Math.min(99, Math.max(1, Math.round((elapsedSec / targetDuration) * 100)));
              params.onStageProgress?.(
                'encode_mp4',
                `MP4 ဖန်တီးနေသည်: ${Math.min(elapsedSec, targetDuration).toFixed(1)}s / ${targetDuration.toFixed(1)}s (${pct}%)`,
                pct,
                100,
              );
            }
          }
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-3000);
    });

    child.on('error', (err) => {
      reject(new Error(`FFmpeg ဖွင့်လှစ်၍မရပါ: ${err.message}`));
    });

    child.on('close', (code) => {
      if (code !== 0) {
        try {
          if (fs.existsSync(tempOutputPath)) {
            fs.unlinkSync(tempOutputPath);
          }
        } catch {
          // ignore cleanup failure
        }
        const relevantLines = stderrTail
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(-4)
          .join(' | ');
        reject(
          new Error(
            relevantLines
              ? `FFmpeg ဗီဒီယို ဖန်တီးမှု မအောင်မြင်ပါ (exit ${code}): ${relevantLines}`
              : `FFmpeg ဗီဒီယို ဖန်တီးမှု မအောင်မြင်ပါ (exit code ${code})။`,
          ),
        );
        return;
      }
      resolve();
    });
  });

  params.onStageProgress?.(
    'encode_mp4',
    `MP4 ဖန်တီးပြီးပါပြီ (${targetDuration.toFixed(1)}s · ${targetWidth}×${targetHeight} H.264 / AAC)။`,
    100,
    100,
  );

  // Stage 12: Validating final video with FFprobe
  params.onStageProgress?.(
    'validate_mp4',
    'FFprobe ဖြင့် 720×1280, yuv420p, AAC Voiceover, Original Audio Mute နှင့် Subtitle Burn-in တို့ကို စစ်ဆေးနေသည်...',
  );

  try {
    const validated = await validateFinalMp4(tempOutputPath, targetDuration, {
      require720x1280: true,
      expectSubtitlesBurned: willBurnSubtitles,
      assPath,
    });
    fs.renameSync(tempOutputPath, params.outputPath);
    return validated;
  } catch (validationErr) {
    try {
      if (fs.existsSync(tempOutputPath)) {
        fs.unlinkSync(tempOutputPath);
      }
    } catch {
      // ignore cleanup failure
    }
    throw validationErr;
  }
}

