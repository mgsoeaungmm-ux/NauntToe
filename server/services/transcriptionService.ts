import crypto from 'node:crypto';
import fs from 'node:fs';
import {getAssemblyAiApiKey, getAssemblyAiKeyStatus} from '../storage/secretStorage.ts';
import type {
  MaskedKeyStatus,
  ProjectTranscript,
  TranscriptUtterance,
  TranscriptWord,
} from '../types.ts';

export interface TranscriptionServiceInfo {
  provider: 'AssemblyAI';
  keyStatus: MaskedKeyStatus;
  pipelineReadyInPart1: false;
  costNote: string;
}

interface AssemblyAiWordRaw {
  start: number;
  end: number;
  text: string;
  speaker?: string | null;
}

interface AssemblyAiUtteranceRaw {
  start: number;
  end: number;
  text: string;
  speaker?: string | null;
}

interface AssemblyAiTranscriptResponse {
  id: string;
  status: 'queued' | 'processing' | 'completed' | 'error';
  text?: string | null;
  language_code?: string | null;
  utterances?: AssemblyAiUtteranceRaw[] | null;
  words?: AssemblyAiWordRaw[] | null;
  error?: string | null;
}

export function getTranscriptionServiceInfo(): TranscriptionServiceInfo {
  return {
    provider: 'AssemblyAI',
    keyStatus: getAssemblyAiKeyStatus(),
    pipelineReadyInPart1: false,
    costNote:
      'ကိုယ်ပိုင် API ကီး အသုံးပြုရန်။ AssemblyAI တွင် အကောင့်သစ်များအတွက် အစမ်းသုံးခရက်ဒစ် အနည်းငယ်ပေးထားပြီး assemblyai.com တွင် စစ်ဆေးနိုင်ပါသည်။',
  };
}

export async function testAssemblyAiConnection(): Promise<{
  ok: boolean;
  message: string;
}> {
  const apiKey = getAssemblyAiApiKey();
  if (!apiKey) {
    return {
      ok: false,
      message: 'AssemblyAI API ကီး ထည့်သွင်းထားခြင်း မရှိသေးပါ။',
    };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const response = await fetch('https://api.assemblyai.com/v2/transcript?limit=1', {
      method: 'GET',
      headers: {
        Authorization: apiKey,
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (response.ok) {
      return {
        ok: true,
        message: 'AssemblyAI API နှင့် ချိတ်ဆက်မှု အောင်မြင်ပါသည်။',
      };
    }
    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        message: 'AssemblyAI API ကီး မှားယွင်းနေပါသည် သို့မဟုတ် ခွင့်ပြုချက် မရှိပါ။',
      };
    }
    if (response.status === 402 || response.status === 429) {
      return {
        ok: false,
        message: 'AssemblyAI အခမဲ့အသုံးပြုခွင့် သို့မဟုတ် ခရက်ဒစ် ကုန်ဆုံးနေပါသည်။',
      };
    }
    return {
      ok: false,
      message: `AssemblyAI မှ HTTP ${response.status} အမှား ပြန်လာပါသည်။`,
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? `ချိတ်ဆက်မှု မအောင်မြင်ပါ: ${error.message}`
          : 'AssemblyAI API သို့ ချိတ်ဆက်၍မရပါ။',
    };
  }
}

function groupWordsIntoUtterances(words: TranscriptWord[]): TranscriptUtterance[] {
  if (words.length === 0) {
    return [];
  }
  const utterances: TranscriptUtterance[] = [];
  let bucket: TranscriptWord[] = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = bucket[bucket.length - 1];
    const gap = prev ? w.startSeconds - prev.endSeconds : 0;
    const speakerChanged =
      prev && prev.speakerId && w.speakerId && prev.speakerId !== w.speakerId;

    if (bucket.length > 0 && (gap > 0.65 || speakerChanged)) {
      utterances.push({
        id: crypto.randomUUID(),
        startSeconds: bucket[0].startSeconds,
        endSeconds: bucket[bucket.length - 1].endSeconds,
        text: bucket.map((item) => item.text).join(' ').trim(),
        speakerId: bucket[0].speakerId,
      });
      bucket = [];
    }

    bucket.push(w);

    const endsSentence = /[.!?။]$/.test(w.text);
    if (endsSentence && bucket.length >= 4) {
      utterances.push({
        id: crypto.randomUUID(),
        startSeconds: bucket[0].startSeconds,
        endSeconds: bucket[bucket.length - 1].endSeconds,
        text: bucket.map((item) => item.text).join(' ').trim(),
        speakerId: bucket[0].speakerId,
      });
      bucket = [];
    }
  }

  if (bucket.length > 0) {
    utterances.push({
      id: crypto.randomUUID(),
      startSeconds: bucket[0].startSeconds,
      endSeconds: bucket[bucket.length - 1].endSeconds,
      text: bucket.map((item) => item.text).join(' ').trim(),
      speakerId: bucket[0].speakerId,
    });
  }

  return utterances;
}

export async function transcribeAudioWithAssemblyAi(
  audioPath: string,
): Promise<ProjectTranscript> {
  const apiKey = getAssemblyAiApiKey();
  if (!apiKey) {
    throw new Error(
      'AssemblyAI API ကီး မရှိသေးပါ။ ဆက်တင်စာမျက်နှာတွင် API ကီး ထည့်သွင်းပါ။',
    );
  }

  if (!fs.existsSync(audioPath)) {
    throw new Error('ခွဲထုတ်ထားသော အသံဖိုင်ကို ဆာဗာပေါ်တွင် ရှာမတွေ့ပါ။');
  }

  const audioBuffer = fs.readFileSync(audioPath);

  // 1. Upload audio binary
  const uploadRes = await fetch('https://api.assemblyai.com/v2/upload', {
    method: 'POST',
    headers: {
      Authorization: apiKey,
      'Content-Type': 'application/octet-stream',
    },
    body: audioBuffer,
  });

  if (!uploadRes.ok) {
    if (uploadRes.status === 401 || uploadRes.status === 403) {
      throw new Error('AssemblyAI API ကီး မှားယွင်းနေပါသည် သို့မဟုတ် ခွင့်ပြုချက် မရှိပါ။');
    }
    if (uploadRes.status === 402 || uploadRes.status === 429) {
      throw new Error('AssemblyAI အသုံးပြုခွင့် ကန့်သတ်ချက် ကျော်လွန်နေပါသည်။');
    }
    const errText = await uploadRes.text();
    throw new Error(`AssemblyAI သို့ အသံဖိုင်တင်မှု မအောင်မြင်ပါ (${uploadRes.status}): ${errText}`);
  }

  const uploadJson = (await uploadRes.json()) as {upload_url?: string};
  if (!uploadJson.upload_url) {
    throw new Error('AssemblyAI မှ upload_url ပြန်လည်မရရှိပါ။');
  }

  // 2. Request transcription with AssemblyAI Universal-2, Language Detection, Speaker Labels & Timestamps
  const createRes = await fetch('https://api.assemblyai.com/v2/transcript', {
    method: 'POST',
    headers: {
      Authorization: apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      audio_url: uploadJson.upload_url,
      speech_models: ['universal-2'],
      language_detection: true,
      speaker_labels: true,
      punctuate: true,
      format_text: true,
    }),
  });

  if (!createRes.ok) {
    if (createRes.status === 401 || createRes.status === 403) {
      throw new Error('AssemblyAI API ကီး မှားယွင်းနေပါသည် သို့မဟုတ် ခွင့်ပြုချက် မရှိပါ။');
    }
    if (createRes.status === 402 || createRes.status === 429) {
      throw new Error('AssemblyAI အခမဲ့အသုံးပြုခွင့် ကုန်ဆုံးနေသဖြင့် ရပ်တန့်လိုက်ပါသည်။');
    }
    const errText = await createRes.text();
    throw new Error(`AssemblyAI စာသားပြောင်း တောင်းဆိုမှု မအောင်မြင်ပါ (${createRes.status}): ${errText}`);
  }

  const created = (await createRes.json()) as AssemblyAiTranscriptResponse;
  if (!created.id) {
    throw new Error('AssemblyAI မှ စာသား ID ပြန်လည်မရရှိပါ။');
  }

  // 3. Poll until completed or error (max ~5 minutes)
  const startedAt = Date.now();
  const maxPollMs = 5 * 60 * 1000;
  let finalData: AssemblyAiTranscriptResponse = created;

  while (finalData.status === 'queued' || finalData.status === 'processing') {
    if (Date.now() - startedAt > maxPollMs) {
      throw new Error('AssemblyAI စာသားပြောင်းခြင်း အချိန်ကုန်သွားပါသည်။');
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));

    const pollRes = await fetch(
      `https://api.assemblyai.com/v2/transcript/${encodeURIComponent(created.id)}`,
      {
        method: 'GET',
        headers: {
          Authorization: apiKey,
        },
      },
    );

    if (!pollRes.ok) {
      throw new Error(`AssemblyAI အခြေအနေ စစ်ဆေးမှု မအောင်မြင်ပါ (HTTP ${pollRes.status})။`);
    }

    finalData = (await pollRes.json()) as AssemblyAiTranscriptResponse;
  }

  if (finalData.status === 'error') {
    throw new Error(finalData.error || 'AssemblyAI စာသားပြောင်းခြင်း မအောင်မြင်ပါ။');
  }

  const words: TranscriptWord[] = Array.isArray(finalData.words)
    ? finalData.words
        .map((w) => ({
          startSeconds: Math.round(w.start) / 1000,
          endSeconds: Math.round(w.end) / 1000,
          text: String(w.text ?? '').trim(),
          speakerId: w.speaker ? String(w.speaker) : null,
        }))
        .sort((a, b) => a.startSeconds - b.startSeconds)
    : [];

  let utterances: TranscriptUtterance[] = Array.isArray(finalData.utterances)
    ? finalData.utterances
        .filter((u) => String(u.text ?? '').trim().length > 0)
        .map((u) => {
          const rawStart = Math.round(u.start) / 1000;
          const rawEnd = Math.round(u.end) / 1000;
          const speakerId = u.speaker ? String(u.speaker) : null;

          // Tighten utterance boundaries using AssemblyAI word-level timestamps so leading/trailing
          // silence between character turns is not absorbed into the dialogue window.
          const insideWords = words.filter(
            (w) =>
              w.startSeconds >= rawStart - 0.05 &&
              w.endSeconds <= rawEnd + 0.05 &&
              (!speakerId || !w.speakerId || w.speakerId === speakerId),
          );
          const fallbackWords =
            insideWords.length > 0
              ? insideWords
              : words.filter(
                  (w) => w.startSeconds >= rawStart - 0.05 && w.endSeconds <= rawEnd + 0.05,
                );

          const startSeconds =
            fallbackWords.length > 0
              ? Math.max(rawStart, fallbackWords[0].startSeconds)
              : rawStart;
          const endSeconds =
            fallbackWords.length > 0
              ? Math.min(rawEnd, fallbackWords[fallbackWords.length - 1].endSeconds)
              : rawEnd;

          return {
            id: crypto.randomUUID(),
            startSeconds,
            endSeconds: endSeconds > startSeconds ? endSeconds : rawEnd,
            text: String(u.text ?? '').trim(),
            speakerId,
          };
        })
        .sort((a, b) => a.startSeconds - b.startSeconds)
    : [];

  if (utterances.length === 0 && words.length > 0) {
    utterances = groupWordsIntoUtterances(words);
  }

  const fullText = String(finalData.text ?? '').trim();

  if (!fullText && utterances.length === 0) {
    throw new Error(
      'AssemblyAI မှ စာသားမရရှိပါ။ ဤဗီဒီယိုတွင် စကားပြောအသံ မတွေ့ရှိပါ။',
    );
  }

  return {
    text: fullText,
    languageCode: finalData.language_code ?? null,
    utterances,
    words,
  };
}
