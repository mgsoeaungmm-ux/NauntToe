import crypto from 'node:crypto';
import {
  DEFAULT_GROQ_MODEL,
  getGroqApiKey,
  getGroqKeyStatus,
  getPreferences,
} from '../storage/secretStorage.ts';
import type {
  CharacterVoiceAssignment,
  MaskedKeyStatus,
  ProjectTranscript,
  RecapSegment,
  StoryAnalysis,
  StoryCharacter,
} from '../types.ts';
import {NARA_MINI_VOICES, isVerifiedNaraVoice} from './ttsService.ts';

export interface GroqServiceInfo {
  provider: 'Groq';
  keyStatus: MaskedKeyStatus;
  selectedModel: string;
  availableModels: string[];
  targetLanguage: 'Myanmar';
  pipelineReadyInPart1: false;
  costNote: string;
}

export interface PlannedStorySegment {
  sceneType: 'dialogue';
  sourceStartSeconds: number;
  sourceEndSeconds: number;
  originalTranscript: string;
  speakerId: string;
  characterLabel: string;
  speakingTone: string;
  voiceId: string;
  storyBeat: string;
  isNonDialogueScene: false;
}

const PREFERRED_GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'openai/gpt-oss-120b',
  'qwen/qwen3-32b',
  'moonshotai/kimi-k2-instruct',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-20b',
  'llama3-70b-8192',
  'llama3-8b-8192',
  'gemma2-9b-it',
  'mixtral-8x7b-32768',
  'deepseek-r1-distill-llama-70b',
];

function isNonChatGroqModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return (
    lower.includes('whisper') ||
    lower.includes('tts') ||
    lower.includes('guard') ||
    lower.includes('safeguard') ||
    lower.includes('playai') ||
    lower.includes('embed') ||
    lower.includes('orpheus')
  );
}

export function getGroqServiceInfo(): GroqServiceInfo {
  const prefs = getPreferences();
  return {
    provider: 'Groq',
    keyStatus: getGroqKeyStatus(),
    selectedModel: prefs.groqModel || DEFAULT_GROQ_MODEL,
    availableModels: PREFERRED_GROQ_MODELS,
    targetLanguage: 'Myanmar',
    pipelineReadyInPart1: false,
    costNote:
      'ကိုယ်ပိုင် API ကီး အသုံးပြုရန်။ Default မော်ဒယ်မှာ llama-3.3-70b-versatile ဖြစ်ပြီး ဆက်တင်မှတစ်ဆင့် မော်ဒယ် ပြောင်းလဲနိုင်ပါသည်။',
  };
}

export async function testGroqConnection(): Promise<{
  ok: boolean;
  message: string;
  modelCount?: number;
}> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    return {
      ok: false,
      message: 'Groq API ကီး ထည့်သွင်းထားခြင်း မရှိသေးပါ။',
    };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const response = await fetch('https://api.groq.com/openai/v1/models', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (response.ok) {
      const payload = (await response.json()) as {data?: unknown[]};
      const count = Array.isArray(payload.data) ? payload.data.length : undefined;
      return {
        ok: true,
        message:
          typeof count === 'number'
            ? `Groq API နှင့် ချိတ်ဆက်မှု အောင်မြင်ပါသည် (မော်ဒယ် ${count} ခု အသုံးပြုနိုင်သည်)။`
            : 'Groq API နှင့် ချိတ်ဆက်မှု အောင်မြင်ပါသည်။',
        modelCount: count,
      };
    }
    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        message: 'Groq API ကီး မှားယွင်းနေပါသည် သို့မဟုတ် ခွင့်ပြုချက် မရှိပါ။',
      };
    }
    if (response.status === 429) {
      return {
        ok: false,
        message: 'Groq အခမဲ့အသုံးပြုခွင့် ကန့်သတ်ချက် ကျော်လွန်နေပါသည်။',
      };
    }
    return {
      ok: false,
      message: `Groq မှ HTTP ${response.status} အမှား ပြန်လာပါသည်။`,
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? `ချိတ်ဆက်မှု မအောင်မြင်ပါ: ${error.message}`
          : 'Groq API သို့ ချိတ်ဆက်၍မရပါ။',
    };
  }
}

async function selectAvailableGroqModels(apiKey: string): Promise<string[]> {
  const preferred = getPreferences().groqModel || DEFAULT_GROQ_MODEL;
  const candidateOrder = [
    preferred,
    ...PREFERRED_GROQ_MODELS.filter((m) => m !== preferred),
  ];

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: {Authorization: `Bearer ${apiKey}`},
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) {
      return candidateOrder;
    }
    const payload = (await res.json()) as {data?: Array<{id?: string}>};
    const allIds = (payload.data ?? [])
      .map((m) => m.id)
      .filter((id): id is string => Boolean(id));
    const availableChatIds = allIds.filter((id) => !isNonChatGroqModel(id));
    const availableSet = new Set(availableChatIds);

    const ordered: string[] = [];
    for (const candidate of candidateOrder) {
      if (availableSet.has(candidate)) {
        ordered.push(candidate);
      }
    }
    for (const id of availableChatIds) {
      if (!ordered.includes(id)) {
        ordered.push(id);
      }
    }
    if (ordered.length > 0) {
      return ordered;
    }
  } catch {
    // fallback to configured model order
  }
  return candidateOrder;
}

function extractJsonObject(rawContent: string): unknown {
  const withoutThink = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fencedMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : withoutThink;
  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Groq returned invalid JSON while formatting dialogue segments.');
  }
}

async function callGroqJson(
  apiKey: string,
  candidateModels: string[],
  systemPrompt: string,
  userPrompt: string,
): Promise<unknown> {
  let lastError: Error | null = null;

  for (const model of candidateModels.slice(0, 4)) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    let response: Response;
    try {
      response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          temperature: 0.25,
          response_format: {type: 'json_object'},
          messages: [
            {role: 'system', content: systemPrompt},
            {role: 'user', content: userPrompt},
          ],
        }),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timeout);
      if (err instanceof Error && err.name === 'AbortError') {
        lastError = new Error(`Groq မော်ဒယ် (${model}) ချိတ်ဆက်မှု အချိန်ကုန်သွားပါသည်။`);
        continue;
      }
      throw err;
    }
    clearTimeout(timeout);

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error('Groq API ကီး မှားယွင်းနေပါသည် သို့မဟုတ် ခွင့်ပြုချက် မရှိပါ။');
      }
      if (response.status === 429 || response.status === 402) {
        throw new Error('Groq အခမဲ့အသုံးပြုခွင့် ကန့်သတ်ချက် ကျော်လွန်နေသဖြင့် ရပ်တန့်လိုက်ပါသည်။');
      }
      const errText = await response.text();
      if (response.status === 404 || response.status === 400) {
        lastError = new Error(`Groq တောင်းဆိုမှု မအောင်မြင်ပါ (${response.status}) ${model}: ${errText}`);
        continue;
      }
      throw new Error(`Groq တောင်းဆိုမှု မအောင်မြင်ပါ (${response.status}): ${errText}`);
    }

    const data = (await response.json()) as {
      choices?: Array<{message?: {content?: string}}>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      lastError = new Error(`Groq model ${model} returned an empty response.`);
      continue;
    }

    return extractJsonObject(content);
  }

  throw lastError ?? new Error('Groq စကားပြောမော်ဒယ် ချိတ်ဆက်၍မရပါ။');
}

const NON_DIALOGUE_MARKER_RE =
  /^(?:[\[(<♪♫].*[\])>♪♫]|(?:music|applause|laughter|cheering|groans|sighs|footsteps|gunshot|explosion|sfx|background\s+music|instrumental|silence|noise|static)[\s.!]*)$/iu;

function isObviousNonDialogueText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) {
    return true;
  }
  if (NON_DIALOGUE_MARKER_RE.test(trimmed)) {
    return true;
  }
  const stripped = trimmed.replace(/[\[(<][^\])>]{1,40}[\])>]/g, '').trim();
  if (stripped.length === 0) {
    return true;
  }
  // Single punctuation-only fragments carry no real character dialogue
  return !/[\p{L}\p{N}]/u.test(stripped);
}

function chooseDefaultCharacterVoice(
  gender: 'Female' | 'Male' | 'Unknown',
  speakerIndex: number,
  fallbackVoiceId: string,
  usedVoices: Set<string>,
): string {
  const femalePool = ['shoon', 'thazin'];
  const malePool = ['ko-banyar', 'htet-myat'];
  const neutralPool = NARA_MINI_VOICES.map((v) => v.id);

  let pool: string[];
  if (gender === 'Female') {
    pool = [...femalePool, ...neutralPool];
  } else if (gender === 'Male') {
    pool = [...malePool, ...neutralPool];
  } else if (isVerifiedNaraVoice(fallbackVoiceId)) {
    pool = [fallbackVoiceId, ...neutralPool.filter((id) => id !== fallbackVoiceId)];
  } else {
    pool = neutralPool;
  }

  // Prefer assigning a distinct voice per speaker first so two characters are distinguishable
  const unused = pool.find((id) => !usedVoices.has(id));
  if (unused) {
    usedVoices.add(unused);
    return unused;
  }

  return pool[speakerIndex % pool.length] ?? NARA_MINI_VOICES[0].id;
}

export async function understandMovieStoryWithGroq(params: {
  transcript: ProjectTranscript;
  durationSeconds: number;
  defaultVoiceId?: string;
}): Promise<{
  storySummary: string;
  storyAnalysis: StoryAnalysis;
  characterVoices: CharacterVoiceAssignment[];
  plannedSegments: PlannedStorySegment[];
  excludedNonDialogueCount: number;
}> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    throw new Error(
      'Groq API ကီး မရှိသေးပါ။ ဆက်တင်စာမျက်နှာတွင် API ကီး ထည့်သွင်းပါ။',
    );
  }

  const utterances = [...params.transcript.utterances].sort(
    (a, b) => a.startSeconds - b.startSeconds,
  );
  if (utterances.length === 0) {
    throw new Error('အချိန်မှတ်တမ်းပါ စကားပြောစာသား မရှိဘဲ ဇာတ်ကောင် Dialogue များကို ခွဲခြား၍မရပါ။');
  }

  const models = await selectAvailableGroqModels(apiKey);
  const indexedUtterances = utterances.map((u, idx) => ({
    utteranceIndex: idx,
    startSeconds: u.startSeconds,
    endSeconds: u.endSeconds,
    durationSeconds: Math.round(Math.max(0, u.endSeconds - u.startSeconds) * 1000) / 1000,
    speakerId: u.speakerId || 'A',
    text: u.text,
  }));

  const systemPrompt = [
    'You are an expert film dialogue analyst preparing character-accurate Burmese voice dubbing (NOT storytelling narration).',
    'Inspect the AssemblyAI speaker-diarized utterances in strict chronological order.',
    'STRICT RULES (DIALOGUE ONLY — NO NARRATION):',
    '1. Identify each distinct speaking character grounded strictly in speakerId and dialogue context.',
    '2. Mark keep=true ONLY for genuine spoken character dialogue (conversations, questions/answers, arguments, emotional remarks, reactions).',
    '3. Mark keep=false for background music lyrics/tags, sound effects, ambient noise, non-speech sounds, or pure gibberish.',
    '4. NEVER invent new dialogue, inner thoughts, off-screen narrator descriptions, or action-scene narration. Silent gaps stay silent.',
    '5. NEVER merge or mix different speakers together.',
    '6. Infer each character\'s label (in Burmese/short name if known from dialogue, else "ဇာတ်ကောင် A" etc.), role, likely gender ("Female" | "Male" | "Unknown"), relationship to other speakers (e.g. "ချစ်သူ", "မိသားစု", "သူငယ်ချင်း", "ရန်သူ/ပြိုင်ဘက်", "လုပ်ဖော်ကိုင်ဖက်"), and speaking tone for each utterance (e.g. "နွေးထွေးရင်းနှီး", "စိတ်ဆိုးတင်းမာ", "စိုးရိမ်တကြီး", "ပျော်ရွှင်", "သာမန်").',
    'Output strict JSON:',
    '{',
    '  "storySummary": string (concise Burmese summary of the dialogue context),',
    '  "sceneConnections": string (brief relationship & conversational flow in Burmese),',
    '  "characters": Array<{ "speakerId": string, "label": string, "role": string, "gender": "Female" | "Male" | "Unknown", "relationship": string }>,',
    '  "utteranceDecisions": Array<{ "utteranceIndex": number, "keep": boolean, "speakingTone": string, "dialogueContext": string }>',
    '}',
  ].join('\n');

  const userPrompt = JSON.stringify({
    videoDurationSeconds: params.durationSeconds,
    languageDetected: params.transcript.languageCode,
    utterances: indexedUtterances,
  });

  const parsed = (await callGroqJson(apiKey, models, systemPrompt, userPrompt)) as {
    storySummary?: string;
    sceneConnections?: string;
    characters?: Array<{
      speakerId?: string | null;
      label?: string;
      role?: string;
      gender?: string;
      relationship?: string;
    }>;
    utteranceDecisions?: Array<{
      utteranceIndex?: number;
      keep?: boolean;
      speakingTone?: string;
      dialogueContext?: string;
    }>;
  };

  const decisionMap = new Map<number, {keep: boolean; tone: string; context: string}>();
  for (const item of parsed.utteranceDecisions ?? []) {
    const idx = Number(item.utteranceIndex ?? -1);
    if (Number.isInteger(idx) && idx >= 0 && idx < utterances.length) {
      decisionMap.set(idx, {
        keep: item.keep !== false,
        tone: String(item.speakingTone ?? '').trim() || 'သာမန်စကားပြော',
        context: String(item.dialogueContext ?? '').trim(),
      });
    }
  }

  // Build canonical character registry per speakerId
  const rawCharBySpeaker = new Map<
    string,
    {label: string; role: string; gender: 'Female' | 'Male' | 'Unknown'; relationship?: string}
  >();
  for (const c of parsed.characters ?? []) {
    const spk = String(c.speakerId ?? '').trim() || 'A';
    const rawGender = String(c.gender ?? '').toLowerCase();
    const gender: 'Female' | 'Male' | 'Unknown' = rawGender.includes('female')
      ? 'Female'
      : rawGender.includes('male')
        ? 'Male'
        : 'Unknown';
    rawCharBySpeaker.set(spk, {
      label: String(c.label || `ဇာတ်ကောင် ${spk}`).trim(),
      role: String(c.role || 'ဇာတ်ကောင်').trim(),
      gender,
      relationship: c.relationship ? String(c.relationship).trim() : undefined,
    });
  }

  // Collect speakers that actually appear in kept utterances
  let excludedNonDialogueCount = 0;
  const filteredUtterances: Array<{
    speakerId: string;
    startSeconds: number;
    endSeconds: number;
    text: string;
    tone: string;
    context: string;
  }> = [];

  for (let idx = 0; idx < utterances.length; idx++) {
    const u = utterances[idx];
    if (isObviousNonDialogueText(u.text)) {
      excludedNonDialogueCount++;
      continue;
    }
    const decision = decisionMap.get(idx);
    if (decision && !decision.keep) {
      excludedNonDialogueCount++;
      continue;
    }

    const spk = (u.speakerId || 'A').trim();
    filteredUtterances.push({
      speakerId: spk,
      startSeconds: u.startSeconds,
      endSeconds: u.endSeconds,
      text: u.text.trim(),
      tone: decision?.tone || 'သာမန်စကားပြော',
      context: decision?.context || u.text.trim(),
    });
  }

  if (filteredUtterances.length === 0) {
    throw new Error(
      'စကားပြောစစ်ထုတ်ပြီးနောက် ဇာတ်ကောင်များ၏ တကယ့် Dialogue စကားပြော မတွေ့ရှိပါ (တေးဂီတ/SFX သာ ဖြစ်နိုင်ပါသည်)။',
    );
  }

  // Assign a consistent Nara Mini v1 voice to each character/speakerId
  const fallbackVoice =
    params.defaultVoiceId && isVerifiedNaraVoice(params.defaultVoiceId)
      ? params.defaultVoiceId
      : NARA_MINI_VOICES[0].id;
  const usedVoices = new Set<string>();
  const speakerCountMap = new Map<string, number>();
  for (const u of filteredUtterances) {
    speakerCountMap.set(u.speakerId, (speakerCountMap.get(u.speakerId) ?? 0) + 1);
  }

  const orderedSpeakers = Array.from(speakerCountMap.keys());
  const characterVoices: CharacterVoiceAssignment[] = orderedSpeakers.map((spk, sIdx) => {
    const meta = rawCharBySpeaker.get(spk) ?? {
      label: `ဇာတ်ကောင် ${spk}`,
      role: 'ဇာတ်ကောင်',
      gender: 'Unknown' as const,
    };
    const voiceId = chooseDefaultCharacterVoice(
      meta.gender,
      sIdx,
      fallbackVoice,
      usedVoices,
    );
    return {
      speakerId: spk,
      characterLabel: meta.label,
      role: meta.role,
      gender: meta.gender,
      relationship: meta.relationship,
      voiceId,
      utteranceCount: speakerCountMap.get(spk) ?? 1,
    };
  });
  const voiceAssignmentMap = new Map(characterVoices.map((cv) => [cv.speakerId, cv]));

  // Merge strictly contiguous same-speaker phrases separated by brief micro-pauses (<0.42s),
  // NEVER merging two different characters together!
  const plannedSegments: PlannedStorySegment[] = [];
  for (const u of filteredUtterances) {
    const prev = plannedSegments[plannedSegments.length - 1];
    const gap = prev ? u.startSeconds - prev.sourceEndSeconds : Infinity;
    const sameSpeaker = Boolean(prev) && prev.speakerId === u.speakerId;
    const combinedDuration = prev ? u.endSeconds - prev.sourceStartSeconds : Infinity;

    const charMeta = voiceAssignmentMap.get(u.speakerId)!;
    if (prev && sameSpeaker && gap >= -0.05 && gap < 0.42 && combinedDuration <= 18) {
      prev.sourceEndSeconds = Math.max(prev.sourceEndSeconds, u.endSeconds);
      prev.originalTranscript = `${prev.originalTranscript} ${u.text}`.trim();
      prev.storyBeat = `${prev.storyBeat} ${u.context}`.trim();
    } else {
      plannedSegments.push({
        sceneType: 'dialogue',
        sourceStartSeconds: u.startSeconds,
        sourceEndSeconds: u.endSeconds,
        originalTranscript: u.text,
        speakerId: u.speakerId,
        characterLabel: charMeta.characterLabel,
        speakingTone: u.tone,
        voiceId: charMeta.voiceId,
        storyBeat: u.context,
        isNonDialogueScene: false,
      });
    }
  }

  const characters: StoryCharacter[] = characterVoices.map((cv) => ({
    speakerId: cv.speakerId,
    label: cv.characterLabel,
    role: cv.role,
    gender: cv.gender,
    relationship: cv.relationship,
  }));

  const storySummary =
    String(parsed.storySummary ?? '').trim() ||
    `ဇာတ်ကောင် ${characters.length} ဦး၏ တကယ့်ပြောစကား Dialogue ${plannedSegments.length} ခုကို ခွဲခြားပြီးပါပြီ။`;

  const storyAnalysis: StoryAnalysis = {
    summary: storySummary,
    characters,
    importantDialogueCount: plannedSegments.length,
    importantActionCount: 0,
    sceneConnections:
      String(parsed.sceneConnections ?? '').trim() ||
      'ဇာတ်ကောင်တစ်ဦးချင်းစီ၏ စကားပြောအစဉ်အတိုင်း Dubbing လုပ်ရန် ချိတ်ဆက်ထားပါသည်။',
  };

  return {
    storySummary,
    storyAnalysis,
    characterVoices,
    plannedSegments,
    excludedNonDialogueCount,
  };
}

function cleanMyanmarOutput(raw: string): string {
  // Remove speaker prefixes like "Speaker A:", "ဇာတ်ကောင် A:", stray markdown, or ASCII punctuation
  return raw
    .replace(/^(?:Speaker\s+[A-Z0-9]+|Character\s+[A-Z0-9]+|[A-Z]|ဇာတ်ကောင်\s*[A-Z0-9က-အ]*)\s*:\s*/gim, '')
    .replace(/Speaker\s+[A-Z0-9]+\s*:\s*/gi, '')
    .replace(/[*_`#]/g, '')
    .replace(/[!?]+/g, '။')
    .replace(/။+/g, '။')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function generateBurmeseRecapSegments(params: {
  storySummary: string;
  characterVoices?: CharacterVoiceAssignment[];
  plannedSegments: PlannedStorySegment[];
}): Promise<RecapSegment[]> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    throw new Error('Groq API ကီး မရှိသေးပါ။');
  }

  const models = await selectAvailableGroqModels(apiKey);
  const charMetaMap = new Map((params.characterVoices ?? []).map((c) => [c.speakerId, c]));

  const systemPrompt = [
    'You are an expert Burmese film dialogue dubbing writer (NOT a movie recap narrator).',
    'Translate ONLY each character\'s actual spoken line into natural, authentic everyday spoken Myanmar Burmese suitable for direct voice dubbing.',
    'MANDATORY DUBBING TRANSLATION RULES:',
    '1. DIRECT 1ST/2ND-PERSON SPEECH ONLY: Speak directly AS the character! NEVER use 3rd-person narrator framing (NO "သူက ပြောလိုက်တယ်", NO "မင်းသားက...", NO scene commentary).',
    '2. NATURAL EVERYDAY BURMESE: Use authentic daily conversational Burmese — NOT stiff Google Translate, NOT literary/bookish grammar (NO သည်/၏/၌/၍/မည်ဖြစ်သည်).',
    '3. RELATIONSHIP, AGE & EMOTION: Adapt pronouns and register naturally for lovers (ကိုယ်/မောင်/နင်/မင်း/ချစ်), family, close friends (ငါ/မင်း/ဟေ့ကောင်/ကွာ), or rivals/enemies based on speaker metadata & speakingTone.',
    '4. NATURAL PARTICLES: Use appropriate spoken particles naturally where they fit — e.g. "ပါ", "နော်", "လေ", "ပေါ့", "လား", "လဲ", "ကွာ", "ဟေ့" — without over-politeness or artificial stiffness.',
    '5. STRICT MEANING PRESERVATION: Preserve the exact meaning, emotion, and intent of originalLine. NEVER invent extra facts, NEVER add ideas not spoken in originalLine, NEVER omit core meaning.',
    '6. TIMING FIT: Keep spoken length natural so it comfortably fits inside availableSeconds (~3.2 to 3.8 Burmese syllables per second).',
    '7. OUTPUT FORMAT: Pure Myanmar Unicode script (phonetically transliterate foreign names/terms in Myanmar Unicode so Myanmar TTS pronounces them cleanly) with Burmese punctuation (၊ ။). NEVER include character names, "Speaker A:", brackets, or English text.',
    '8. Output strict JSON: { "segments": Array<{ "segmentIndex": number, "burmeseText": string }> }.',
  ].join('\n');

  const userPrompt = JSON.stringify({
    dialogueContextSummary: params.storySummary,
    characters: params.characterVoices ?? [],
    dialogues: params.plannedSegments.map((seg, idx) => {
      const charInfo = charMetaMap.get(seg.speakerId);
      return {
        segmentIndex: idx,
        characterLabel: seg.characterLabel,
        characterRole: charInfo?.role,
        characterGender: charInfo?.gender,
        relationship: charInfo?.relationship,
        speakingTone: seg.speakingTone,
        availableSeconds:
          Math.round(Math.max(0.4, seg.sourceEndSeconds - seg.sourceStartSeconds) * 1000) / 1000,
        originalLine: seg.originalTranscript,
        prevCharacter: idx > 0 ? params.plannedSegments[idx - 1].characterLabel : null,
        prevLine: idx > 0 ? params.plannedSegments[idx - 1].originalTranscript : null,
        nextLine:
          idx < params.plannedSegments.length - 1
            ? params.plannedSegments[idx + 1].originalTranscript
            : null,
      };
    }),
  });

  const parsed = (await callGroqJson(apiKey, models, systemPrompt, userPrompt)) as {
    segments?: Array<{segmentIndex?: number; burmeseText?: string}>;
  };

  const mapByIdx = new Map<number, string>();
  for (const item of parsed.segments ?? []) {
    if (typeof item.segmentIndex === 'number' && typeof item.burmeseText === 'string') {
      const cleaned = cleanMyanmarOutput(item.burmeseText);
      if (cleaned) {
        mapByIdx.set(item.segmentIndex, cleaned);
      }
    }
  }

  return params.plannedSegments.map((seg, idx) => {
    const burmeseText = mapByIdx.get(idx);
    if (!burmeseText) {
      throw new Error(`Groq မှ Dialogue အပိုင်း ${idx + 1} အတွက် မြန်မာဘာသာပြန် ပြန်မရရှိပါ။`);
    }
    const originalDurationSeconds =
      Math.round(Math.max(0, seg.sourceEndSeconds - seg.sourceStartSeconds) * 1000) / 1000;
    return {
      id: crypto.randomUUID(),
      index: idx,
      sceneType: 'dialogue',
      sourceStartSeconds: seg.sourceStartSeconds,
      sourceEndSeconds: seg.sourceEndSeconds,
      originalDurationSeconds,
      timelineStartSeconds: seg.sourceStartSeconds,
      timelineEndSeconds: seg.sourceEndSeconds,
      originalTranscript: seg.originalTranscript,
      burmeseText,
      speakerId: seg.speakerId,
      characterLabel: seg.characterLabel,
      speakingTone: seg.speakingTone,
      voiceId: seg.voiceId,
      audioDurationSeconds: 0,
      audioFilePath: null,
      audioUrl: null,
      timingConflict: false,
      timingNote: null,
      isNonDialogueScene: false,
      compressionRatioApplied: null,
      rewriteAttempts: 0,
    };
  });
}

export async function condenseBurmeseSegmentWithGroq(params: {
  originalTranscript: string;
  currentBurmeseText: string;
  targetMaxSeconds: number;
  currentDurationSeconds: number;
  attempt?: number;
}): Promise<string> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    throw new Error('Groq API ကီး မရှိသေးပါ။');
  }
  const models = await selectAvailableGroqModels(apiKey);

  const systemPrompt = [
    'Shorten this spoken Burmese movie character dialogue dub naturally so it fits within targetMaxSeconds when spoken aloud.',
    'Rules:',
    '1. Keep 1st/2nd-person direct spoken character tone and the exact meaning/emotion of originalLine (do NOT turn into 3rd-person narrator recap).',
    '2. Trim only redundant filler words while preserving natural everyday spoken Burmese.',
    '3. Never add new meaning or use formal/literary style (သည်/၏/၌). Never include speaker labels.',
    '4. Use ONLY Myanmar Unicode script (transliterate foreign names phonetically in Myanmar script).',
    '5. Output strict JSON: { "burmeseText": string }.',
  ].join('\n');

  const userPrompt = JSON.stringify({
    originalLine: params.originalTranscript,
    currentBurmeseText: params.currentBurmeseText,
    currentDurationSeconds: params.currentDurationSeconds,
    targetMaxSeconds: params.targetMaxSeconds,
    rewriteAttempt: params.attempt ?? 1,
  });

  const parsed = (await callGroqJson(apiKey, models, systemPrompt, userPrompt)) as {
    burmeseText?: string;
  };

  const cleaned = cleanMyanmarOutput(String(parsed.burmeseText ?? ''));
  return cleaned || params.currentBurmeseText;
}
