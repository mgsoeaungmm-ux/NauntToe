import {useEffect, useState} from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileAudio,
  Film,
  Loader2,
  Play,
  RotateCcw,
  Settings,
  Sparkles,
  Users,
  XCircle,
} from 'lucide-react';
import {PreparationChecksCard} from '../components/PreparationChecksCard';
import {StudioStepBar} from '../components/StudioStepBar';
import {
  extractProjectAudioApi,
  fetchPreparationChecks,
  resolveApiUrl,
  startProjectRecapApi,
  updateProjectApi,
} from '../lib/api';
import {
  formatDuration,
  formatFileSize,
  formatTimestampPrecise,
  getPipelineStageLabel,
  getStatusLabel,
  isProjectActiveProcessing,
} from '../lib/format';
import type {
  NaraVoiceOption,
  PreparationReport,
  RecapProject,
  ScreenId,
  SettingsStatusResponse,
  StudioSettings,
} from '../types/recap';

interface MovieAnalysisPageProps {
  project: RecapProject | null;
  settings: StudioSettings;
  voices: NaraVoiceOption[];
  settingsStatus: SettingsStatusResponse | null;
  onProjectUpdated: (project: RecapProject) => void;
  onNavigate: (screen: ScreenId) => void;
}

export function MovieAnalysisPage({
  project,
  settings,
  voices,
  settingsStatus,
  onProjectUpdated,
  onNavigate,
}: MovieAnalysisPageProps) {
  const [prepReport, setPrepReport] = useState<PreparationReport | null>(null);
  const [prepLoading, setPrepLoading] = useState(false);
  const [prepError, setPrepError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function loadPreparation(projectId?: string | null) {
    setPrepLoading(true);
    setPrepError(null);
    try {
      const report = await fetchPreparationChecks(projectId ?? null);
      setPrepReport(report);
    } catch (err) {
      setPrepError(
        err instanceof Error ? err.message : 'စစ်ဆေးမှု မအောင်မြင်ပါ။',
      );
    } finally {
      setPrepLoading(false);
    }
  }

  useEffect(() => {
    void loadPreparation(project?.id ?? null);
  }, [project?.id]);

  if (!project) {
    return (
      <div className="space-y-6">
        <StudioStepBar activeScreen="analysis" onNavigate={onNavigate} />
        <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-100 mx-auto flex items-center justify-center">
            <Film className="w-6 h-6 text-sky-600" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-slate-900">
              ရွေးချယ်ထားသော ဗီဒီယို မရှိသေးပါ
            </h1>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              ဇာတ်လမ်းစိစစ်မှု စတင်ရန် ဗီဒီယိုအသစ် တင်ပါ သို့မဟုတ် မှတ်တမ်းမှ ပရောဂျက်တစ်ခု ဖွင့်ပါ။
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('import')}
              className="min-h-[44px] px-5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold"
            >
              ဗီဒီယို တင်မည်
            </button>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="min-h-[44px] px-5 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 text-slate-700 text-sm font-medium"
            >
              မှတ်တမ်း ကြည့်မည်
            </button>
          </div>
        </div>
      </div>
    );
  }

  const assemblyOk = Boolean(settingsStatus?.assemblyAi.keyStatus.configured);
  const groqOk = Boolean(settingsStatus?.groq.keyStatus.configured);
  const isRunning = isProjectActiveProcessing(project.status);
  const extractStage = project.pipelineStages.find((s) => s.id === 'extract_audio');
  const part2Stages = project.pipelineStages.slice(1, 7);

  async function handleStartPart2() {
    if (!project) return;
    setActionLoading(true);
    setActionError(null);
    try {
      const {project: updated} = await startProjectRecapApi(project.id, settings);
      onProjectUpdated(updated);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Part 2 လုပ်ငန်းစဉ် စတင်၍မရပါ။',
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function handleExtractAudioOnly() {
    if (!project) return;
    setActionLoading(true);
    setActionError(null);
    try {
      const {project: updated} = await extractProjectAudioApi(project.id);
      onProjectUpdated(updated);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'အသံဖိုင် ခွဲထုတ်မှု စတင်၍မရပါ။',
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function handleCharacterVoiceChange(speakerId: string, newVoiceId: string) {
    if (!project || !project.characterVoices) return;
    setActionError(null);
    try {
      const nextAssignments = project.characterVoices.map((cv) =>
        cv.speakerId === speakerId ? {...cv, voiceId: newVoiceId} : cv,
      );
      const updated = await updateProjectApi(project.id, {
        characterVoices: nextAssignments,
      });
      onProjectUpdated(updated);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'ဇာတ်ကောင်အသံ ပြောင်းလဲ၍မရပါ။',
      );
    }
  }

  return (
    <div className="space-y-6">
      <StudioStepBar activeScreen="analysis" onNavigate={onNavigate} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">
            ဇာတ်လမ်း စိစစ်မှု (Part 2)
          </h1>
          <p className="text-xs md:text-sm text-slate-500">
            FFmpeg အသံခွဲထုတ်ခြင်း၊ AssemblyAI စာသားပြောင်းခြင်းနှင့် Groq ဇာတ်လမ်းနားလည်မှု။
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('script')}
          className="min-h-[44px] px-4 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs md:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <span>စာသားတည်းဖြတ်မှုသို့</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Selected Project Summary + Action Bar */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 md:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {project.thumbnailUrl ? (
              <img
                src={resolveApiUrl(project.thumbnailUrl)}
                alt={project.title}
                referrerPolicy="no-referrer"
                className="w-16 h-12 rounded-xl object-cover border border-slate-200 shrink-0 bg-slate-100"
              />
            ) : (
              <div className="w-16 h-12 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center shrink-0">
                <Film className="w-5 h-5 text-sky-600" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm md:text-base font-semibold text-slate-900 truncate">
                {project.title}
              </h2>
              <p className="text-xs text-slate-500 font-mono truncate">
                <span>{formatFileSize(project.fileSize)}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>
                  {project.durationSeconds > 0
                    ? formatDuration(project.durationSeconds)
                    : '--:--'}
                </span>
                {project.width && project.height ? (
                  <>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span>
                      {project.width}×{project.height}
                    </span>
                  </>
                ) : null}
              </p>
            </div>
          </div>

          <span className="text-xs font-semibold text-sky-700 bg-sky-50 border border-sky-100 px-3 py-1.5 rounded-lg self-start sm:self-center whitespace-nowrap inline-flex items-center gap-1.5">
            {isRunning && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            <span>{getStatusLabel(project.status)}</span>
          </span>
        </div>

        {/* Part 2 Start / Audio Extraction Controls */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-slate-100">
          <button
            type="button"
            disabled={isRunning || actionLoading}
            onClick={() => void handleStartPart2()}
            className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs md:text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
          >
            {isRunning ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : project.status === 'error' || project.status === 'blocked' ? (
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4" aria-hidden="true" />
            )}
            <span>
              {isRunning
                ? 'Part 2 လုပ်ဆောင်နေသည်...'
                : project.status === 'error' || project.status === 'blocked'
                  ? 'Part 2 ပြန်လည်စတင်မည်'
                  : 'AI စိစစ်မှုနှင့် Voiceover စတင်မည်'}
            </span>
          </button>

          <button
            type="button"
            disabled={isRunning || actionLoading}
            onClick={() => void handleExtractAudioOnly()}
            className="min-h-[44px] px-4 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 text-slate-700 text-xs md:text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
          >
            <FileAudio className="w-4 h-4 text-sky-600" aria-hidden="true" />
            <span>
              {extractStage?.status === 'failed'
                ? 'အသံခွဲထုတ်မှု ပြန်ကြိုးစားမည်'
                : 'အသံဖိုင် ခွဲထုတ်မည်'}
            </span>
          </button>
        </div>

        {/* Live Status & Extraction Progress Bar */}
        {(isRunning || project.statusNote) && (
          <div className="rounded-xl bg-sky-50/70 border border-sky-100 p-3.5 space-y-2">
            <p className="text-xs md:text-sm text-sky-950 font-medium">
              {project.statusNote}
            </p>
            {extractStage &&
              extractStage.status === 'in_progress' &&
              typeof extractStage.progressCurrent === 'number' && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono text-sky-800">
                    <span>FFmpeg Audio Extraction</span>
                    <span>{extractStage.progressCurrent}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-sky-100 overflow-hidden">
                    <div
                      className="h-full bg-sky-600 transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.max(4, extractStage.progressCurrent))}%`,
                      }}
                    />
                  </div>
                </div>
              )}
          </div>
        )}

        {(actionError || project.errorMessage) && (
          <div
            role="alert"
            className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs md:text-sm text-red-800 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{actionError || project.errorMessage}</span>
            </div>
            {!isRunning && (
              <button
                type="button"
                onClick={() => void handleStartPart2()}
                className="shrink-0 text-xs font-semibold text-red-700 hover:text-red-900 underline"
              >
                ပြန်ကြိုးစားမည်
              </button>
            )}
          </div>
        )}

        {/* Part 2 Pipeline Stage Breakdown */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
          {part2Stages.map((stage) => (
            <div
              key={stage.id}
              className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 truncate">
                  {getPipelineStageLabel(stage.id, stage.label)}
                </span>
                {stage.status === 'completed' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-sky-600 shrink-0" aria-hidden="true" />
                ) : stage.status === 'in_progress' ? (
                  <Loader2 className="w-3.5 h-3.5 text-sky-600 animate-spin shrink-0" aria-hidden="true" />
                ) : stage.status === 'failed' || stage.status === 'blocked' ? (
                  <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" aria-hidden="true" />
                ) : null}
              </div>
              <p className="text-[11px] text-slate-500 line-clamp-2">{stage.detail}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-5">
          <PreparationChecksCard
            report={prepReport}
            loading={prepLoading}
            error={prepError}
            onRefresh={() => void loadPreparation(project.id)}
          />

          {/* AI Service Readiness */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-5 h-5 text-sky-600 shrink-0" aria-hidden="true" />
                <div>
                  <h2 className="text-sm md:text-base font-semibold text-slate-900">
                    AI စိစစ်ရေး ချိတ်ဆက်မှု
                  </h2>
                  <p className="text-xs text-slate-500">
                    AssemblyAI Universal-2 နှင့် Groq
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="min-h-[38px] px-3 rounded-xl bg-slate-50 hover:bg-sky-50 border border-slate-200 text-xs font-medium text-sky-700 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                <span>ဆက်တင်</span>
              </button>
            </div>

            <div className="divide-y divide-slate-100 text-xs md:text-sm">
              <div className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">AssemblyAI Universal-2</p>
                  <p className="text-xs text-slate-500">
                    {assemblyOk
                      ? `Key သိမ်းထားပြီး (${settingsStatus?.assemblyAi.keyStatus.maskedHint})`
                      : 'AssemblyAI API Key မထည့်သွင်းရသေးပါ'}
                  </p>
                </div>
                {assemblyOk ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>အသင့်</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600">
                    <XCircle className="w-4 h-4" aria-hidden="true" />
                    <span>မရှိသေး</span>
                  </span>
                )}
              </div>

              <div className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">
                    Groq ({settingsStatus?.groq.selectedModel ?? 'llama-3.3-70b-versatile'})
                  </p>
                  <p className="text-xs text-slate-500">
                    {groqOk
                      ? `Key သိမ်းထားပြီး (${settingsStatus?.groq.keyStatus.maskedHint})`
                      : 'Groq API Key မထည့်သွင်းရသေးပါ'}
                  </p>
                </div>
                {groqOk ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>အသင့်</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600">
                    <XCircle className="w-4 h-4" aria-hidden="true" />
                    <span>မရှိသေး</span>
                  </span>
                )}
              </div>
            </div>
          </section>
        </div>

        <div className="lg:col-span-7 space-y-5">
          {/* Movie Story Understanding (Groq) */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm md:text-base font-semibold text-slate-900">
                AI ဇာတ်လမ်း နားလည်မှုနှင့် ဇာတ်ကောင်များ
              </h2>
              {project.storyAnalysis && (
                <span className="text-xs font-mono text-sky-800 bg-sky-50 border border-sky-100 px-2.5 py-1 rounded-lg">
                  Dialogue {project.storyAnalysis.importantDialogueCount} ခု · ဇာတ်ကောင်{' '}
                  {project.storyAnalysis.characters.length} ဦး
                </span>
              )}
            </div>

            {project.storySummary ? (
              <div className="space-y-3">
                <div className="rounded-xl bg-sky-50/70 border border-sky-100 p-3.5 space-y-1">
                  <p className="text-xs font-semibold text-sky-900">ဇာတ်လမ်းအကျဉ်း</p>
                  <p className="text-xs md:text-sm text-slate-800 leading-relaxed">
                    {project.storySummary}
                  </p>
                </div>

                {project.storyAnalysis?.sceneConnections && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1">
                    <p className="text-xs font-semibold text-slate-700">
                      Scene အချိတ်အဆက်
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {project.storyAnalysis.sceneConnections}
                    </p>
                  </div>
                )}

                {project.characterVoices?.length ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
                      <span>ဇာတ်ကောင်များနှင့် Nara Mini v1 အသံသတ်မှတ်ချက်</span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {project.characterVoices.map((cv) => (
                        <div
                          key={cv.speakerId}
                          className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-semibold text-slate-900">
                                {cv.characterLabel} (Speaker {cv.speakerId})
                              </p>
                              <p className="text-slate-600">
                                {[cv.role, cv.relationship].filter(Boolean).join(' · ') || 'ဇာတ်ကောင်'}
                              </p>
                            </div>
                          </div>
                          <select
                            aria-label={`${cv.characterLabel} အသံရွေးချယ်မှု`}
                            disabled={isRunning}
                            value={cv.voiceId}
                            onChange={(e) =>
                              void handleCharacterVoiceChange(cv.speakerId, e.target.value)
                            }
                            className="w-full min-h-[38px] rounded-lg bg-white border border-slate-300 px-2.5 text-xs font-medium text-slate-800 focus:border-sky-500 focus:outline-none"
                          >
                            {voices.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.label} ({v.id})
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : project.storyAnalysis?.characters?.length ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
                      <span>ဇာတ်ကောင်များ</span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {project.storyAnalysis.characters.map((ch, idx) => (
                        <div
                          key={`${ch.label}-${idx}`}
                          className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-xs space-y-0.5"
                        >
                          <p className="font-semibold text-slate-900">
                            {ch.label}
                            {ch.speakerId ? ` (Speaker ${ch.speakerId})` : ''}
                          </p>
                          <p className="text-slate-600">{ch.role}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-xs md:text-sm text-slate-500 leading-relaxed">
                အပေါ်ရှိ “AI စိစစ်မှုနှင့် Voiceover စတင်မည်” ခလုတ်ကို နှိပ်ပါက AssemblyAI နှင့် Groq မှ ရုပ်ရှင်ဇာတ်လမ်း၊ ဇာတ်ကောင်နှင့် Scene အချိတ်အဆက်အစစ်များကို ဤနေရာတွင် ဖော်ပြပေးပါမည်။
              </p>
            )}
          </section>

          {/* AssemblyAI Chronological Transcript */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm md:text-base font-semibold text-slate-900">
                AssemblyAI စကားပြောစာသား မှတ်တမ်း
              </h2>
              {project.transcript && (
                <span className="text-xs font-mono text-slate-500">
                  {project.transcript.languageCode
                    ? `ဘာသာစကား: ${project.transcript.languageCode} · `
                    : ''}
                  {project.transcript.utterances.length} utterances ·{' '}
                  {project.transcript.words.length} words
                </span>
              )}
            </div>

            {project.transcript?.utterances?.length ? (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {project.transcript.utterances.map((utt) => (
                  <div
                    key={utt.id}
                    className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 font-mono">
                      <span>
                        {formatTimestampPrecise(utt.startSeconds)} →{' '}
                        {formatTimestampPrecise(utt.endSeconds)}
                      </span>
                      {utt.speakerId && (
                        <span className="font-semibold text-sky-700">
                          Speaker {utt.speakerId}
                        </span>
                      )}
                    </div>
                    <p className="text-xs md:text-sm text-slate-800">{utt.text}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs md:text-sm text-slate-500 leading-relaxed">
                AssemblyAI Universal-2 စကားပြောစာသား အပိုင်းများ မရှိသေးပါ။ Part 2 စတင်ပြီးချိန်တွင် Speaker Labels နှင့် အချိန်မှတ်တမ်းအတိအကျများ ပေါ်လာပါမည်။
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
