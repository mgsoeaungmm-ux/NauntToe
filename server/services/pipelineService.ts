import fs from 'node:fs';
import path from 'node:path';
import {
  createInitialPipelineStages,
  createPart3PendingStages,
  getProjectArtifactDir,
  getProjectById,
  resolveSafeProjectArtifactPath,
  resolveSafeUploadPath,
  updateProject,
} from '../storage/projectStorage.ts';
import type {
  PipelineStageId,
  PipelineStageState,
  PipelineStageStatus,
  RecapProject,
  RecapSegment,
} from '../types.ts';
import {
  MAX_SAFE_DIALOGUE_ATEMPO,
  applySafeAudioTempoToWav,
  assembleVoiceoverTimelineWav,
  extractAudioForTranscription,
  renderRecapVideo,
} from './ffmpegService.ts';
import {
  condenseBurmeseSegmentWithGroq,
  generateBurmeseRecapSegments,
  understandMovieStoryWithGroq,
} from './groqRecapService.ts';
import {writeSubtitlesSrtFile} from './subtitleService.ts';
import {transcribeAudioWithAssemblyAi} from './transcriptionService.ts';
import {
  getNaraModelStatus,
  synthesizeBurmeseSpeechToWav,
} from './ttsService.ts';

const runningJobs = new Set<string>();

export function isProjectProcessing(projectId: string): boolean {
  return runningJobs.has(projectId);
}

function updateStageList(
  stages: PipelineStageState[],
  stageId: PipelineStageId,
  status: PipelineStageStatus,
  detail: string,
  progressCurrent?: number,
  progressTotal?: number,
): PipelineStageState[] {
  return stages.map((stage) =>
    stage.id === stageId
      ? {
          ...stage,
          status,
          detail,
          progressCurrent,
          progressTotal,
        }
      : stage,
  );
}

function freshStagesForRun(): PipelineStageState[] {
  return createInitialPipelineStages();
}

async function synthesizeSegmentsAndAssemble(params: {
  projectId: string;
  segments: RecapSegment[];
  voiceId: string;
  speechSpeed: number;
  stages: PipelineStageState[];
  allowGroqCondense: boolean;
  onProgressCommit: (patch: Partial<RecapProject>) => void;
}): Promise<{
  synthesizedSegments: RecapSegment[];
  combinedVoiceoverPath: string | null;
  stages: PipelineStageState[];
}> {
  const {projectId, segments, voiceId, speechSpeed, allowGroqCondense, onProgressCommit} = params;
  let stages = [...params.stages];
  const artifactDir = getProjectArtifactDir(projectId);
  const segmentsDir = path.join(artifactDir, 'segments');
  const combinedVoiceoverPath = path.join(artifactDir, 'voiceover_timeline.wav');

  const modelStatus = getNaraModelStatus();
  if (!modelStatus.available) {
    throw new Error(`Nara Mini v1 အသုံးပြု၍မရပါ: ${modelStatus.detail}`);
  }

  stages = updateStageList(
    stages,
    'generate_voiceover',
    'in_progress',
    `Nara Mini v1 (${voiceId}) ဖြင့် မြန်မာအသံ ထုတ်လုပ်နေသည်...`,
    0,
    segments.length,
  );
  onProgressCommit({
    status: 'synthesizing',
    statusNote: `Nara Mini v1 (${voiceId}) ဖြင့် မြန်မာအသံ ထုတ်လုပ်နေသည်...`,
    pipelineStages: stages,
  });

  const synthesizedSegments: RecapSegment[] = [];
  let cursorSeconds = 0;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const segAudioPath = path.join(segmentsDir, `segment_${i + 1}.wav`);
    const originalDurationSeconds =
      Math.round(Math.max(0.1, seg.sourceEndSeconds - seg.sourceStartSeconds) * 1000) / 1000;

    const targetStart = Math.max(seg.sourceStartSeconds, cursorSeconds);
    const windowEnd = Math.max(targetStart + 0.15, seg.sourceEndSeconds);
    const maxWindowDuration =
      Math.round(Math.max(0.15, windowEnd - targetStart) * 1000) / 1000;
    const pauseForWindow = originalDurationSeconds >= 10 ? 0.3 : 0.18;

    let currentText = seg.burmeseText;
    let rewriteAttempts = 0;
    let compressionRatioApplied: number | null = null;
    let synth = await synthesizeBurmeseSpeechToWav({
      voiceId,
      text: currentText,
      outputPath: segAudioPath,
      speechSpeed,
      interSentencePauseSeconds: pauseForWindow,
    });

    if (allowGroqCondense) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        if (synth.durationSeconds <= maxWindowDuration + 0.08) {
          break;
        }
        try {
          const targetRewriteMax = Math.max(
            0.5,
            Math.round(maxWindowDuration * 0.9 * 100) / 100,
          );
          const condensed = await condenseBurmeseSegmentWithGroq({
            originalTranscript: seg.originalTranscript,
            currentBurmeseText: currentText,
            targetMaxSeconds: targetRewriteMax,
            currentDurationSeconds: synth.durationSeconds,
            attempt,
          });
          if (condensed && condensed !== currentText) {
            rewriteAttempts++;
            currentText = condensed;
            synth = await synthesizeBurmeseSpeechToWav({
              voiceId,
              text: currentText,
              outputPath: segAudioPath,
              speechSpeed,
              interSentencePauseSeconds: 0.14,
            });
          } else {
            break;
          }
        } catch {
          break;
        }
      }
    }

    // Mild tempo adjustment ONLY within safe limit so voice never becomes unnaturally fast
    if (synth.durationSeconds > maxWindowDuration + 0.08) {
      const neededTempo = synth.durationSeconds / maxWindowDuration;
      const effectiveTempo = speechSpeed * neededTempo;
      if (
        neededTempo > 1.0 &&
        neededTempo <= MAX_SAFE_DIALOGUE_ATEMPO &&
        effectiveTempo <= MAX_SAFE_DIALOGUE_ATEMPO
      ) {
        try {
          const fitted = await applySafeAudioTempoToWav(
            segAudioPath,
            segAudioPath,
            neededTempo,
          );
          synth = {
            outputPath: fitted.outputPath,
            durationSeconds: fitted.durationSeconds,
            sampleCount: synth.sampleCount,
          };
          compressionRatioApplied = Math.round(effectiveTempo * 1000) / 1000;
        } catch {
          // Keep natural synthesis if tempo adjustment fails
        }
      }
    }

    let timingConflict = false;
    let timingNote: string | null = null;
    if (synth.durationSeconds > maxWindowDuration + 0.1) {
      timingConflict = true;
      timingNote = `မြန်မာအသံကြာချိန် (${synth.durationSeconds.toFixed(2)}s) သည် မူရင်းအချိန်ကွက် (${maxWindowDuration.toFixed(2)}s) ထက် ပိုနေသောကြောင့် အမြန်နှုန်းကို မတိုးဘဲ သဘာဝအတိုင်း စီစဉ်ထားပါသည်။`;
    }

    const timelineStartSeconds = Math.round(targetStart * 1000) / 1000;
    const timelineEndSeconds =
      Math.round((timelineStartSeconds + synth.durationSeconds) * 1000) / 1000;
    cursorSeconds = timelineEndSeconds + 0.05;

    const updatedSeg: RecapSegment = {
      ...seg,
      originalDurationSeconds,
      burmeseText: currentText,
      timelineStartSeconds,
      timelineEndSeconds,
      audioDurationSeconds: synth.durationSeconds,
      audioFilePath: synth.outputPath,
      audioUrl: `/api/projects/${projectId}/segments/${encodeURIComponent(seg.id)}/audio`,
      timingConflict,
      timingNote,
      compressionRatioApplied,
      rewriteAttempts,
    };
    synthesizedSegments.push(updatedSeg);

    stages = updateStageList(
      stages,
      'generate_voiceover',
      'in_progress',
      `အပိုင်း ${i + 1} / ${segments.length} အသံထုတ်လုပ်ပြီး (${synth.durationSeconds.toFixed(2)}s)...`,
      i + 1,
      segments.length,
    );
    onProgressCommit({
      segments: [...synthesizedSegments, ...segments.slice(i + 1)],
      pipelineStages: stages,
    });
  }

  const assembledPath = await assembleVoiceoverTimelineWav(
    synthesizedSegments,
    combinedVoiceoverPath,
  );

  const conflictCount = synthesizedSegments.filter((s) => s.timingConflict).length;
  stages = updateStageList(
    stages,
    'generate_voiceover',
    'completed',
    conflictCount > 0
      ? `Nara Mini v1 အသံအပိုင်း ${synthesizedSegments.length} ခု ထုတ်လုပ်ပြီး (${conflictCount} ခု အချိန်သတိပေးချက်)။`
      : `ချိန်ကိုက်ပြီးသား Nara Mini v1 အသံအပိုင်း ${synthesizedSegments.length} ခု ထုတ်လုပ်ပြီးပါပြီ။`,
    synthesizedSegments.length,
    synthesizedSegments.length,
  );

  return {
    synthesizedSegments,
    combinedVoiceoverPath: assembledPath,
    stages,
  };
}

export async function runAudioExtractionOnly(projectId: string): Promise<void> {
  if (runningJobs.has(projectId)) return;
  const initial = getProjectById(projectId);
  if (!initial) return;

  runningJobs.add(projectId);
  let stages = [...initial.pipelineStages];

  try {
    const videoPath = resolveSafeUploadPath(initial.storedFilename);
    if (!videoPath || !fs.existsSync(videoPath)) {
      throw new Error('တင်ထားသော မူရင်းဗီဒီယိုဖိုင်ကို ဆာဗာပေါ်တွင် ရှာမတွေ့ပါ။');
    }

    const artifactDir = getProjectArtifactDir(projectId);
    const extractedAudioPath = path.join(artifactDir, 'extracted_audio.wav');

    stages = updateStageList(
      stages,
      'extract_audio',
      'in_progress',
      'FFmpeg ဖြင့် 16kHz မိုနို အသံဖိုင် ခွဲထုတ်နေသည် (0%)...',
      0,
      100,
    );
    updateProject(projectId, {
      status: 'extracting_audio',
      statusNote: 'ဗီဒီယိုမှ အသံဖိုင် ခွဲထုတ်နေသည်...',
      errorMessage: null,
      pipelineStages: stages,
    });

    await extractAudioForTranscription(videoPath, extractedAudioPath, (pct, detail) => {
      stages = updateStageList(stages, 'extract_audio', 'in_progress', detail, pct, 100);
      updateProject(projectId, {
        status: 'extracting_audio',
        statusNote: detail,
        pipelineStages: stages,
      });
    });

    stages = updateStageList(
      stages,
      'extract_audio',
      'completed',
      '16kHz မိုနို WAV အသံဖိုင် ခွဲထုတ်ခြင်း အောင်မြင်ပါသည်။',
      100,
      100,
    );
    updateProject(projectId, {
      status: 'uploaded',
      statusNote: 'အသံဖိုင် ခွဲထုတ်ပြီးပါပြီ။',
      extractedAudioPath,
      errorMessage: null,
      pipelineStages: stages,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'အသံဖိုင် ခွဲထုတ်မှု မအောင်မြင်ပါ။';
    stages = updateStageList(stages, 'extract_audio', 'failed', message);
    updateProject(projectId, {
      status: 'error',
      statusNote: message,
      errorMessage: message,
      pipelineStages: stages,
    });
  } finally {
    runningJobs.delete(projectId);
  }
}

export async function runVoiceoverAndSubtitlesRegen(projectId: string): Promise<void> {
  if (runningJobs.has(projectId)) return;
  const initial = getProjectById(projectId);
  if (!initial || initial.segments.length === 0) return;

  runningJobs.add(projectId);
  let stages = [...initial.pipelineStages];
  let currentStage: PipelineStageId = 'generate_voiceover';

  const commit = (patch: Partial<RecapProject>) => {
    updateProject(projectId, patch);
  };

  try {
    const artifactDir = getProjectArtifactDir(projectId);
    const subtitleFilePath = path.join(artifactDir, 'subtitles.srt');
    const selectedVoiceId = initial.settings.voiceId;
    const userSpeechSpeed = initial.settings.speechSpeed || 1.0;

    const voiceResult = await synthesizeSegmentsAndAssemble({
      projectId,
      segments: initial.segments,
      voiceId: selectedVoiceId,
      speechSpeed: userSpeechSpeed,
      stages,
      allowGroqCondense: false,
      onProgressCommit: commit,
    });
    stages = voiceResult.stages;
    commit({
      segments: voiceResult.synthesizedSegments,
      combinedVoiceoverPath: voiceResult.combinedVoiceoverPath,
      combinedVoiceoverUrl: voiceResult.combinedVoiceoverPath
        ? `/api/projects/${projectId}/voiceover`
        : null,
      pipelineStages: stages,
    });

    currentStage = 'create_subtitles';
    stages = updateStageList(
      stages,
      'create_subtitles',
      'in_progress',
      'Noto Sans Myanmar Unicode စာတန်းထိုး ဖန်တီးနေသည်...',
    );
    commit({
      status: 'subtitling',
      statusNote: 'Noto Sans Myanmar Unicode စာတန်းထိုး ဖန်တီးနေသည်...',
      pipelineStages: stages,
    });

    const srtResult = writeSubtitlesSrtFile(voiceResult.synthesizedSegments, subtitleFilePath);
    stages = updateStageList(
      stages,
      'create_subtitles',
      'completed',
      `Noto Sans Myanmar Unicode SRT စာတန်းထိုး ဖန်တီးပြီး (${srtResult.cueCount} ကြောင်း)။`,
    );

    commit({
      status: 'ready_for_render',
      statusNote:
        'ပြင်ဆင်ထားသော စာသားဖြင့် Voiceover နှင့် Myanmar Unicode စာတန်းထိုးများ အသစ်ထုတ်လုပ်ပြီးပါပြီ။',
      subtitles: srtResult.cues,
      subtitleFilePath: srtResult.outputSrtPath,
      subtitleUrl: `/api/projects/${projectId}/subtitles`,
      errorMessage: null,
      pipelineStages: stages,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Voiceover ပြန်လည်ထုတ်လုပ်မှု မအောင်မြင်ပါ။';
    const isBlocked =
      currentStage === 'generate_voiceover' &&
      /insufficient|not loaded|unavailable|onnx|not connected|မလုံလောက်|အသုံးပြု၍မရ/i.test(message);
    stages = updateStageList(
      stages,
      currentStage,
      isBlocked ? 'blocked' : 'failed',
      message,
    );
    commit({
      status: isBlocked ? 'blocked' : 'error',
      statusNote: message,
      errorMessage: message,
      pipelineStages: stages,
    });
  } finally {
    runningJobs.delete(projectId);
  }
}

export async function runRecapPipelinePart2(projectId: string): Promise<void> {
  if (runningJobs.has(projectId)) {
    return;
  }

  const initial = getProjectById(projectId);
  if (!initial) {
    return;
  }

  runningJobs.add(projectId);

  let stages = freshStagesForRun();
  let currentStage: PipelineStageId = 'extract_audio';

  const commit = (patch: Partial<RecapProject>) => {
    updateProject(projectId, patch);
  };

  try {
    const videoPath = resolveSafeUploadPath(initial.storedFilename);
    if (!videoPath || !fs.existsSync(videoPath)) {
      throw new Error('တင်ထားသော မူရင်းဗီဒီယိုဖိုင်ကို ဆာဗာပေါ်တွင် ရှာမတွေ့ပါ။');
    }

    const artifactDir = getProjectArtifactDir(projectId);
    const extractedAudioPath = path.join(artifactDir, 'extracted_audio.wav');
    const subtitleFilePath = path.join(artifactDir, 'subtitles.srt');

    // Stage 2: Extract audio with FFmpeg (with live progress reporting)
    currentStage = 'extract_audio';
    stages = updateStageList(
      stages,
      'extract_audio',
      'in_progress',
      'FFmpeg ဖြင့် 16kHz မိုနို အသံဖိုင် ခွဲထုတ်နေသည် (0%)...',
      0,
      100,
    );
    commit({
      status: 'extracting_audio',
      statusNote: 'ရုပ်ရှင်အသံလမ်းကြောင်း ခွဲထုတ်နေသည်...',
      errorMessage: null,
      pipelineStages: stages,
    });

    await extractAudioForTranscription(videoPath, extractedAudioPath, (pct, detail) => {
      stages = updateStageList(stages, 'extract_audio', 'in_progress', detail, pct, 100);
      commit({
        status: 'extracting_audio',
        statusNote: detail,
        pipelineStages: stages,
      });
    });

    stages = updateStageList(
      stages,
      'extract_audio',
      'completed',
      '16kHz မိုနို WAV အသံဖိုင် ခွဲထုတ်ခြင်း အောင်မြင်ပါသည်။',
      100,
      100,
    );
    commit({
      extractedAudioPath,
      pipelineStages: stages,
    });

    // Stage 3: Transcribe with AssemblyAI Universal-2 (Language Detection + Speaker Labels + Timestamps)
    currentStage = 'transcribe';
    stages = updateStageList(
      stages,
      'transcribe',
      'in_progress',
      'AssemblyAI Universal-2 သို့ အသံဖိုင်ပို့ပြီး စာသားပြောင်းနေသည်...',
    );
    commit({
      status: 'transcribing',
      statusNote: 'AssemblyAI Universal-2 ဖြင့် ရုပ်ရှင်စကားပြော စာသားပြောင်းနေသည်...',
      pipelineStages: stages,
    });

    const transcript = await transcribeAudioWithAssemblyAi(extractedAudioPath);
    stages = updateStageList(
      stages,
      'transcribe',
      'completed',
      `စကားပြောအပိုင်း ${transcript.utterances.length} ခု (${transcript.words.length} လုံး${transcript.languageCode ? ` · ဘာသာစကား: ${transcript.languageCode}` : ''}) စာသားပြောင်းပြီးပါပြီ။`,
    );
    commit({
      transcript,
      pipelineStages: stages,
    });

    // Stage 4: AI Movie Understanding with Groq (Characters, Dialogues & Important Action Scenes)
    currentStage = 'understand_story';
    stages = updateStageList(
      stages,
      'understand_story',
      'in_progress',
      'Groq ဖြင့် ဇာတ်ကောင်များ၊ Dialogue များနှင့် အရေးကြီး Action Scene များ စိစစ်နေသည်...',
    );
    commit({
      status: 'understanding',
      statusNote: 'Groq ဖြင့် ဇာတ်လမ်းဖြစ်စဉ် စိစစ်နေသည်...',
      pipelineStages: stages,
    });

    const latestProject = getProjectById(projectId) ?? initial;
    const storyPlan = await understandMovieStoryWithGroq({
      transcript,
      durationSeconds: latestProject.durationSeconds,
    });

    stages = updateStageList(
      stages,
      'understand_story',
      'completed',
      `ဇာတ်ကောင် ${storyPlan.storyAnalysis.characters.length} ဦး၊ Dialogue ${storyPlan.storyAnalysis.importantDialogueCount} ခုနှင့် Action Scene ${storyPlan.storyAnalysis.importantActionCount} ခု စိစစ်ပြီးပါပြီ။`,
    );
    commit({
      storySummary: storyPlan.storySummary,
      storyAnalysis: storyPlan.storyAnalysis,
      pipelineStages: stages,
    });

    // Stage 5: Natural Everyday Burmese Recap Script Generation
    currentStage = 'generate_recap';
    stages = updateStageList(
      stages,
      'generate_recap',
      'in_progress',
      `အပိုင်း ${storyPlan.plannedSegments.length} ခုအတွက် နေ့စဉ်သုံး မြန်မာ Recap Script ရေးသားနေသည်...`,
    );
    commit({
      status: 'scripting',
      statusNote: 'သဘာဝကျသော မြန်မာ Recap Script ရေးသားနေသည်...',
      pipelineStages: stages,
    });

    const recapSegments = await generateBurmeseRecapSegments({
      storySummary: storyPlan.storySummary,
      plannedSegments: storyPlan.plannedSegments,
    });

    stages = updateStageList(
      stages,
      'generate_recap',
      'completed',
      `မြန်မာ Recap Script အပိုင်း ${recapSegments.length} ခု ဖန်တီးပြီးပါပြီ။`,
    );
    commit({
      segments: recapSegments,
      pipelineStages: stages,
    });

    // Stage 6: Nara Mini v1 Voiceover + Real Duration Measurement & Synchronization
    currentStage = 'generate_voiceover';
    const selectedVoiceId = latestProject.settings.voiceId;
    const userSpeechSpeed = latestProject.settings.speechSpeed || 1.0;

    const voiceResult = await synthesizeSegmentsAndAssemble({
      projectId,
      segments: recapSegments,
      voiceId: selectedVoiceId,
      speechSpeed: userSpeechSpeed,
      stages,
      allowGroqCondense: true,
      onProgressCommit: commit,
    });
    stages = voiceResult.stages;
    commit({
      segments: voiceResult.synthesizedSegments,
      combinedVoiceoverPath: voiceResult.combinedVoiceoverPath,
      combinedVoiceoverUrl: voiceResult.combinedVoiceoverPath
        ? `/api/projects/${projectId}/voiceover`
        : null,
      pipelineStages: stages,
    });

    // Stage 7: Create Myanmar Unicode Subtitles (Noto Sans Myanmar, NO Zawgyi)
    currentStage = 'create_subtitles';
    stages = updateStageList(
      stages,
      'create_subtitles',
      'in_progress',
      'Noto Sans Myanmar Unicode စာတန်းထိုး ဖန်တီးနေသည်...',
    );
    commit({
      status: 'subtitling',
      statusNote: 'Noto Sans Myanmar Unicode စာတန်းထိုး ဖန်တီးနေသည်...',
      pipelineStages: stages,
    });

    const srtResult = writeSubtitlesSrtFile(voiceResult.synthesizedSegments, subtitleFilePath);
    stages = updateStageList(
      stages,
      'create_subtitles',
      'completed',
      `Noto Sans Myanmar Unicode SRT စာတန်းထိုး ဖန်တီးပြီး (${srtResult.cueCount} ကြောင်း)။`,
    );

    // Part 2 ends cleanly at ready_for_render — DO NOT start Part 3 rendering automatically!
    const part2OnlyStages = [...stages.slice(0, 7), ...createPart3PendingStages()];
    commit({
      status: 'ready_for_render',
      statusNote:
        'Part 2 ပြီးဆုံးပါပြီ — မြန်မာ Recap Script, Nara Mini V1 Voiceover နှင့် Unicode စာတန်းထိုးများ အသင့်ဖြစ်ပါပြီ။',
      subtitles: srtResult.cues,
      subtitleFilePath: srtResult.outputSrtPath,
      subtitleUrl: `/api/projects/${projectId}/subtitles`,
      errorMessage: null,
      pipelineStages: part2OnlyStages,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'လုပ်ငန်းစဉ် လုပ်ဆောင်မှု မအောင်မြင်ပါ။';
    const isBlocked =
      currentStage === 'generate_voiceover' &&
      /insufficient|not loaded|unavailable|onnx|not connected|မလုံလောက်|အသုံးပြု၍မရ/i.test(message);

    const currentProject = getProjectById(projectId);
    const baseStages = currentProject?.pipelineStages ?? stages;
    const failedStages = updateStageList(
      baseStages,
      currentStage,
      isBlocked ? 'blocked' : 'failed',
      message,
    );

    commit({
      status: isBlocked ? 'blocked' : 'error',
      statusNote: message,
      errorMessage: message,
      pipelineStages: failedStages,
    });
  } finally {
    runningJobs.delete(projectId);
  }
}

export async function runRenderPipelinePart3Only(projectId: string): Promise<void> {
  if (runningJobs.has(projectId)) {
    return;
  }

  const initial = getProjectById(projectId);
  if (!initial) {
    return;
  }

  runningJobs.add(projectId);

  const part2Stages = initial.pipelineStages.slice(0, 7).map((st) =>
    st.status === 'pending' || st.status === 'in_progress'
      ? {...st, status: 'completed' as const}
      : st,
  );
  let stages: PipelineStageState[] = [...part2Stages, ...createPart3PendingStages()];
  let currentStage: PipelineStageId = 'prepare_video';

  const commit = (patch: Partial<RecapProject>) => {
    updateProject(projectId, patch);
  };

  try {
    const videoPath = resolveSafeUploadPath(initial.storedFilename);
    if (!videoPath || !fs.existsSync(videoPath)) {
      throw new Error('တင်ထားသော မူရင်းဗီဒီယိုဖိုင်ကို ဆာဗာပေါ်တွင် ရှာမတွေ့ပါ။');
    }

    const voiceoverPath = resolveSafeProjectArtifactPath(
      projectId,
      initial.combinedVoiceoverPath,
    );
    if (!voiceoverPath || !fs.existsSync(voiceoverPath)) {
      throw new Error('ချိန်ကိုက်ထားသော Nara Mini v1 Voiceover အသံဖိုင် မရှိသေးပါ။');
    }

    const subtitlePath = initial.subtitleFilePath
      ? resolveSafeProjectArtifactPath(projectId, initial.subtitleFilePath)
      : null;

    const artifactDir = getProjectArtifactDir(projectId);
    const finalMp4Path = path.join(artifactDir, 'final_recap.mp4');

    commit({
      status: 'rendering',
      statusNote: '720×1280 (9:16) MP4 Render လုပ်ငန်းစဉ် စတင်နေသည်...',
      errorMessage: null,
      pipelineStages: stages,
    });

    const validated = await renderRecapVideo({
      inputVideoPath: videoPath,
      voiceoverAudioPath: voiceoverPath,
      segments: initial.segments,
      subtitleCues: initial.subtitles,
      subtitleSrtPath: subtitlePath,
      subtitlesEnabled: initial.settings.subtitlesEnabled,
      subtitleFontSize: initial.settings.subtitleFontSize,
      subtitleColor: initial.settings.subtitleColor,
      subtitleOutline: initial.settings.subtitleOutline,
      subtitlePosition: initial.settings.subtitlePosition,
      outputPath: finalMp4Path,
      onStageProgress: (stageId, detail, progressCurrent, progressTotal) => {
        currentStage = stageId;
        const idx = stages.findIndex((s) => s.id === stageId);
        stages = stages.map((st, sIdx) => {
          if (sIdx < idx && st.status === 'in_progress') {
            return {...st, status: 'completed' as const};
          }
          if (st.id === stageId) {
            return {
              ...st,
              status:
                progressCurrent === 100 && progressTotal === 100
                  ? ('completed' as const)
                  : ('in_progress' as const),
              detail,
              progressCurrent,
              progressTotal,
            };
          }
          return st;
        });

        commit({
          status: 'rendering',
          statusNote: detail,
          pipelineStages: stages,
        });
      },
    });

    stages = stages.map((st) => ({
      ...st,
      status: 'completed' as const,
      progressCurrent: st.id === 'encode_mp4' ? 100 : st.progressCurrent,
      progressTotal: st.id === 'encode_mp4' ? 100 : st.progressTotal,
    }));
    stages = updateStageList(
      stages,
      'validate_mp4',
      'completed',
      `FFprobe စစ်ဆေးမှု အောင်မြင်သည် — ${validated.width}×${validated.height}, ${validated.videoCodec.toUpperCase()} (${validated.pixFmt}) / ${validated.audioCodec.toUpperCase()}, Original Audio Muted${validated.subtitlesBurned ? ', Unicode Subtitle Burn-in' : ''}။`,
    );

    commit({
      status: 'completed',
      statusNote: `720×1280 MP4 ဖန်တီးမှု အောင်မြင်စွာ ပြီးဆုံးပါပြီ (${validated.durationSeconds.toFixed(1)}s)။`,
      errorMessage: null,
      finalMp4Path,
      finalMp4Url: `/api/projects/${projectId}/final-video`,
      finalDownloadUrl: `/api/projects/${projectId}/download`,
      finalVideoDurationSeconds: validated.durationSeconds,
      finalFileSize: validated.fileSize,
      finalWidth: validated.width,
      finalHeight: validated.height,
      finalVideoCodec: validated.videoCodec,
      finalAudioCodec: validated.audioCodec,
      finalPixFmt: validated.pixFmt,
      finalFps: validated.fps,
      finalAudioStreamCount: validated.audioStreamCount,
      finalOriginalAudioMuted: validated.originalAudioMuted,
      finalSubtitlesBurned: validated.subtitlesBurned,
      pipelineStages: stages,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'MP4 Render လုပ်ဆောင်မှု မအောင်မြင်ပါ။';
    const currentProject = getProjectById(projectId);
    const baseStages = currentProject?.pipelineStages ?? stages;
    const failedStages = updateStageList(baseStages, currentStage, 'failed', message);

    commit({
      status: 'error',
      statusNote: message,
      errorMessage: message,
      pipelineStages: failedStages,
    });
  } finally {
    runningJobs.delete(projectId);
  }
}
