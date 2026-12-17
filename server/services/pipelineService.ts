import fs from 'node:fs';
import path from 'node:path';
import {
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
  return [
    {
      id: 'upload',
      label: 'ဗီဒီယို တင်ခြင်း',
      status: 'completed',
      detail: 'မူရင်းဗီဒီယိုကို စတူဒီယိုတွင် စစ်ဆေးပြီးပါပြီ။',
    },
    {
      id: 'extract_audio',
      label: 'အသံဖိုင် ခွဲထုတ်ခြင်း',
      status: 'pending',
      detail: 'FFmpeg ဖြင့် အသံဖိုင် ခွဲထုတ်ရန် တန်းစီနေသည်...',
    },
    {
      id: 'transcribe',
      label: 'စကားပြော စာသားပြောင်းခြင်း',
      status: 'pending',
      detail: 'AssemblyAI ဖြင့် စကားပြောစာသားပြောင်းရန် တန်းစီနေသည်...',
    },
    {
      id: 'understand_story',
      label: 'ဇာတ်ကောင်စကားပြော စိစစ်ခြင်း',
      status: 'pending',
      detail: 'Groq ဖြင့် ဇာတ်ကောင်စကားပြောနှင့် အချိန်ကိုက် စိစစ်ရန် တန်းစီနေသည်...',
    },
    {
      id: 'generate_recap',
      label: 'မြန်မာစကားပြော ဘာသာပြန်ခြင်း',
      status: 'pending',
      detail: 'သဘာဝကျသော မြန်မာစကားပြောသို့ ဘာသာပြန်ရန် တန်းစီနေသည်...',
    },
    {
      id: 'generate_voiceover',
      label: 'Nara Mini အသံသွင်းခြင်း',
      status: 'pending',
      detail: 'Nara Mini v1 ဖြင့် မြန်မာအသံထုတ်လုပ်ရန် တန်းစီနေသည်...',
    },
    {
      id: 'create_subtitles',
      label: 'စာတန်းထိုး ဖန်တီးခြင်း',
      status: 'pending',
      detail: 'တိုင်းတာပြီး အချိန်ကိုက် SRT စာတန်းထိုး ဖန်တီးရန် တန်းစီနေသည်...',
    },
    ...createPart3PendingStages(),
  ];
}

async function executePart3RenderStages(params: {
  projectId: string;
  initialStages: PipelineStageState[];
  setCurrentStage: (stage: PipelineStageId) => void;
}): Promise<void> {
  const {projectId, setCurrentStage} = params;
  let stages = [...params.initialStages];

  const commit = (patch: Partial<RecapProject>) => {
    updateProject(projectId, patch);
  };

  const project = getProjectById(projectId);
  if (!project) {
    throw new Error('ပရောဂျက်ကို ရှာမတွေ့ပါ။');
  }

  const videoPath = resolveSafeUploadPath(project.storedFilename);
  if (!videoPath || !fs.existsSync(videoPath)) {
    throw new Error('တင်ထားသော မူရင်းဗီဒီယိုဖိုင် မရှိတော့ပါ။');
  }

  const voiceoverPath = resolveSafeProjectArtifactPath(
    projectId,
    project.combinedVoiceoverPath,
  );
  if (!voiceoverPath || !fs.existsSync(voiceoverPath)) {
    throw new Error(
      'ချိန်ကိုက်ထားသော Nara Mini v1 အသံဖိုင် မရှိသေးပါ။ လုပ်ငန်းစဉ်ကို ပြန်လည်စတင်ပေးပါ။',
    );
  }

  const artifactDir = getProjectArtifactDir(projectId);
  const subtitleFilePath = path.join(artifactDir, 'subtitles.srt');
  if (project.segments.length > 0) {
    writeSubtitlesSrtFile(project.segments, subtitleFilePath);
  }

  const finalMp4Path = path.join(artifactDir, 'final_recap.mp4');
  const stageOrder: Array<
    'prepare_video' | 'sync_voiceover' | 'render_subtitles' | 'encode_mp4' | 'validate_mp4'
  > = [
    'prepare_video',
    'sync_voiceover',
    'render_subtitles',
    'encode_mp4',
    'validate_mp4',
  ];

  let activeStageIndex = -1;

  const validated = await renderRecapVideo({
    inputVideoPath: videoPath,
    voiceoverAudioPath: voiceoverPath,
    segments: project.segments,
    subtitleSrtPath: subtitleFilePath,
    subtitlesEnabled: project.settings.subtitlesEnabled,
    subtitleFontSize: project.settings.subtitleFontSize,
    subtitleColor: project.settings.subtitleColor,
    outputPath: finalMp4Path,
    onStageProgress: (stageId, detail, progressCurrent, progressTotal) => {
      setCurrentStage(stageId);
      const nextIdx = stageOrder.indexOf(stageId);

      // Mark any prior Part 3 stages as completed when advancing
      for (let idx = 0; idx < nextIdx; idx++) {
        const prevId = stageOrder[idx];
        const prevObj = stages.find((s) => s.id === prevId);
        if (prevObj && prevObj.status !== 'completed') {
          stages = updateStageList(
            stages,
            prevId,
            'completed',
            prevObj.detail,
            prevObj.progressCurrent,
            prevObj.progressTotal,
          );
        }
      }

      if (nextIdx > activeStageIndex) {
        activeStageIndex = nextIdx;
      }

      stages = updateStageList(
        stages,
        stageId,
        'in_progress',
        detail,
        progressCurrent,
        progressTotal,
      );

      commit({
        status: 'rendering',
        statusNote: detail,
        pipelineStages: stages,
      });
    },
  });

  // Mark validate_mp4 and any earlier render stages completed
  stages = updateStageList(
    stages,
    'validate_mp4',
    'completed',
    `${validated.width}x${validated.height} MP4 (${validated.videoCodec.toUpperCase()} / ${validated.audioCodec.toUpperCase()}, ${validated.durationSeconds.toFixed(1)}s) စစ်ဆေးပြီးပါပြီ။`,
  );

  // Clean up temporary transcription extraction WAV safely after final MP4 validation succeeds
  const extractedPath = resolveSafeProjectArtifactPath(
    projectId,
    project.extractedAudioPath,
  );
  if (extractedPath && fs.existsSync(extractedPath)) {
    try {
      fs.unlinkSync(extractedPath);
    } catch {
      // ignore non-critical temp cleanup error
    }
  }

  const conflictCount = project.segments.filter((s) => s.timingConflict).length;

  commit({
    status: 'completed',
    statusNote:
      conflictCount > 0
        ? `နောက်ဆုံး MP4 ဖန်တီးပြီး စစ်ဆေးပြီးပါပြီ (${validated.durationSeconds.toFixed(1)}s)။ အပိုင်း ${conflictCount} ခုတွင် အချိန်ပိုလျှံမှု သတိပေးချက်ရှိပါသည်။`
        : `နောက်ဆုံး MP4 ဖန်တီးပြီး စစ်ဆေးပြီးပါပြီ (${validated.width}x${validated.height}, ${validated.durationSeconds.toFixed(1)}s)။ ကြည့်ရှုပြီး ဒေါင်းလုဒ်လုပ်နိုင်ပါပြီ။`,
    finalMp4Path,
    finalMp4Url: `/api/projects/${projectId}/final-video`,
    finalDownloadUrl: `/api/projects/${projectId}/download`,
    finalVideoDurationSeconds: validated.durationSeconds,
    finalFileSize: validated.fileSize,
    finalWidth: validated.width,
    finalHeight: validated.height,
    finalVideoCodec: validated.videoCodec,
    finalAudioCodec: validated.audioCodec,
    extractedAudioPath: null,
    subtitleFilePath,
    subtitleUrl: `/api/projects/${projectId}/subtitles`,
    errorMessage: null,
    pipelineStages: stages,
  });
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
    const segmentsDir = path.join(artifactDir, 'segments');
    const combinedVoiceoverPath = path.join(artifactDir, 'voiceover_timeline.wav');
    const subtitleFilePath = path.join(artifactDir, 'subtitles.srt');

    // Stage 2: Extract audio with FFmpeg
    currentStage = 'extract_audio';
    stages = updateStageList(
      stages,
      'extract_audio',
      'in_progress',
      'FFmpeg ဖြင့် 16kHz မိုနို အသံဖိုင် ခွဲထုတ်နေသည်...',
    );
    commit({
      status: 'extracting_audio',
      statusNote: 'ရုပ်ရှင်အသံလမ်းကြောင်း ခွဲထုတ်နေသည်...',
      errorMessage: null,
      pipelineStages: stages,
    });

    await extractAudioForTranscription(videoPath, extractedAudioPath);
    stages = updateStageList(
      stages,
      'extract_audio',
      'completed',
      'အသံဖိုင် ခွဲထုတ်ခြင်း အောင်မြင်ပါသည်။',
    );
    commit({
      extractedAudioPath,
      pipelineStages: stages,
    });

    // Stage 3: Transcribe with AssemblyAI
    currentStage = 'transcribe';
    stages = updateStageList(
      stages,
      'transcribe',
      'in_progress',
      'AssemblyAI သို့ အသံဖိုင်ပို့ပြီး အချိန်မှတ်တမ်းပါ စာသားပြောင်းနေသည်...',
    );
    commit({
      status: 'transcribing',
      statusNote: 'AssemblyAI ဖြင့် ရုပ်ရှင်စကားပြော စာသားပြောင်းနေသည်...',
      pipelineStages: stages,
    });

    const transcript = await transcribeAudioWithAssemblyAi(extractedAudioPath);
    stages = updateStageList(
      stages,
      'transcribe',
      'completed',
      `စကားပြောအပိုင်း ${transcript.utterances.length} ခု (${transcript.words.length} လုံး) စာသားပြောင်းပြီးပါပြီ။`,
    );
    commit({
      transcript,
      pipelineStages: stages,
    });

    // Stage 4: Dialogue identification & timestamp filtering with Groq
    currentStage = 'understand_story';
    stages = updateStageList(
      stages,
      'understand_story',
      'in_progress',
      'ဇာတ်ကောင်စကားပြောများကို ခွဲခြားပြီး စကားပြောမဟုတ်သော အသံများကို ဖယ်ရှားနေသည်...',
    );
    commit({
      status: 'understanding',
      statusNote: 'Groq ဖြင့် မူရင်းဇာတ်ကောင်စကားပြောများကို စိစစ်နေသည်...',
      pipelineStages: stages,
    });

    const latestProject = getProjectById(projectId) ?? initial;
    const storyPlan = await understandMovieStoryWithGroq({
      transcript,
      durationSeconds: latestProject.durationSeconds,
    });

    const filterDetail =
      storyPlan.excludedNonDialogueCount > 0
        ? `စကားပြောအပိုင်း ${storyPlan.plannedSegments.length} ခု ရွေးချယ်ပြီး (စကားပြောမဟုတ်သော အသံ ${storyPlan.excludedNonDialogueCount} ခု ဖယ်ရှားပြီး)။`
        : `ဇာတ်ကောင်စကားပြောအပိုင်း ${storyPlan.plannedSegments.length} ခု ခွဲထုတ်ပြီးပါပြီ။`;

    stages = updateStageList(
      stages,
      'understand_story',
      'completed',
      filterDetail,
    );
    commit({
      storySummary: storyPlan.storySummary,
      pipelineStages: stages,
    });

    // Stage 5: Natural everyday Burmese dialogue translation with Groq
    currentStage = 'generate_recap';
    stages = updateStageList(
      stages,
      'generate_recap',
      'in_progress',
      `စကားပြောအပိုင်း ${storyPlan.plannedSegments.length} ခုကို နေ့စဉ်သုံး မြန်မာစကားပြောသို့ ဘာသာပြန်နေသည်...`,
    );
    commit({
      status: 'scripting',
      statusNote: 'ဇာတ်ကောင်စကားပြောများကို သဘာဝကျသော မြန်မာစကားပြောသို့ ဘာသာပြန်နေသည်...',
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
      `မြန်မာစကားပြောအပိုင်း ${recapSegments.length} ခု ဘာသာပြန်ပြီးပါပြီ။`,
    );
    commit({
      segments: recapSegments,
      pipelineStages: stages,
    });

    // Stage 6: Nara Mini v1 voiceover + exact original-dialogue timeline synchronization
    currentStage = 'generate_voiceover';
    const modelStatus = getNaraModelStatus();
    if (!modelStatus.available) {
      throw new Error(`Nara Mini v1 အသုံးပြု၍မရပါ: ${modelStatus.detail}`);
    }

    const selectedVoiceId = latestProject.settings.voiceId;
    const userSpeechSpeed = latestProject.settings.speechSpeed || 1.0;
    stages = updateStageList(
      stages,
      'generate_voiceover',
      'in_progress',
      `Nara Mini v1 (${selectedVoiceId}) ကို ဖွင့်လှစ်ပြီး မြန်မာအသံသွင်းနေသည်...`,
      0,
      recapSegments.length,
    );
    commit({
      status: 'synthesizing',
      statusNote: `Nara Mini v1 (${selectedVoiceId}) ဖြင့် မြန်မာအသံ ထုတ်လုပ်နေသည်...`,
      pipelineStages: stages,
    });

    const synthesizedSegments: RecapSegment[] = [];
    let cursorSeconds = 0;

    for (let i = 0; i < recapSegments.length; i++) {
      const seg = recapSegments[i];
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
        voiceId: selectedVoiceId,
        text: currentText,
        outputPath: segAudioPath,
        speechSpeed: userSpeechSpeed,
        interSentencePauseSeconds: pauseForWindow,
      });

      // Step 7.1–7.6: If voiceover exceeds original dialogue window, rewrite concisely & re-measure (up to 2 attempts)
      for (let attempt = 1; attempt <= 2; attempt++) {
        if (synth.durationSeconds <= maxWindowDuration + 0.05) {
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
              voiceId: selectedVoiceId,
              text: currentText,
              outputPath: segAudioPath,
              speechSpeed: userSpeechSpeed,
              interSentencePauseSeconds: 0.14,
            });
          } else {
            break;
          }
        } catch {
          break;
        }
      }

      // Step 7 mild safe time compression only within MAX_SAFE_DIALOGUE_ATEMPO (1.18x)
      if (synth.durationSeconds > maxWindowDuration + 0.05) {
        const neededTempo = synth.durationSeconds / maxWindowDuration;
        const effectiveTempo = userSpeechSpeed * neededTempo;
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
            // Keep natural un-compressed synthesis if tempo helper fails
          }
        }
      }

      let timingConflict = false;
      let timingNote: string | null = null;
      if (synth.durationSeconds > maxWindowDuration + 0.08) {
        timingConflict = true;
        timingNote = `Burmese speech (${synth.durationSeconds.toFixed(2)}s) exceeds original dialogue window (${maxWindowDuration.toFixed(2)}s) after ${rewriteAttempts} concise rewrite(s) and exceeds safe ${MAX_SAFE_DIALOGUE_ATEMPO}x tempo limit.`;
      }

      const timelineStartSeconds = Math.round(targetStart * 1000) / 1000;
      const timelineEndSeconds =
        Math.round((timelineStartSeconds + synth.durationSeconds) * 1000) / 1000;
      cursorSeconds = timelineEndSeconds + 0.03;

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
        `အပိုင်း ${i + 1} / ${recapSegments.length} အသံထုတ်လုပ်ပြီး (${synth.durationSeconds.toFixed(2)}s)...`,
        i + 1,
        recapSegments.length,
      );
      commit({
        segments: [...synthesizedSegments, ...recapSegments.slice(i + 1)],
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
    commit({
      segments: synthesizedSegments,
      combinedVoiceoverPath: assembledPath,
      combinedVoiceoverUrl: assembledPath
        ? `/api/projects/${projectId}/voiceover`
        : null,
      pipelineStages: stages,
    });

    // Stage 7: Create Myanmar Unicode SRT subtitles from measured audio timings
    currentStage = 'create_subtitles';
    stages = updateStageList(
      stages,
      'create_subtitles',
      'in_progress',
      'တိုင်းတာပြီး အသံအချိန်မှတ်တမ်းမှ မြန်မာ SRT စာတန်းထိုး ဖန်တီးနေသည်...',
    );
    commit({
      status: 'subtitling',
      statusNote: 'မြန်မာ SRT စာတန်းထိုး ဖန်တီးနေသည်...',
      pipelineStages: stages,
    });

    const srtResult = writeSubtitlesSrtFile(synthesizedSegments, subtitleFilePath);
    stages = updateStageList(
      stages,
      'create_subtitles',
      'completed',
      `UTF-8 မြန်မာ SRT စာတန်းထိုး ဖန်တီးပြီး (${srtResult.cueCount} ကြောင်း)။`,
    );

    commit({
      status: 'ready_for_render',
      statusNote: 'အသံနှင့် SRT စာတန်းထိုး အဆင်သင့်ဖြစ်ပါပြီ။ နောက်ဆုံး MP4 ဖန်တီးနေသည်...',
      subtitleFilePath: srtResult.outputSrtPath,
      subtitleUrl: `/api/projects/${projectId}/subtitles`,
      errorMessage: null,
      pipelineStages: stages,
    });

    // Part 3: Render, burn Myanmar Unicode subtitles, encode MP4, and validate with FFprobe
    await executePart3RenderStages({
      projectId,
      initialStages: stages,
      setCurrentStage: (stage) => {
        currentStage = stage;
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'လုပ်ငန်းစဉ် လုပ်ဆောင်မှု မအောင်မြင်ပါ။';
    const isBlocked =
      currentStage === 'generate_voiceover' &&
      /insufficient|not loaded|unavailable|onnx|မလုံလောက်|အသုံးပြု၍မရ/i.test(message);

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
  let currentStage: PipelineStageId = 'prepare_video';

  const part2Stages = initial.pipelineStages.slice(0, 7);
  const resetStages: PipelineStageState[] = [
    ...part2Stages,
    ...createPart3PendingStages(),
  ];

  updateProject(projectId, {
    status: 'rendering',
    statusNote: 'နောက်ဆုံး MP4 ဖန်တီးရန် ပြင်ဆင်နေသည်...',
    errorMessage: null,
    pipelineStages: resetStages,
  });

  try {
    await executePart3RenderStages({
      projectId,
      initialStages: resetStages,
      setCurrentStage: (stage) => {
        currentStage = stage;
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'နောက်ဆုံး MP4 ဗီဒီယို ဖန်တီးမှု မအောင်မြင်ပါ။';
    const latest = getProjectById(projectId);
    const baseStages = latest?.pipelineStages ?? resetStages;
    const failedStages = updateStageList(baseStages, currentStage, 'failed', message);
    updateProject(projectId, {
      status: 'error',
      statusNote: message,
      errorMessage: message,
      pipelineStages: failedStages,
    });
  } finally {
    runningJobs.delete(projectId);
  }
}

