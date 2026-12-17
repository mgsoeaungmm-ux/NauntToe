import crypto from 'node:crypto';
import {
  DEFAULT_GROQ_MODEL,
  getGroqApiKey,
  getGroqKeyStatus,
  getPreferences,
} from '../storage/secretStorage.ts';
import type {
  MaskedKeyStatus,
  ProjectTranscript,
  RecapSegment,
  StoryAnalysis,
  StoryCharacter,
} from '../types.ts';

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
  sceneType: 'dialogue' | 'action';
  sourceStartSeconds: number;
  sourceEndSeconds: number;
  originalTranscript: string;
  speakerId: string | null;
  storyBeat: string;
  isNonDialogueScene: boolean;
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
    throw new Error('Groq returned invalid JSON while formatting recap segments.');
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
  /^(?:[\[(<♪♫].*[\])>♪♫]|(?:music|applause|laughter|cheering|groans|sighs|footsteps|gunshot|explosion|sfx|background\s+music|instrumental)[\s.!]*)$/iu;

function isObviousNonDialogueText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) {
    return true;
  }
  if (NON_DIALOGUE_MARKER_RE.test(trimmed)) {
    return true;
  }
  const stripped = trimmed.replace(/[\[(<][^\])>]{1,40}[\])>]/g, '').trim();
  return stripped.length === 0;
}

interface ActionGapWindow {
  gapIndex: number;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
}

function detectCandidateActionGaps(
  utterances: ProjectTranscript['utterances'],
  durationSeconds: number,
): ActionGapWindow[] {
  const gaps: ActionGapWindow[] = [];
  if (utterances.length === 0) return gaps;

  const sorted = [...utterances].sort((a, b) => a.startSeconds - b.startSeconds);
  const MIN_ACTION_GAP = 3.2;

  if (sorted[0].startSeconds >= MIN_ACTION_GAP) {
    gaps.push({
      gapIndex: gaps.length,
      startSeconds: 0,
      endSeconds: Math.round(sorted[0].startSeconds * 1000) / 1000,
      durationSeconds: Math.round(sorted[0].startSeconds * 1000) / 1000,
    });
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const gapStart = sorted[i].endSeconds;
    const gapEnd = sorted[i + 1].startSeconds;
    const gapDur = gapEnd - gapStart;
    if (gapDur >= MIN_ACTION_GAP) {
      gaps.push({
        gapIndex: gaps.length,
        startSeconds: Math.round(gapStart * 1000) / 1000,
        endSeconds: Math.round(gapEnd * 1000) / 1000,
        durationSeconds: Math.round(gapDur * 1000) / 1000,
      });
    }
  }

  const lastEnd = sorted[sorted.length - 1].endSeconds;
  if (durationSeconds > lastEnd + MIN_ACTION_GAP) {
    gaps.push({
      gapIndex: gaps.length,
      startSeconds: Math.round(lastEnd * 1000) / 1000,
      endSeconds: Math.round(durationSeconds * 1000) / 1000,
      durationSeconds: Math.round((durationSeconds - lastEnd) * 1000) / 1000,
    });
  }

  return gaps;
}

export async function understandMovieStoryWithGroq(params: {
  transcript: ProjectTranscript;
  durationSeconds: number;
}): Promise<{
  storySummary: string;
  storyAnalysis: StoryAnalysis;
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
    throw new Error('အချိန်မှတ်တမ်းပါ စကားပြောစာသား မရှိဘဲ ရုပ်ရှင်စကားပြောများကို ခွဲခြား၍မရပါ။');
  }

  const models = await selectAvailableGroqModels(apiKey);
  const indexedUtterances = utterances.map((u, idx) => ({
    utteranceIndex: idx,
    startSeconds: u.startSeconds,
    endSeconds: u.endSeconds,
    durationSeconds: Math.round(Math.max(0, u.endSeconds - u.startSeconds) * 1000) / 1000,
    speakerId: u.speakerId,
    text: u.text,
  }));

  const candidateGaps = detectCandidateActionGaps(utterances, params.durationSeconds);

  const systemPrompt = [
    'You are an expert Burmese movie recap story analyst.',
    'Analyze the AssemblyAI timestamped utterances and timeline action gaps in strict chronological order.',
    'Your goals:',
    '1. Identify the characters/speakers grounded strictly in the transcript (never invent fake events, fake character names, or fictional dialogue).',
    '2. Understand how scenes connect chronologically (storySummary & sceneConnections in natural Burmese).',
    '3. Prioritize important spoken character dialogues (isImportantDialogue=true) and trim only repetitive/redundant filler without distorting meaning.',
    '4. Inspect candidate action/silent gaps (gapIndex) ONLY where a significant gap (>= 3.2s) occurs between spoken lines and decide whether an action/transition beat is genuinely needed to connect the story (includeActionGapIndexes). Do NOT invent off-screen events.',
    '5. Keep original timestamps intact and strictly chronological.',
    'Output strict JSON:',
    '{',
    '  "storySummary": string (clear Burmese summary of what happens),',
    '  "sceneConnections": string (how scenes connect chronologically in Burmese),',
    '  "characters": Array<{ "speakerId": string | null, "label": string, "role": string }>,',
    '  "utteranceDecisions": Array<{ "utteranceIndex": number, "keep": boolean, "reason": string, "dialogueContext": string }>,',
    '  "importantActionGaps": Array<{ "gapIndex": number, "include": boolean, "contextCue": string }>',
    '}',
  ].join('\n');

  const userPrompt = JSON.stringify({
    videoDurationSeconds: params.durationSeconds,
    languageDetected: params.transcript.languageCode,
    utterances: indexedUtterances,
    candidateActionGaps: candidateGaps,
  });

  const parsed = (await callGroqJson(apiKey, models, systemPrompt, userPrompt)) as {
    storySummary?: string;
    sceneConnections?: string;
    characters?: Array<{speakerId?: string | null; label?: string; role?: string}>;
    utteranceDecisions?: Array<{
      utteranceIndex?: number;
      keep?: boolean;
      reason?: string;
      dialogueContext?: string;
    }>;
    importantActionGaps?: Array<{
      gapIndex?: number;
      include?: boolean;
      contextCue?: string;
    }>;
  };

  const decisionMap = new Map<number, {keep: boolean; context: string}>();
  for (const item of parsed.utteranceDecisions ?? []) {
    const idx = Number(item.utteranceIndex ?? -1);
    if (Number.isInteger(idx) && idx >= 0 && idx < utterances.length) {
      decisionMap.set(idx, {
        keep: item.keep !== false,
        context: String(item.dialogueContext ?? '').trim(),
      });
    }
  }

  let excludedNonDialogueCount = 0;
  const keptDialogues: PlannedStorySegment[] = [];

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

    const prev = keptDialogues[keptDialogues.length - 1];
    const gap = prev ? u.startSeconds - prev.sourceEndSeconds : Infinity;
    const sameSpeaker =
      Boolean(prev) &&
      prev.speakerId !== null &&
      u.speakerId !== null &&
      prev.speakerId === u.speakerId;
    const combinedDuration = prev ? u.endSeconds - prev.sourceStartSeconds : Infinity;

    if (prev && sameSpeaker && gap >= -0.05 && gap < 0.55 && combinedDuration <= 30) {
      prev.sourceEndSeconds = Math.max(prev.sourceEndSeconds, u.endSeconds);
      prev.originalTranscript = `${prev.originalTranscript} ${u.text}`.trim();
      prev.storyBeat = `${prev.storyBeat} ${decision?.context || u.text}`.trim();
    } else {
      keptDialogues.push({
        sceneType: 'dialogue',
        sourceStartSeconds: u.startSeconds,
        sourceEndSeconds: u.endSeconds,
        originalTranscript: u.text,
        speakerId: u.speakerId,
        storyBeat: decision?.context || u.text,
        isNonDialogueScene: false,
      });
    }
  }

  const includedActions: PlannedStorySegment[] = [];
  for (const act of parsed.importantActionGaps ?? []) {
    if (!act.include) continue;
    const gap = candidateGaps.find((g) => g.gapIndex === Number(act.gapIndex));
    const cue = String(act.contextCue ?? '').trim();
    if (!gap || !cue) continue;
    includedActions.push({
      sceneType: 'action',
      sourceStartSeconds: gap.startSeconds,
      sourceEndSeconds: gap.endSeconds,
      originalTranscript: `[Action Scene: ${gap.startSeconds.toFixed(1)}s - ${gap.endSeconds.toFixed(1)}s] ${cue}`,
      speakerId: null,
      storyBeat: cue,
      isNonDialogueScene: true,
    });
  }

  // Merge dialogues + grounded action scenes strictly in chronological order
  const plannedSegments = [...keptDialogues, ...includedActions].sort(
    (a, b) => a.sourceStartSeconds - b.sourceStartSeconds,
  );

  if (plannedSegments.length === 0) {
    throw new Error(
      'စကားပြောနှင့် ဇာတ်ဝင်ခန်းများကို စိစစ်ပြီးနောက် အသုံးပြုနိုင်သော Scene မကျန်ရှိတော့ပါ။',
    );
  }

  const characters: StoryCharacter[] = Array.isArray(parsed.characters)
    ? parsed.characters
        .filter((c) => c && (c.label || c.speakerId))
        .map((c) => ({
          speakerId: c.speakerId ? String(c.speakerId) : null,
          label: String(c.label || (c.speakerId ? `ဇာတ်ကောင် ${c.speakerId}` : 'ဇာတ်ကောင်')),
          role: String(c.role || 'ဇာတ်ကောင်'),
        }))
    : [];

  const storySummary =
    String(parsed.storySummary ?? '').trim() ||
    `စကားပြောအပိုင်း ${keptDialogues.length} ခုနှင့် အရေးကြီး Action ဇာတ်ဝင်ခန်း ${includedActions.length} ခုကို အစဉ်လိုက် ခွဲခြားပြီးပါပြီ။`;

  const storyAnalysis: StoryAnalysis = {
    summary: storySummary,
    characters,
    importantDialogueCount: keptDialogues.length,
    importantActionCount: includedActions.length,
    sceneConnections:
      String(parsed.sceneConnections ?? '').trim() ||
      'မူရင်းအချိန်မှတ်တမ်း အစဉ်အတိုင်း ဇာတ်လမ်းကို ချိတ်ဆက်ထားပါသည်။',
  };

  return {
    storySummary,
    storyAnalysis,
    plannedSegments,
    excludedNonDialogueCount,
  };
}

function cleanMyanmarOutput(raw: string): string {
  // Remove speaker prefixes like "Speaker A:", "A:", stray markdown, or ASCII punctuation
  return raw
    .replace(/^(?:Speaker\s+[A-Z0-9]+|[A-Z])\s*:\s*/gim, '')
    .replace(/Speaker\s+[A-Z0-9]+\s*:\s*/gi, '')
    .replace(/[*_`#]/g, '')
    .replace(/[!?]+/g, '။')
    .replace(/။+/g, '။')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function generateBurmeseRecapSegments(params: {
  storySummary: string;
  plannedSegments: PlannedStorySegment[];
}): Promise<RecapSegment[]> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    throw new Error('Groq API ကီး မရှိသေးပါ။');
  }

  const models = await selectAvailableGroqModels(apiKey);

  const systemPrompt = [
    'You are an experienced Burmese movie recap scriptwriter.',
    'Write natural, everyday spoken Myanmar Burmese recap lines in strict chronological order matching each scene segment.',
    'Strict writing rules:',
    '1. Use everyday spoken Burmese (နေ့စဉ်သုံး မြန်မာစကားပြောပုံစံ — e.g., တယ်/နေတယ်/လိုက်တယ်/လား/ပေါ့). NEVER use formal bookish/literary translation style (NO သည်/၏/၌/၍).',
    '2. For dialogue segments (sceneType="dialogue"): preserve each character\'s true meaning and speaking intent naturally without turning everything into dry robotic translation.',
    '3. For important action scenes (sceneType="action"): briefly describe the scene transition naturally in spoken Burmese using ONLY the grounded scene context without inventing unseen events.',
    '4. NEVER change chronological order.',
    '5. NEVER include Speaker A / Speaker B / character prefixes, headings, introductions, or extra commentary.',
    '6. Keep length natural so spoken Burmese fits comfortably inside availableSeconds (~3.2 to 3.8 syllables per second).',
    '7. Output ONLY Myanmar Unicode script (transliterate foreign names phonetically in Myanmar Unicode) and Burmese punctuation (၊ ။).',
    '8. Output strict JSON: { "segments": Array<{ "segmentIndex": number, "burmeseText": string }> }.',
  ].join('\n');

  const userPrompt = JSON.stringify({
    sceneContext: params.storySummary,
    scenes: params.plannedSegments.map((seg, idx) => ({
      segmentIndex: idx,
      sceneType: seg.sceneType,
      sourceStartSeconds: seg.sourceStartSeconds,
      sourceEndSeconds: seg.sourceEndSeconds,
      availableSeconds:
        Math.round(Math.max(0.4, seg.sourceEndSeconds - seg.sourceStartSeconds) * 1000) / 1000,
      originalContent: seg.originalTranscript,
      storyBeat: seg.storyBeat,
      prevLine: idx > 0 ? params.plannedSegments[idx - 1].originalTranscript : null,
      nextLine:
        idx < params.plannedSegments.length - 1
          ? params.plannedSegments[idx + 1].originalTranscript
          : null,
    })),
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
      throw new Error(`Groq မှ အပိုင်း ${idx + 1} အတွက် မြန်မာ Recap စာသား ပြန်မရရှိပါ။`);
    }
    const originalDurationSeconds =
      Math.round(Math.max(0, seg.sourceEndSeconds - seg.sourceStartSeconds) * 1000) / 1000;
    return {
      id: crypto.randomUUID(),
      index: idx,
      sceneType: seg.sceneType,
      sourceStartSeconds: seg.sourceStartSeconds,
      sourceEndSeconds: seg.sourceEndSeconds,
      originalDurationSeconds,
      timelineStartSeconds: seg.sourceStartSeconds,
      timelineEndSeconds: seg.sourceEndSeconds,
      originalTranscript: seg.originalTranscript,
      burmeseText,
      speakerId: seg.speakerId,
      audioDurationSeconds: 0,
      audioFilePath: null,
      audioUrl: null,
      timingConflict: false,
      timingNote: null,
      isNonDialogueScene: seg.isNonDialogueScene,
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
    'Rewrite this spoken Burmese movie recap line into shorter, punchier everyday conversational Myanmar Burmese so it fits inside targetMaxSeconds when spoken aloud.',
    'Rules:',
    '1. Keep the exact meaning and character intent of originalContent.',
    '2. Use natural everyday spoken Burmese (NOT literary/formal prose, NO speaker labels).',
    '3. Trim filler words so the spoken length drops noticeably below currentDurationSeconds.',
    '4. Use ONLY Myanmar Unicode script (transliterate foreign names phonetically).',
    '5. Output strict JSON: { "burmeseText": string }.',
  ].join('\n');

  const userPrompt = JSON.stringify({
    originalContent: params.originalTranscript,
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
