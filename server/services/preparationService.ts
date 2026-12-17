import fs from 'node:fs';
import {
  getProjectById,
  resolveSafeUploadPath,
} from '../storage/projectStorage.ts';
import {
  getAssemblyAiKeyStatus,
  getGroqKeyStatus,
  getHfTokenStatus,
} from '../storage/secretStorage.ts';
import type {PreparationCheckItem, PreparationReport} from '../types.ts';
import {getFfmpegStatus, probeVideoMediaInfo} from './ffmpegService.ts';
import {getNaraModelStatus} from './ttsService.ts';

const MIN_REQUIRED_FREE_BYTES = 150 * 1024 * 1024;

async function checkNetworkConnectivity(): Promise<{ok: boolean; detail: string}> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch('https://api.groq.com', {
      method: 'HEAD',
      signal: controller.signal,
    });
    clearTimeout(timer);
    // Any HTTP response confirms real network reachability
    return {
      ok: res.status > 0,
      detail: 'အင်တာနက် ချိတ်ဆက်မှု ရှိပါသည်။',
    };
  } catch (err) {
    return {
      ok: false,
      detail:
        err instanceof Error
          ? `အင်တာနက် ချိတ်ဆက်မှု မရရှိပါ (${err.message})`
          : 'အင်တာနက် ချိတ်ဆက်မှု မရရှိပါ။',
    };
  }
}

export async function runPreparationChecks(
  projectId?: string | null,
): Promise<PreparationReport> {
  const checks: PreparationCheckItem[] = [];

  const project = projectId ? getProjectById(projectId) : null;
  const videoPath = project ? resolveSafeUploadPath(project.storedFilename) : null;
  const fileExists = Boolean(videoPath && fs.existsSync(videoPath));

  // 1. Video File Check
  checks.push({
    id: 'video_file',
    label: 'ဗီဒီယိုဖိုင် ရှိမရှိ စစ်ဆေးခြင်း',
    ok: fileExists,
    detail: !project
      ? 'စစ်ဆေးရန် ပရောဂျက် ဗီဒီယို မရွေးချယ်ရသေးပါ။'
      : fileExists
        ? `${project.filename} ကို ဆာဗာပေါ်တွင် တွေ့ရှိပါသည်။`
        : 'တင်ထားသော ဗီဒီယိုဖိုင်ကို ဆာဗာပေါ်တွင် ရှာမတွေ့ပါ။',
  });

  // 2. Video Playable Check
  let playable = false;
  let playableDetail = 'ဗီဒီယိုဖိုင် မရှိသေးသောကြောင့် ဖွင့်နိုင်မှု မစစ်ဆေးရသေးပါ။';
  if (fileExists && videoPath) {
    try {
      const info = await probeVideoMediaInfo(videoPath);
      if (info.videoCodec && info.width > 0 && info.height > 0 && info.durationSeconds > 0) {
        playable = true;
        playableDetail = `ဖွင့်နိုင်ပါသည် (${info.width}×${info.height}, ${info.durationSeconds.toFixed(1)}s, ${info.videoCodec.toUpperCase()})။`;
      } else {
        playableDetail = 'ဗီဒီယိုလမ်းကြောင်း သို့မဟုတ် ကြာချိန်ကို ဖတ်၍မရပါ။';
      }
    } catch {
      playableDetail = 'FFprobe ဖြင့် ဗီဒီယိုဖိုင်ကို ဖွင့်စစ်ဆေး၍မရပါ။';
    }
  }
  checks.push({
    id: 'video_playable',
    label: 'ဗီဒီယို ဖွင့်နိုင်မနိုင် စစ်ဆေးခြင်း',
    ok: playable,
    detail: playableDetail,
  });

  // 3. FFmpeg Availability
  const ffmpeg = await getFfmpegStatus();
  const ffmpegOk = ffmpeg.available && ffmpeg.ffprobeAvailable;
  checks.push({
    id: 'ffmpeg',
    label: 'FFmpeg ရှိမရှိ စစ်ဆေးခြင်း',
    ok: ffmpegOk,
    detail: ffmpegOk
      ? 'FFmpeg နှင့် FFprobe နှစ်ခုလုံး အသင့်ရှိနေပါသည်။'
      : 'FFmpeg သို့မဟုတ် FFprobe ကို စက်ပေါ်တွင် မတွေ့ရှိပါ။',
  });

  // 4. Storage Sufficiency
  let storageOk = false;
  let storageDetail = 'သိုလှောင်မှုနေရာ စစ်ဆေး၍မရပါ။';
  try {
    const stat = fs.statfsSync(process.cwd());
    const freeBytes = Number(stat.bavail) * Number(stat.bsize);
    const requiredBytes = Math.max(
      MIN_REQUIRED_FREE_BYTES,
      (project?.fileSize ?? 0) * 2,
    );
    const freeMb = Math.round(freeBytes / (1024 * 1024));
    const reqMb = Math.round(requiredBytes / (1024 * 1024));
    storageOk = freeBytes >= requiredBytes;
    storageDetail = storageOk
      ? `လုံလောက်ပါသည် (${freeMb} MB လွတ်နေသည် · အနည်းဆုံး ${reqMb} MB လိုအပ်သည်)။`
      : `သိုလှောင်မှုနေရာ မလုံလောက်ပါ (${freeMb} MB သာ ကျန်ရှိသည် · ${reqMb} MB လိုအပ်သည်)။`;
  } catch {
    storageOk = false;
  }
  checks.push({
    id: 'storage',
    label: 'Storage လုံလောက်မှု စစ်ဆေးခြင်း',
    ok: storageOk,
    detail: storageDetail,
  });

  // 5. API Configuration Completeness
  const groqKey = getGroqKeyStatus();
  const assemblyKey = getAssemblyAiKeyStatus();
  const hfToken = getHfTokenStatus();
  const naraStatus = getNaraModelStatus();
  const apiReady = groqKey.configured && assemblyKey.configured;
  const missingParts: string[] = [];
  if (!groqKey.configured) missingParts.push('Groq API Key');
  if (!assemblyKey.configured) missingParts.push('AssemblyAI API Key');
  if (naraStatus.connectionState !== 'CONNECTED') {
    missingParts.push(`Nara Mini v1 (${naraStatus.connectionState})`);
  }
  checks.push({
    id: 'api_config',
    label: 'API Configuration ပြည့်စုံမှု စစ်ဆေးခြင်း',
    ok: apiReady && naraStatus.connectionState === 'CONNECTED',
    detail:
      missingParts.length === 0
        ? `Groq, AssemblyAI, Nara Mini v1 (${hfToken.configured ? 'HF Token ပါရှိသည်' : 'Local ONNX'}) ပြည့်စုံပါသည်။`
        : `လိုအပ်ချက်များ: ${missingParts.join(' · ')}`,
  });

  // 6. Network Connection Check
  const net = await checkNetworkConnectivity();
  checks.push({
    id: 'network',
    label: 'Network Connection ရှိမရှိ စစ်ဆေးခြင်း',
    ok: net.ok,
    detail: net.detail,
  });

  return {
    ready: checks.every((item) => item.ok),
    checkedAt: new Date().toISOString(),
    checks,
  };
}
