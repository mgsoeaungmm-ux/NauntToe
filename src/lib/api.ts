import type {
  CharacterVoiceAssignment,
  NaraVoiceOption,
  PreparationReport,
  RecapProject,
  SettingsStatusResponse,
  StudioSettings,
  SubtitleCueItem,
} from '../types/recap';

const RUNTIME_API_URL_KEY = 'nt_recap_api_base_url';

export function getConfiguredApiBaseUrl(): string {
  const buildEnvUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (buildEnvUrl) {
    return buildEnvUrl.replace(/\/+$/, '');
  }
  try {
    const saved = window.localStorage.getItem(RUNTIME_API_URL_KEY)?.trim();
    if (saved) {
      return saved.replace(/\/+$/, '');
    }
  } catch {
    // ignore storage restriction
  }
  return '';
}

export function setRuntimeApiBaseUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) {
      window.localStorage.setItem(RUNTIME_API_URL_KEY, clean);
    } else {
      window.localStorage.removeItem(RUNTIME_API_URL_KEY);
    }
  } catch {
    // ignore storage restriction
  }
}

export function resolveApiUrl(pathOrUrl: string): string {
  if (!pathOrUrl) {
    return '';
  }
  if (/^https?:\/\//i.test(pathOrUrl) || pathOrUrl.startsWith('blob:')) {
    return pathOrUrl;
  }
  const base = getConfiguredApiBaseUrl();
  if (!base) {
    return pathOrUrl;
  }
  return pathOrUrl.startsWith('/') ? `${base}${pathOrUrl}` : `${base}/${pathOrUrl}`;
}

async function parseJson<T>(response: Response): Promise<T> {
  const data = (await response.json()) as T & {error?: string};
  if (!response.ok) {
    throw new Error(data.error || `တောင်းဆိုမှု မအောင်မြင်ပါ (${response.status})`);
  }
  return data;
}

export async function fetchProjects(): Promise<RecapProject[]> {
  const res = await fetch(resolveApiUrl('/api/projects'));
  const data = await parseJson<{projects: RecapProject[]}>(res);
  return data.projects;
}

export function uploadVideoProject(
  file: File,
  settings: StudioSettings,
  options: {
    durationSeconds?: number;
    replaceProjectId?: string | null;
    onProgress?: (percent: number) => void;
  } = {},
): Promise<RecapProject> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('video', file);
    formData.append('settings', JSON.stringify(settings));
    if (typeof options.durationSeconds === 'number' && options.durationSeconds > 0) {
      formData.append('durationSeconds', String(options.durationSeconds));
    }
    if (options.replaceProjectId) {
      formData.append('replaceProjectId', options.replaceProjectId);
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', resolveApiUrl('/api/projects/upload'));

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && options.onProgress) {
        const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        options.onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          project?: RecapProject;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.project) {
          resolve(parsed.project);
        } else {
          reject(new Error(parsed.error || `ဗီဒီယိုတင်မှု မအောင်မြင်ပါ (${xhr.status})`));
        }
      } catch {
        reject(new Error(`ဗီဒီယိုတင်မှု မအောင်မြင်ပါ (${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('ဗီဒီယိုတင်နေစဉ် ကွန်ရက်ချိတ်ဆက်မှု အမှားဖြစ်ပေါ်ပါသည်။'));
    };

    xhr.send(formData);
  });
}

export async function updateProjectApi(
  id: string,
  patch: {
    title?: string;
    durationSeconds?: number;
    settings?: Partial<StudioSettings>;
    characterVoices?: CharacterVoiceAssignment[];
    segmentEdits?: Array<{
      id: string;
      burmeseText?: string;
      voiceId?: string;
      characterLabel?: string;
      timelineStartSeconds?: number;
      timelineEndSeconds?: number;
    }>;
    deleteSegmentIds?: string[];
    subtitleCues?: Array<Partial<SubtitleCueItem> & {startSeconds: number; endSeconds: number; text: string}>;
  },
): Promise<RecapProject> {
  const res = await fetch(resolveApiUrl(`/api/projects/${encodeURIComponent(id)}`), {
    method: 'PATCH',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(patch),
  });
  const data = await parseJson<{project: RecapProject}>(res);
  return data.project;
}

export async function redubSegmentApi(
  id: string,
  segmentId: string,
  patch?: {
    burmeseText?: string;
    voiceId?: string;
    timelineStartSeconds?: number;
    timelineEndSeconds?: number;
  },
): Promise<RecapProject> {
  const res = await fetch(
    resolveApiUrl(
      `/api/projects/${encodeURIComponent(id)}/segments/${encodeURIComponent(segmentId)}/redub`,
    ),
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(patch ?? {}),
    },
  );
  const data = await parseJson<{project: RecapProject}>(res);
  return data.project;
}

export async function fetchProjectById(id: string): Promise<RecapProject> {
  const res = await fetch(resolveApiUrl(`/api/projects/${encodeURIComponent(id)}`));
  const data = await parseJson<{project: RecapProject}>(res);
  return data.project;
}

export async function fetchPreparationChecks(
  projectId?: string | null,
): Promise<PreparationReport> {
  const endpoint = projectId
    ? `/api/projects/${encodeURIComponent(projectId)}/prepare`
    : '/api/system/prepare';
  const res = await fetch(resolveApiUrl(endpoint));
  return parseJson<PreparationReport>(res);
}

export async function fetchSubtitlesText(id: string): Promise<string> {
  const res = await fetch(
    resolveApiUrl(`/api/projects/${encodeURIComponent(id)}/subtitles`),
  );
  if (!res.ok) {
    throw new Error('စာတန်းထိုးဖိုင်ကို ဖွင့်၍မရပါ။');
  }
  return res.text();
}

export async function startProjectRecapApi(
  id: string,
  settings: StudioSettings,
): Promise<{project: RecapProject}> {
  const res = await fetch(
    resolveApiUrl(`/api/projects/${encodeURIComponent(id)}/start`),
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({settings}),
    },
  );
  return parseJson<{project: RecapProject}>(res);
}

export async function extractProjectAudioApi(
  id: string,
): Promise<{project: RecapProject}> {
  const res = await fetch(
    resolveApiUrl(`/api/projects/${encodeURIComponent(id)}/extract-audio`),
    {
      method: 'POST',
    },
  );
  return parseJson<{project: RecapProject}>(res);
}

export async function regenerateVoiceoverApi(
  id: string,
  settings?: StudioSettings,
): Promise<{project: RecapProject}> {
  const res = await fetch(
    resolveApiUrl(`/api/projects/${encodeURIComponent(id)}/regenerate-voiceover`),
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(settings ? {settings} : {}),
    },
  );
  return parseJson<{project: RecapProject}>(res);
}

export async function renderProjectApi(
  id: string,
  settings?: StudioSettings,
): Promise<{project: RecapProject}> {
  const res = await fetch(
    resolveApiUrl(`/api/projects/${encodeURIComponent(id)}/render`),
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(settings ? {settings} : {}),
    },
  );
  return parseJson<{project: RecapProject}>(res);
}

export function buildFinalMp4DownloadName(projectTitle: string): string {
  const slug =
    projectTitle
      .normalize('NFKD')
      .replace(/[^\x20-\x7E]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Project';
  return `NT_Recap_${slug}.mp4`;
}

export interface DownloadResultInfo {
  filename: string;
  bytes: number;
  saveLocationText: string;
}

export async function verifyAndDownloadFinalMp4(
  downloadUrl: string,
  suggestedFilename: string,
  options: {
    onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void;
  } = {},
): Promise<DownloadResultInfo> {
  const resolvedUrl = resolveApiUrl(downloadUrl);
  const response = await fetch(resolvedUrl, {method: 'GET'});

  if (!response.ok) {
    let errorMessage = `ဒေါင်းလုဒ် မအောင်မြင်ပါ (HTTP ${response.status})။`;
    try {
      const text = await response.text();
      const parsed = JSON.parse(text) as {error?: string};
      if (parsed.error) {
        errorMessage = parsed.error;
      }
    } catch {
      // Keep HTTP status error message
    }
    throw new Error(errorMessage);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('video/mp4')) {
    throw new Error(
      `ဒေါင်းလုဒ်ဖိုင် အမျိုးအစား မမှန်ကန်ပါ (${contentType || 'unknown'})။ video/mp4 ဖြစ်ရန် လိုအပ်ပါသည်။`,
    );
  }

  const totalBytesHeader = Number(response.headers.get('content-length') ?? '0');
  const totalBytes = Number.isFinite(totalBytesHeader) && totalBytesHeader > 0
    ? totalBytesHeader
    : 0;

  let blob: Blob;
  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let loadedBytes = 0;

    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      if (value) {
        const copy = new Uint8Array(value.byteLength);
        copy.set(value);
        chunks.push(copy);
        loadedBytes += value.byteLength;
        if (options.onProgress) {
          const pct =
            totalBytes > 0
              ? Math.min(99, Math.round((loadedBytes / totalBytes) * 100))
              : 50;
          options.onProgress(pct, loadedBytes, totalBytes);
        }
      }
    }

    blob = new Blob(chunks, {type: 'video/mp4'});
  } else {
    blob = await response.blob();
  }

  if (blob.size <= 0) {
    throw new Error('ဒေါင်းလုဒ်ဖိုင် အရွယ်အစား 0 bytes ဖြစ်နေပါသည်။');
  }

  options.onProgress?.(100, blob.size, blob.size);

  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = suggestedFilename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 30000);
  }

  return {
    filename: suggestedFilename,
    bytes: blob.size,
    saveLocationText: `Downloads/${suggestedFilename} (ဖိုင်အမည်တူ ရှိနှင့်ပြီးဖြစ်ပါက မဖျက်ဘဲ အလိုအလျောက် အမည်ခွဲ သိမ်းဆည်းပါမည်)`,
  };
}

export async function deleteProjectApi(id: string): Promise<void> {
  const res = await fetch(resolveApiUrl(`/api/projects/${encodeURIComponent(id)}`), {
    method: 'DELETE',
  });
  await parseJson<{ok: boolean}>(res);
}

export async function fetchSettingsStatus(): Promise<SettingsStatusResponse> {
  const res = await fetch(resolveApiUrl('/api/settings/status'));
  return parseJson<SettingsStatusResponse>(res);
}

export async function saveSettingsKeys(payload: {
  groqApiKey?: string;
  assemblyAiApiKey?: string;
  hfToken?: string;
  clearGroq?: boolean;
  clearAssemblyAi?: boolean;
  clearHfToken?: boolean;
  defaultVoiceId?: string;
  groqModel?: string;
  naraEndpoint?: string;
}): Promise<SettingsStatusResponse> {
  const res = await fetch(resolveApiUrl('/api/settings/keys'), {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return parseJson<SettingsStatusResponse>(res);
}

export async function testProviderConnection(
  service: 'groq' | 'assemblyai' | 'nara',
): Promise<{ok: boolean; connectionState?: 'CONNECTED' | 'NOT CONNECTED'; message: string}> {
  const res = await fetch(resolveApiUrl('/api/settings/test-connection'), {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({service}),
  });
  return parseJson<{
    ok: boolean;
    connectionState?: 'CONNECTED' | 'NOT CONNECTED';
    message: string;
  }>(res);
}

export async function testNaraVoice(
  voiceId: string,
): Promise<{
  ok: boolean;
  engine: string;
  voice: NaraVoiceOption;
  audioBase64?: string;
  durationSeconds?: number;
  message: string;
}> {
  const res = await fetch(resolveApiUrl('/api/tts/test'), {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({voiceId}),
  });
  return (await res.json()) as {
    ok: boolean;
    engine: string;
    voice: NaraVoiceOption;
    audioBase64?: string;
    durationSeconds?: number;
    message: string;
  };
}
