import {execFile} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';
import * as ort from 'onnxruntime-node';
import {
  getHfToken,
  getHfTokenStatus,
  getPreferences,
} from '../storage/secretStorage.ts';
import type {MaskedKeyStatus, NaraVoiceOption} from '../types.ts';
import {applySafeAudioTempoToWav, probeMediaDuration} from './ffmpegService.ts';

const execFileAsync = promisify(execFile);

export const NARA_MINI_VOICES: NaraVoiceOption[] = [
  {
    id: 'shoon',
    label: 'Shoon (အမျိုးသမီး)',
    language: 'မြန်မာ',
    gender: 'Female',
    description: 'ကြည်လင်ပြတ်သားသော စကားပြော အမျိုးသမီးအသံ (YeeNyunn/nara-mini-v1)',
  },
  {
    id: 'thazin',
    label: 'Thazin (အမျိုးသမီး)',
    language: 'မြန်မာ',
    gender: 'Female',
    description: 'ခံစားချက်ပါဝင်သော အမျိုးသမီး ဇာတ်လမ်းပြောအသံ (YeeNyunn/nara-mini-v1)',
  },
  {
    id: 'ko-banyar',
    label: 'Ko Banyar (အမျိုးသား)',
    language: 'မြန်မာ',
    gender: 'Male',
    description: 'တည်ငြိမ်နက်ရှိုင်းသော အမျိုးသားအသံ (YeeNyunn/nara-mini-v1)',
  },
  {
    id: 'htet-myat',
    label: 'Htet Myat (အမျိုးသား)',
    language: 'မြန်မာ',
    gender: 'Male',
    description: 'ပြတ်သားသွက်လက်သော အမျိုးသားအသံ (YeeNyunn/nara-mini-v1)',
  },
];

const SHARED_MODEL_FILES = [
  'LICENSE',
  'NOTICE',
  'inference_config.json',
  'frontend/__init__.py',
  'frontend/char_map.py',
  'frontend/g2p_my.py',
  'frontend/lexicon_exceptions.tsv',
  'frontend/mined_rules.tsv',
  'frontend/my_numbers.py',
  'frontend/nara_frontend.py',
  'frontend/nara_names.py',
];

const VOICE_FILES = ['voice.json', 'encoder.onnx', 'decoder.onnx'];

const MIN_REQUIRED_FREE_MEM_BYTES = 350 * 1024 * 1024;
const MIN_REQUIRED_FREE_DISK_BYTES = 450 * 1024 * 1024;

interface VoiceMetadata {
  vocab: Record<string, number>;
  centers: number[];
  styles: number[][];
}

interface LoadedNaraSession {
  voiceId: string;
  encoder: ort.InferenceSession;
  decoder: ort.InferenceSession;
  metadata: VoiceMetadata;
}

interface GradioEndpointParam {
  parameter_name?: string;
  label?: string;
  type?: {type?: string};
  parameter_default?: unknown;
  component?: string;
}

interface InspectedGradioEndpoint {
  baseUrl: string;
  apiPrefix: '/gradio_api' | '/api';
  fnName: string;
  parameters: GradioEndpointParam[];
}

let activeSession: LoadedNaraSession | null = null;
let sessionPromise: Promise<LoadedNaraSession> | null = null;
let lastSynthesisVerified = false;
let lastEndpointTested: string | null = null;
let endpointConnectionVerified = false;
let endpointVerificationDetail: string | null = null;
let cachedGradioSchema: InspectedGradioEndpoint | null = null;

export interface NaraModelStatus {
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
}

export function getNaraModelId(): string {
  return process.env.NARA_MINI_MODEL_ID?.trim() || 'YeeNyunn/nara-mini-v1';
}

function hasSharedFrontendFiles(modelDir: string): boolean {
  return SHARED_MODEL_FILES.every((rel) =>
    fs.existsSync(path.join(modelDir, rel)),
  );
}

export function getNaraModelDir(): string {
  const envPath = process.env.NARA_MINI_MODEL_PATH?.trim();
  if (envPath) {
    return envPath;
  }
  const yeeNyunnDir = path.resolve(process.cwd(), 'YeeNyunn', 'nara-mini-v1');
  const modelsDir = path.resolve(process.cwd(), 'models', 'nara-mini-v1');
  if (hasSharedFrontendFiles(yeeNyunnDir)) {
    return yeeNyunnDir;
  }
  if (hasSharedFrontendFiles(modelsDir)) {
    return modelsDir;
  }
  if (fs.existsSync(yeeNyunnDir)) {
    return yeeNyunnDir;
  }
  return modelsDir;
}

export function isVerifiedNaraVoice(voiceId: string): boolean {
  return NARA_MINI_VOICES.some((voice) => voice.id === voiceId);
}

export function assertVerifiedNaraVoice(voiceId: string): NaraVoiceOption {
  const cleanId = String(voiceId ?? '').trim();
  const found = NARA_MINI_VOICES.find((voice) => voice.id === cleanId);
  if (!found) {
    const allowed = NARA_MINI_VOICES.map((v) => v.id).join(', ');
    throw new Error(
      `ရွေးချယ်ထားသော Voice (${cleanId || 'empty'}) ကို Nara Mini v1 တွင် မရရှိနိုင်ပါ။ ရရှိနိုင်သော Voice များ: ${allowed}။`,
    );
  }
  return found;
}

export function getNaraVoice(voiceId: string): NaraVoiceOption {
  return assertVerifiedNaraVoice(voiceId);
}

const ASCII_DIGIT_TO_MYANMAR: Record<string, string> = {
  '0': '၀',
  '1': '၁',
  '2': '၂',
  '3': '၃',
  '4': '၄',
  '5': '၅',
  '6': '၆',
  '7': '၇',
  '8': '၈',
  '9': '၉',
};

export function validateMyanmarDialogueForNara(rawText: string): {
  normalizedText: string;
  warnings: string[];
} {
  const warnings: string[] = [];
  let cleaned = String(rawText ?? '')
    .replace(/^(?:Speaker\s+[A-Z0-9]+|[A-Z])\s*:\s*/gim, '')
    .replace(/[\u200B\u200C\u200D\uFEFF]/g, '')
    .replace(/[*_`#~^|<>{}\[\]]/g, '')
    .replace(/[!?]+/g, '။')
    .replace(/\.\.\.+/g, '၊')
    .replace(/\s+/g, ' ')
    .trim();

  if (/[0-9]/.test(cleaned)) {
    cleaned = cleaned.replace(/[0-9]/g, (d) => ASCII_DIGIT_TO_MYANMAR[d] ?? d);
  }

  const latinWords = cleaned.match(/[A-Za-z]{2,}/g);
  if (latinWords && latinWords.length > 0) {
    warnings.push(
      `အင်္ဂလိပ်စာလုံး (${latinWords.slice(0, 3).join(', ')}) ပါဝင်နေသဖြင့် မြန်မာအသံထွက် မပြည့်စုံနိုင်ပါ။`,
    );
  }

  if (!/[\u1000-\u109F]/.test(cleaned)) {
    throw new Error(
      'မြန်မာ Unicode စာသား မပါဝင်သောကြောင့် Nara Mini v1 ဖြင့် အသံသွင်း၍မရပါ။',
    );
  }

  return {
    normalizedText: cleaned,
    warnings,
  };
}

function getSystemResourceHeadroom(): {
  freeMemoryMb: number;
  freeStorageMb: number;
  insufficientMemory: boolean;
  insufficientStorage: boolean;
} {
  const freeMem = os.freemem();
  let freeDisk = MIN_REQUIRED_FREE_DISK_BYTES;
  try {
    const stat = fs.statfsSync(process.cwd());
    freeDisk = Number(stat.bavail) * Number(stat.bsize);
  } catch {
    // Ignore if statfsSync unsupported
  }

  return {
    freeMemoryMb: Math.round(freeMem / (1024 * 1024)),
    freeStorageMb: Math.round(freeDisk / (1024 * 1024)),
    insufficientMemory: freeMem < MIN_REQUIRED_FREE_MEM_BYTES,
    insufficientStorage: freeDisk < MIN_REQUIRED_FREE_DISK_BYTES,
  };
}

function getCachedVoices(modelDir: string): string[] {
  return NARA_MINI_VOICES.map((v) => v.id).filter((voiceId) =>
    VOICE_FILES.every((file) =>
      fs.existsSync(path.join(modelDir, 'onnx', voiceId, file)),
    ),
  );
}

export function getNaraModelStatus(): NaraModelStatus {
  const modelId = getNaraModelId();
  const modelDir = getNaraModelDir();
  const prefs = getPreferences();
  const endpointUrl = prefs.naraEndpoint || '';
  const hfTokenStatus = getHfTokenStatus();
  const cachedVoices = getCachedVoices(modelDir);
  const sharedReady = hasSharedFrontendFiles(modelDir);
  const weightsDetected = cachedVoices.length > 0 && sharedReady;
  const resources = getSystemResourceHeadroom();
  const insufficientResources =
    resources.insufficientMemory || resources.insufficientStorage;

  const isLoaded = activeSession !== null;
  const mode: 'local-onnx' | 'remote-endpoint' = endpointUrl
    ? 'remote-endpoint'
    : 'local-onnx';

  let connectionState: 'CONNECTED' | 'NOT CONNECTED' = 'NOT CONNECTED';
  let statusLabel = 'NOT CONNECTED';
  let detail = '';

  if (mode === 'remote-endpoint') {
    if (endpointConnectionVerified && lastEndpointTested === endpointUrl) {
      connectionState = 'CONNECTED';
      statusLabel = 'CONNECTED — Endpoint နှင့် Schema စစ်ဆေးပြီး';
      detail =
        endpointVerificationDetail ||
        `Nara Mini v1 endpoint (${endpointUrl}) နှင့် ချိတ်ဆက်မှု အတည်ပြုပြီးပါပြီ။`;
    } else {
      connectionState = 'NOT CONNECTED';
      statusLabel = 'NOT CONNECTED';
      detail =
        endpointVerificationDetail ||
        `Remote Endpoint (${endpointUrl}) ကို ချိတ်ဆက်စစ်ဆေးမှု မအောင်မြင်သေးပါ သို့မဟုတ် မစစ်ဆေးရသေးပါ။`;
    }
  } else if (insufficientResources) {
    connectionState = 'NOT CONNECTED';
    statusLabel = 'NOT CONNECTED — Memory/Storage မလုံလောက်ပါ';
    detail = `လွတ်နေသော RAM (${resources.freeMemoryMb} MB) သို့မဟုတ် Disk (${resources.freeStorageMb} MB) သည် Local ONNX Model အတွက် မလုံလောက်ပါ။`;
  } else if (!weightsDetected) {
    connectionState = 'NOT CONNECTED';
    statusLabel = 'NOT CONNECTED — Local ONNX Model မရှိသေးပါ';
    detail = `${modelId} သည် Local ONNX Model ဖြစ်ပြီး Public REST API မရှိပါ။ စက်ထဲတွင် ONNX ဖိုင်များ မရှိသေးပါ (HF_TOKEN သို့မဟုတ် Gradio Endpoint ချိတ်ဆက်ရန် လိုအပ်ပါသည်)။`;
  } else if (lastSynthesisVerified || isLoaded) {
    connectionState = 'CONNECTED';
    statusLabel = 'CONNECTED — Local ONNX စစ်ဆေးပြီး';
    detail = `${modelId} Local ONNX Model ကို "${activeSession?.voiceId ?? cachedVoices[0]}" အသံဖြင့် ချိတ်ဆက်အသုံးပြုနိုင်ပါပြီ။`;
  } else {
    connectionState = 'CONNECTED';
    statusLabel = 'CONNECTED — Local ONNX အသင့်ရှိသည်';
    detail = `${modelId} Local ONNX Model (${cachedVoices.join(', ')}) ကို စက်ထဲတွင် တွေ့ရှိပြီး အသုံးပြုရန် အသင့်ဖြစ်နေပါပြီ။`;
  }

  return {
    engineId: 'nara-mini-v1',
    engineName: 'Nara Mini v1',
    modelId,
    mode,
    connectionState,
    endpointUrl,
    hfTokenStatus,
    available: mode === 'remote-endpoint' ? endpointConnectionVerified : !insufficientResources,
    loaded: isLoaded,
    loadedVoiceId: activeSession?.voiceId ?? null,
    weightsDetected,
    cachedVoices,
    synthesisVerified: lastSynthesisVerified,
    freeMemoryMb: resources.freeMemoryMb,
    freeStorageMb: resources.freeStorageMb,
    insufficientResources,
    statusLabel,
    detail,
    costNote:
      'YeeNyunn/nara-mini-v1 သည် Local ONNX Model ဖြစ်ပါသည်။ Remote Hugging Face Gradio Space သုံးလျှင် /gradio_api/info နှင့် HF_TOKEN ဖြင့် စစ်ဆေးချိတ်ဆက်ပါသည်။',
  };
}

export function resetNaraEndpointVerification(): void {
  lastEndpointTested = null;
  endpointConnectionVerified = false;
  endpointVerificationDetail = null;
  cachedGradioSchema = null;
}

/**
 * Inspects real Gradio API schema via `/gradio_api/info` (or `/info`) using HF_TOKEN if configured.
 * Never assumes or invents non-existent `/tts` endpoints.
 */
async function inspectGradioEndpointSchema(endpointUrl: string): Promise<InspectedGradioEndpoint> {
  const base = endpointUrl.replace(/\/+$/, '');
  const hfToken = getHfToken();
  const headers: Record<string, string> = {};
  if (hfToken) {
    headers.Authorization = `Bearer ${hfToken}`;
  }

  const candidates: Array<{path: string; prefix: '/gradio_api' | '/api'}> = [
    {path: '/gradio_api/info', prefix: '/gradio_api'},
    {path: '/info', prefix: '/api'},
  ];

  for (const candidate of candidates) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(`${base}${candidate.path}`, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) continue;

      const parsed = (await res.json()) as {
        named_endpoints?: Record<string, {parameters?: GradioEndpointParam[]}>;
        unnamed_endpoints?: Record<string, {parameters?: GradioEndpointParam[]}>;
      };

      const named = parsed.named_endpoints ?? {};
      const unnamed = parsed.unnamed_endpoints ?? {};

      // Prefer a named endpoint whose parameters include text / speech / voice / tts
      const namedEntries = Object.entries(named);
      const preferredEntry =
        namedEntries.find(([name, info]) => {
          const pNames = (info.parameters ?? [])
            .map((p) => `${p.parameter_name ?? ''} ${p.label ?? ''}`.toLowerCase())
            .join(' ');
          return (
            /tts|synth|speak|generate|predict/i.test(name) ||
            /text|myanmar|burmese|voice|speaker/.test(pNames)
          );
        }) ??
        namedEntries[0] ??
        Object.entries(unnamed)[0];

      if (preferredEntry) {
        const [rawName, info] = preferredEntry;
        return {
          baseUrl: base,
          apiPrefix: candidate.prefix,
          fnName: rawName.replace(/^\/+/, ''),
          parameters: Array.isArray(info.parameters) ? info.parameters : [],
        };
      }
    } catch {
      // Try next info path
    }
  }

  throw new Error(
    `Remote Gradio endpoint (${base}) တွင် /gradio_api/info Schema မတွေ့ရှိပါ။ မှန်ကန်သော Hugging Face Gradio Space URL ဟုတ်မဟုတ် စစ်ဆေးပါ။`,
  );
}

async function synthesizeViaGradioEndpoint(params: {
  endpointUrl: string;
  voiceId: string;
  text: string;
  outputPath: string;
  speechSpeed?: number;
}): Promise<{outputPath: string; durationSeconds: number; sampleCount: number}> {
  const schema =
    cachedGradioSchema && cachedGradioSchema.baseUrl === params.endpointUrl.replace(/\/+$/, '')
      ? cachedGradioSchema
      : await inspectGradioEndpointSchema(params.endpointUrl);
  cachedGradioSchema = schema;

  const hfToken = getHfToken();
  const headers: Record<string, string> = {'Content-Type': 'application/json'};
  if (hfToken) {
    headers.Authorization = `Bearer ${hfToken}`;
  }

  // Map Gradio endpoint parameters dynamically from inspected schema
  const dataArgs = schema.parameters.map((param, idx) => {
    const descriptor = `${param.parameter_name ?? ''} ${param.label ?? ''} ${param.component ?? ''}`.toLowerCase();
    if (/text|input|sentence|burmese|myanmar|prompt/.test(descriptor) || idx === 0) {
      return params.text;
    }
    if (/voice|speaker|model/.test(descriptor)) {
      return params.voiceId;
    }
    if (/speed|rate|tempo/.test(descriptor)) {
      return params.speechSpeed ?? 1.0;
    }
    return param.parameter_default ?? null;
  });

  if (dataArgs.length === 0) {
    dataArgs.push(params.text, params.voiceId);
  }

  const callUrl = `${schema.baseUrl}${schema.apiPrefix}/call/${schema.fnName}`;
  const callRes = await fetch(callUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({data: dataArgs}),
  });

  if (!callRes.ok) {
    const errBody = await callRes.text().catch(() => '');
    throw new Error(
      `Nara Mini v1 Gradio Endpoint (${schema.fnName}) ခေါ်ဆိုမှု မအောင်မြင်ပါ (HTTP ${callRes.status}): ${errBody}`,
    );
  }

  const callJson = (await callRes.json()) as {event_id?: string};
  if (!callJson.event_id) {
    throw new Error('Gradio Endpoint မှ event_id ပြန်လည်မရရှိပါ။');
  }

  const streamUrl = `${schema.baseUrl}${schema.apiPrefix}/call/${schema.fnName}/${encodeURIComponent(callJson.event_id)}`;
  const streamRes = await fetch(streamUrl, {
    method: 'GET',
    headers: hfToken ? {Authorization: `Bearer ${hfToken}`} : undefined,
  });

  if (!streamRes.ok) {
    throw new Error(`Gradio Endpoint ရလဒ် ရယူမှု မအောင်မြင်ပါ (HTTP ${streamRes.status})။`);
  }

  const sseText = await streamRes.text();
  const dataLines = sseText
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim());

  let audioUrlOrPath: string | null = null;
  for (let i = dataLines.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(dataLines[i]) as unknown;
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        if (typeof item === 'string' && /^https?:\/\//i.test(item)) {
          audioUrlOrPath = item;
          break;
        }
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          if (typeof obj.url === 'string') {
            audioUrlOrPath = obj.url;
            break;
          }
          if (typeof obj.path === 'string') {
            audioUrlOrPath = `${schema.baseUrl}${schema.apiPrefix}/file=${obj.path}`;
            break;
          }
        }
      }
      if (audioUrlOrPath) break;
    } catch {
      // ignore non-json SSE line
    }
  }

  if (!audioUrlOrPath) {
    throw new Error('Nara Mini v1 Gradio Endpoint မှ အသံဖိုင် URL မရရှိပါ။');
  }

  const audioRes = await fetch(audioUrlOrPath, {
    headers: hfToken ? {Authorization: `Bearer ${hfToken}`} : undefined,
  });
  if (!audioRes.ok) {
    throw new Error(`Nara Mini v1 အသံဖိုင် ဒေါင်းလုဒ် မအောင်မြင်ပါ (HTTP ${audioRes.status})။`);
  }

  const rawBuf = Buffer.from(await audioRes.arrayBuffer());
  const rawTmpPath = `${params.outputPath}.raw`;
  fs.mkdirSync(path.dirname(params.outputPath), {recursive: true});
  fs.writeFileSync(rawTmpPath, rawBuf);

  // Normalize to standard 24kHz mono PCM WAV for FFmpeg compatibility
  await execFileAsync(
    'ffmpeg',
    ['-y', '-i', rawTmpPath, '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', params.outputPath],
    {timeout: 30000},
  );
  try {
    fs.unlinkSync(rawTmpPath);
  } catch {
    // ignore temp cleanup
  }

  const measuredDuration = await probeMediaDuration(params.outputPath);
  if (!fs.existsSync(params.outputPath) || measuredDuration <= 0) {
    throw new Error('Gradio Endpoint မှ ရရှိသော အသံဖိုင်ကို ဖတ်၍မရပါ။');
  }

  endpointConnectionVerified = true;
  lastSynthesisVerified = true;

  return {
    outputPath: params.outputPath,
    durationSeconds: measuredDuration,
    sampleCount: Math.round(measuredDuration * 24000),
  };
}

export async function testNaraConnection(): Promise<{
  ok: boolean;
  connectionState: 'CONNECTED' | 'NOT CONNECTED';
  message: string;
}> {
  const prefs = getPreferences();
  const endpointUrl = prefs.naraEndpoint?.trim();
  const hfToken = getHfToken();
  const headers: Record<string, string> = {};
  if (hfToken) {
    headers.Authorization = `Bearer ${hfToken}`;
  }

  if (endpointUrl) {
    lastEndpointTested = endpointUrl;
    try {
      const schema = await inspectGradioEndpointSchema(endpointUrl);
      cachedGradioSchema = schema;
      endpointConnectionVerified = true;
      endpointVerificationDetail = `Gradio Endpoint (${schema.baseUrl}${schema.apiPrefix}/info -> /${schema.fnName}) Schema စစ်ဆေးမှု အောင်မြင်ပါသည်။`;
      return {
        ok: true,
        connectionState: 'CONNECTED',
        message: endpointVerificationDetail,
      };
    } catch (err) {
      endpointConnectionVerified = false;
      endpointVerificationDetail =
        err instanceof Error
          ? `NOT CONNECTED: ${err.message}`
          : 'NOT CONNECTED: Remote Endpoint Schema စစ်ဆေးမှု မအောင်မြင်ပါ။';
      return {
        ok: false,
        connectionState: 'NOT CONNECTED',
        message: endpointVerificationDetail,
      };
    }
  }

  // Local ONNX mode: verify local ONNX weights + synthesis
  const status = getNaraModelStatus();
  if (status.weightsDetected) {
    const testRes = await testNaraVoiceSynthesis(prefs.defaultVoiceId || 'shoon');
    return {
      ok: testRes.ok,
      connectionState: testRes.ok ? 'CONNECTED' : 'NOT CONNECTED',
      message: testRes.ok
        ? `CONNECTED: ${testRes.message}`
        : `NOT CONNECTED: ${testRes.message}`,
    };
  }

  const modelId = getNaraModelId();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const hfRes = await fetch(`https://huggingface.co/api/models/${modelId}`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!hfRes.ok) {
      return {
        ok: false,
        connectionState: 'NOT CONNECTED',
        message: `NOT CONNECTED: Local ONNX ဖိုင် မရှိသေးဘဲ Hugging Face (${hfRes.status}) စစ်ဆေးမှု မအောင်မြင်ပါ။`,
      };
    }
    return {
      ok: false,
      connectionState: 'NOT CONNECTED',
      message:
        'NOT CONNECTED: Hugging Face repo ကို တွေ့ရှိသော်လည်း Local ONNX Model ဖိုင်များ စက်ထဲသို့ မဒေါင်းလုဒ်ရသေးပါ။',
    };
  } catch (err) {
    return {
      ok: false,
      connectionState: 'NOT CONNECTED',
      message:
        err instanceof Error
          ? `NOT CONNECTED: ${err.message}`
          : 'NOT CONNECTED: Nara Mini v1 Local ONNX Model ချိတ်ဆက်၍မရသေးပါ။',
    };
  }
}

async function downloadFileAtomic(url: string, destPath: string): Promise<void> {
  fs.mkdirSync(path.dirname(destPath), {recursive: true});
  const tmpPath = `${destPath}.tmp`;
  const hfToken = getHfToken();
  const headers: Record<string, string> = {};
  if (hfToken) {
    headers.Authorization = `Bearer ${hfToken}`;
  }
  const response = await fetch(url, {headers});
  if (!response.ok || !response.body) {
    throw new Error(`Hugging Face မှ "${path.basename(destPath)}" ဒေါင်းလုဒ် မအောင်မြင်ပါ (HTTP ${response.status})။`);
  }
  const arrayBuf = await response.arrayBuffer();
  fs.writeFileSync(tmpPath, Buffer.from(arrayBuf));
  fs.renameSync(tmpPath, destPath);
}

async function ensureVoiceAssetsCached(voiceId: string): Promise<string> {
  const modelId = getNaraModelId();
  const modelDir = getNaraModelDir();
  const resources = getSystemResourceHeadroom();

  const missingShared = SHARED_MODEL_FILES.filter(
    (rel) => !fs.existsSync(path.join(modelDir, rel)),
  );
  const missingVoice = VOICE_FILES.filter(
    (file) => !fs.existsSync(path.join(modelDir, 'onnx', voiceId, file)),
  );

  if ((missingShared.length > 0 || missingVoice.length > 0) && resources.insufficientStorage) {
    throw new Error(
      `Nara Mini v1 (${voiceId}) အသံဖိုင် သိမ်းဆည်းရန် Disk နေရာလွတ် မလုံလောက်ပါ (${resources.freeStorageMb} MB)။`,
    );
  }

  const baseUrl = `https://huggingface.co/${modelId}/resolve/main`;
  for (const rel of missingShared) {
    await downloadFileAtomic(`${baseUrl}/${rel}`, path.join(modelDir, rel));
  }
  for (const file of missingVoice) {
    const rel = `onnx/${voiceId}/${file}`;
    await downloadFileAtomic(`${baseUrl}/${rel}`, path.join(modelDir, rel));
  }

  return path.join(modelDir, 'onnx', voiceId);
}

export async function loadNaraSession(voiceIdInput: string): Promise<LoadedNaraSession> {
  const voice = assertVerifiedNaraVoice(voiceIdInput);

  if (activeSession && activeSession.voiceId === voice.id) {
    return activeSession;
  }

  if (sessionPromise) {
    const existing = await sessionPromise;
    if (existing.voiceId === voice.id) {
      return existing;
    }
  }

  sessionPromise = (async () => {
    const resources = getSystemResourceHeadroom();
    if (resources.insufficientMemory) {
      throw new Error(
        `Nara Mini v1 ONNX Model ဖွင့်ရန် RAM မလုံလောက်ပါ (${resources.freeMemoryMb} MB)။`,
      );
    }

    const voiceDir = await ensureVoiceAssetsCached(voice.id);

    if (activeSession) {
      try {
        await activeSession.encoder.release();
        await activeSession.decoder.release();
      } catch {
        // Ignore release errors
      }
      activeSession = null;
    }

    const metadata = JSON.parse(
      fs.readFileSync(path.join(voiceDir, 'voice.json'), 'utf8'),
    ) as VoiceMetadata;

    const threads = Math.min(4, Math.max(1, os.cpus().length));
    const sessionOptions: ort.InferenceSession.SessionOptions = {
      executionProviders: ['cpu'],
      intraOpNumThreads: threads,
      interOpNumThreads: 1,
    };

    const encoder = await ort.InferenceSession.create(
      path.join(voiceDir, 'encoder.onnx'),
      sessionOptions,
    );
    const decoder = await ort.InferenceSession.create(
      path.join(voiceDir, 'decoder.onnx'),
      sessionOptions,
    );

    const loaded: LoadedNaraSession = {
      voiceId: voice.id,
      encoder,
      decoder,
      metadata,
    };
    activeSession = loaded;
    return loaded;
  })();

  try {
    return await sessionPromise;
  } finally {
    sessionPromise = null;
  }
}

function splitSpeechText(text: string, limit = 140): string[] {
  const units: string[] = [];
  const sentences = text.split(/(?<=[။!?…\n])\s*/u);
  for (const sentence of sentences) {
    const trimmedSentence = sentence.trim();
    if (!trimmedSentence) continue;

    if (trimmedSentence.length <= limit) {
      units.push(trimmedSentence);
      continue;
    }
    const clauses = trimmedSentence.split(/(?<=၊)\s*/u);
    for (let clause of clauses) {
      while (clause.length > limit) {
        let cut = clause.lastIndexOf(' ', limit);
        if (cut <= 0) {
          cut = limit;
        }
        units.push(clause.slice(0, cut));
        clause = clause.slice(cut).trim();
      }
      if (clause.trim()) {
        units.push(clause.trim());
      }
    }
  }
  return units;
}

async function phonemizePiecesSafe(
  modelDir: string,
  pieces: string[],
  vocab: Record<string, number>,
): Promise<number[][]> {
  const {spawn} = await import('node:child_process');
  const pyScript = [
    'import sys, json',
    'sys.path.insert(0, sys.argv[1])',
    'from frontend.my_numbers import verbalize',
    'from frontend.nara_frontend import phonemize, prepare_names',
    'payload = json.loads(sys.stdin.read())',
    'vocab = payload["vocab"]',
    'out = []',
    'for piece in payload["pieces"]:',
    '    norm = verbalize(piece)',
    '    prepped = prepare_names(norm)',
    '    chars = phonemize(prepped)',
    '    tokens = [vocab[c] for c in chars if c in vocab]',
    '    out.append(tokens)',
    'print(json.dumps(out))',
  ].join('\n');

  return new Promise((resolve, reject) => {
    const child = spawn('python3', ['-c', pyScript, modelDir], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Nara Burmese frontend failed (${code}): ${stderr}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout.trim()) as number[][]);
      } catch (err) {
        reject(err);
      }
    });
    child.stdin.write(JSON.stringify({pieces, vocab}));
    child.stdin.end();
  });
}

function repeatAlongAxis2(
  tensor: ort.Tensor,
  durations: number[],
  totalFrames: number,
): ort.Tensor {
  const [, channels, seqLen] = tensor.dims as [number, number, number];
  const src = tensor.data as Float32Array;
  const out = new Float32Array(channels * totalFrames);

  for (let c = 0; c < channels; c++) {
    let writeIdx = c * totalFrames;
    const srcRowOffset = c * seqLen;
    for (let l = 0; l < seqLen; l++) {
      const value = src[srcRowOffset + l];
      const rep = durations[l];
      for (let r = 0; r < rep; r++) {
        out[writeIdx++] = value;
      }
    }
  }
  return new ort.Tensor('float32', out, [1, channels, totalFrames]);
}

function encodeMonoWav24k(samples: Float32Array): Buffer {
  const sampleRate = 24000;
  const dataBytes = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const pcm = Math.round(clamped * 32767);
    buffer.writeInt16LE(pcm, 44 + i * 2);
  }
  return buffer;
}

export async function synthesizeBurmeseSpeechToWav(params: {
  voiceId: string;
  text: string;
  outputPath: string;
  speechSpeed?: number;
  interSentencePauseSeconds?: number;
}): Promise<{
  outputPath: string;
  durationSeconds: number;
  sampleCount: number;
}> {
  const verifiedVoice = assertVerifiedNaraVoice(params.voiceId);
  const {normalizedText: cleanText} = validateMyanmarDialogueForNara(params.text);
  if (!cleanText) {
    throw new Error('မြန်မာစာသား ဗလာဖြစ်နေသောကြောင့် အသံထုတ်လုပ်၍မရပါ။');
  }

  const prefs = getPreferences();
  const endpointUrl = prefs.naraEndpoint?.trim();
  if (endpointUrl) {
    return synthesizeViaGradioEndpoint({
      endpointUrl,
      voiceId: verifiedVoice.id,
      text: cleanText,
      outputPath: params.outputPath,
      speechSpeed: params.speechSpeed,
    });
  }

  const session = await loadNaraSession(verifiedVoice.id);
  const modelDir = getNaraModelDir();
  const pieces = splitSpeechText(cleanText);
  if (pieces.length === 0) {
    throw new Error('အသံထုတ်လုပ်နိုင်သော မြန်မာဝါကျ မတွေ့ရှိပါ။');
  }

  const tokenLists = await phonemizePiecesSafe(
    modelDir,
    pieces,
    session.metadata.vocab,
  );

  const chunks: Float32Array[] = [];
  const pauseSec = Math.min(0.55, Math.max(0.12, params.interSentencePauseSeconds ?? 0.22));
  const pauseSamples = new Float32Array(Math.round(pauseSec * 24000));

  for (let pieceIdx = 0; pieceIdx < tokenLists.length; pieceIdx++) {
    const tokens = tokenLists[pieceIdx];
    if (tokens.length === 0) {
      throw new Error(
        `Nara Mini v1 သည် စာသား ("${pieces[pieceIdx].slice(0, 40)}") အတွက် မြန်မာအသံထွက် Phoneme မတွေ့ရှိပါ — စာလုံးပေါင်းနှင့် မြန်မာ Unicode ကို စစ်ဆေးပါ။`,
      );
    }
    if (tokens.length > 508) {
      throw new Error('စာသားအပိုင်းသည် Nara Mini v1 508-phoneme ကန့်သတ်ချက်ထက် ကျော်လွန်နေပါသည်။');
    }

    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < session.metadata.centers.length; i++) {
      const diff = Math.abs(session.metadata.centers[i] - tokens.length);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }

    const styleVec = Float32Array.from(session.metadata.styles[bestIdx]);
    const styleTensor = new ort.Tensor('float32', styleVec, [1, styleVec.length]);
    const paddedTokens = BigInt64Array.from(
      [0, ...tokens, 0].map((val) => BigInt(val)),
    );
    const tokensTensor = new ort.Tensor('int64', paddedTokens, [
      1,
      paddedTokens.length,
    ]);

    const encOut = await session.encoder.run({
      tokens: tokensTensor,
      style: styleTensor,
    });

    const durData = encOut.durations.data as BigInt64Array | Int32Array;
    const durations: number[] = [];
    let totalFrames = 0;
    for (let i = 0; i < durData.length; i++) {
      const d = Number(durData[i]);
      if (d < 1) {
        throw new Error('Nara Mini v1 phoneme duration တွက်ချက်မှု မမှန်ကန်ပါ။');
      }
      durations.push(d);
      totalFrames += d;
    }

    if (totalFrames < 1 || totalFrames > 20000) {
      throw new Error('Nara Mini v1 frame count တွက်ချက်မှု မမှန်ကန်ပါ။');
    }

    const decOut = await session.decoder.run({
      prosody: repeatAlongAxis2(encOut.prosody, durations, totalFrames),
      text: repeatAlongAxis2(encOut.text, durations, totalFrames),
      style: styleTensor,
    });

    const firstKey = Object.keys(decOut)[0];
    const samples = decOut[firstKey].data as Float32Array;
    if (samples.length < 2400) {
      throw new Error('Nara Mini v1 မှ ထုတ်လုပ်သော အသံနမူနာ အရေအတွက် နည်းပါးလွန်းပါသည်။');
    }
    for (let i = 0; i < samples.length; i++) {
      if (!Number.isFinite(samples[i])) {
        throw new Error('Nara Mini v1 အသံနမူနာ ဒေတာ မှားယွင်းနေပါသည်။');
      }
    }

    if (chunks.length > 0) {
      chunks.push(pauseSamples);
    }
    chunks.push(samples);
  }

  if (chunks.length === 0) {
    throw new Error(
      'Nara Mini v1 သည် ဤစာသားအပိုင်းအတွက် မြန်မာ phoneme များ မထုတ်လုပ်နိုင်ပါ။',
    );
  }

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  fs.mkdirSync(path.dirname(params.outputPath), {recursive: true});
  const wavBuffer = encodeMonoWav24k(merged);
  fs.writeFileSync(params.outputPath, wavBuffer);

  // Measure actual WAV audio duration with FFprobe — never estimate by character count
  const probedDuration = await probeMediaDuration(params.outputPath);
  let measuredDuration =
    probedDuration > 0 ? probedDuration : Math.round((merged.length / 24000) * 1000) / 1000;

  if (!fs.existsSync(params.outputPath) || fs.statSync(params.outputPath).size <= 44 || measuredDuration <= 0) {
    throw new Error('ထုတ်လုပ်ထားသော Nara Mini v1 အသံဖိုင်ကို ဖွင့်၍မရပါ။');
  }

  if (typeof params.speechSpeed === 'number' && Math.abs(params.speechSpeed - 1.0) > 0.02) {
    const fitted = await applySafeAudioTempoToWav(
      params.outputPath,
      params.outputPath,
      params.speechSpeed,
    );
    measuredDuration = fitted.durationSeconds;
  }

  lastSynthesisVerified = true;

  return {
    outputPath: params.outputPath,
    durationSeconds: measuredDuration,
    sampleCount: merged.length,
  };
}

export async function testNaraVoiceSynthesis(voiceId: string): Promise<{
  ok: boolean;
  voice: NaraVoiceOption;
  statusCode: number;
  audioBase64?: string;
  durationSeconds?: number;
  message: string;
}> {
  const voice = getNaraVoice(voiceId);
  try {
    const tmpWav = path.join(
      os.tmpdir(),
      `nt_recap_test_${voice.id}_${Date.now()}.wav`,
    );
    const sampleText =
      'မင်္ဂလာပါ။ အခုကြားနေရတာကတော့ နာရာ မီနီ ဗားရှင်း တစ် မြန်မာအသံ စမ်းသပ်ချက် ဖြစ်ပါတယ်။';

    const result = await synthesizeBurmeseSpeechToWav({
      voiceId: voice.id,
      text: sampleText,
      outputPath: tmpWav,
    });

    const audioBase64 = fs.readFileSync(tmpWav).toString('base64');
    try {
      fs.unlinkSync(tmpWav);
    } catch {
      // ignore temp cleanup failure
    }

    return {
      ok: true,
      voice,
      statusCode: 200,
      audioBase64,
      durationSeconds: result.durationSeconds,
      message: `${voice.label} (Nara Mini v1) ဖြင့် ${result.durationSeconds.toFixed(2)}s မြန်မာစကားပြောအသံ စမ်းသပ်ထုတ်လုပ်ပြီးပါပြီ။`,
    };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Nara Mini v1 ဖြင့် မြန်မာအသံ စမ်းသပ်ထုတ်လုပ်မှု မအောင်မြင်ပါ။';
    return {
      ok: false,
      voice,
      statusCode: 503,
      message,
    };
  }
}
