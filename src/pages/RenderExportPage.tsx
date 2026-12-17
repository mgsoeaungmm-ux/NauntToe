import {useEffect, useState} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Film,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {PreparationChecksCard} from '../components/PreparationChecksCard';
import {StickyVideoPreview} from '../components/StickyVideoPreview';
import {StudioStepBar} from '../components/StudioStepBar';
import {
  buildFinalMp4DownloadName,
  fetchPreparationChecks,
  renderProjectApi,
  resolveApiUrl,
  verifyAndDownloadFinalMp4,
  type DownloadResultInfo,
} from '../lib/api';
import {
  formatDuration,
  formatFileSize,
  getPipelineStageLabel,
  getStatusLabel,
  getSubtitleFontSizeLabel,
  getSubtitleOutlineLabel,
  getSubtitlePositionLabel,
  isProjectActiveProcessing,
} from '../lib/format';
import type {
  NaraVoiceOption,
  PipelineStageStatus,
  PreparationReport,
  RecapProject,
  ScreenId,
} from '../types/recap';

interface RenderExportPageProps {
  project: RecapProject | null;
  voices: NaraVoiceOption[];
  onProjectUpdated: (project: RecapProject) => void;
  onNavigate: (screen: ScreenId) => void;
}

function StageIcon({status}: {status: PipelineStageStatus}) {
  if (status === 'completed') {
    return <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />;
  }
  if (status === 'in_progress') {
    return (
      <Loader2
        className="w-4 h-4 text-sky-600 animate-spin shrink-0 mt-0.5"
        aria-hidden="true"
      />
    );
  }
  if (status === 'failed' || status === 'blocked') {
    return <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" aria-hidden="true" />;
  }
  return <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />;
}

export function RenderExportPage({
  project,
  voices,
  onProjectUpdated,
  onNavigate,
}: RenderExportPageProps) {
  const [prepReport, setPrepReport] = useState<PreparationReport | null>(null);
  const [prepLoading, setPrepLoading] = useState(false);
  const [prepError, setPrepError] = useState<string | null>(null);

  const [startingRender, setStartingRender] = useState(false);
  const [renderRequestError, setRenderRequestError] = useState<string | null>(null);

  const [downloading, setDownloading] = useState(false);
  const [downloadPercent, setDownloadPercent] = useState(0);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloadResult, setDownloadResult] = useState<DownloadResultInfo | null>(null);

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
    setDownloadResult(null);
    setDownloadError(null);
    setDownloadPercent(0);
    setRenderRequestError(null);
  }, [project?.id]);

  if (!project) {
    return (
      <div className="space-y-6">
        <StudioStepBar activeScreen="export" onNavigate={onNavigate} />
        <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-100 mx-auto flex items-center justify-center">
            <Film className="w-6 h-6 text-sky-600" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-slate-900">
              ပရောဂျက် မရွေးချယ်ရသေးပါ
            </h1>
            <p className="text-sm text-slate-500">
              Render &amp; Export စာမျက်နှာကို အသုံးပြုရန် ဗီဒီယိုတစ်ခု တင်ပါ။
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('import')}
            className="min-h-[44px] px-5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold"
          >
            ဗီဒီယို တင်မည်
          </button>
        </div>
      </div>
    );
  }

  const isActiveProcessing = isProjectActiveProcessing(project.status);
  const isRendering = project.status === 'rendering';
  const hasFinalMp4 =
    project.status === 'completed' && Boolean(project.finalMp4Url);
  const canStartRender =
    !isActiveProcessing &&
    !startingRender &&
    Boolean(project.combinedVoiceoverUrl) &&
    (project.status === 'ready_for_render' ||
      project.status === 'completed' ||
      project.status === 'error');

  const voiceLabel =
    voices.find((v) => v.id === project.settings.voiceId)?.label ??
    project.settings.voiceId;

  const suggestedExportName = buildFinalMp4DownloadName(project.title);

  async function handleStartRender() {
    if (!project || startingRender || isActiveProcessing) return;
    setStartingRender(true);
    setRenderRequestError(null);
    setDownloadResult(null);
    try {
      const res = await renderProjectApi(project.id, project.settings);
      onProjectUpdated(res.project);
    } catch (err) {
      setRenderRequestError(
        err instanceof Error
          ? err.message
          : 'MP4 Render စတင်၍မရပါ။',
      );
    } finally {
      setStartingRender(false);
    }
  }

  async function handleDownloadMp4() {
    if (!project?.finalDownloadUrl || downloading) return;
    setDownloading(true);
    setDownloadError(null);
    setDownloadResult(null);
    setDownloadPercent(0);
    try {
      const result = await verifyAndDownloadFinalMp4(
        project.finalDownloadUrl,
        suggestedExportName,
        {
          onProgress: (pct) => {
            setDownloadPercent(pct);
          },
        },
      );
      setDownloadResult(result);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'MP4 ဒေါင်းလုဒ် မအောင်မြင်ပါ။',
      );
    } finally {
      setDownloading(false);
    }
  }

  const renderStageIds = new Set([
    'prepare_video',
    'sync_voiceover',
    'render_subtitles',
    'encode_mp4',
    'validate_mp4',
  ]);
  const renderStages = project.pipelineStages.filter((s) =>
    renderStageIds.has(s.id),
  );
  const activeStage =
    project.pipelineStages.find((s) => s.status === 'in_progress') ?? null;

  let renderProgressPct = 0;
  if (hasFinalMp4) {
    renderProgressPct = 100;
  } else if (project.status === 'rendering' && renderStages.length > 0) {
    const completedCount = renderStages.filter((s) => s.status === 'completed').length;
    const encodeStage = renderStages.find((s) => s.id === 'encode_mp4');
    if (
      encodeStage?.status === 'in_progress' &&
      typeof encodeStage.progressCurrent === 'number' &&
      typeof encodeStage.progressTotal === 'number' &&
      encodeStage.progressTotal > 0
    ) {
      const encodeFraction = Math.min(
        1,
        Math.max(0, encodeStage.progressCurrent / encodeStage.progressTotal),
      );
      renderProgressPct = Math.round(35 + encodeFraction * 55);
    } else {
      renderProgressPct = Math.min(
        95,
        Math.max(8, Math.round((completedCount / renderStages.length) * 100)),
      );
    }
  } else if (project.pipelineStages.length > 0) {
    const doneAll = project.pipelineStages.filter((s) => s.status === 'completed').length;
    renderProgressPct = Math.round((doneAll / project.pipelineStages.length) * 100);
  }

  const renderProgressLabel =
    activeStage?.detail ||
    (activeStage ? getPipelineStageLabel(activeStage.id, activeStage.label) : '') ||
    project.statusNote ||
    'လုပ်ဆောင်နေသည်...';

  return (
    <div className="space-y-6">
      <StudioStepBar activeScreen="export" onNavigate={onNavigate} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">
            Render နှင့် Export (720×1280 MP4)
          </h1>
          <p className="text-xs md:text-sm text-slate-500">
            {project.title} — {getStatusLabel(project.status)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sticky 9:16 Video Preview — remains anchored at top while inspecting render/export settings */}
        <section className="sticky top-[54px] md:top-[76px] z-20 lg:col-span-5">
          <StickyVideoPreview
            project={project}
            settings={project.settings}
            preferFinalMp4
            sticky={false}
            fallbackSampleText="မြန်မာ Unicode စာတန်းထိုး နမူနာ ပြသမှု"
          />
        </section>

        {/* Right Column: Render Trigger, Progress, FFprobe Validation, Export & Stages */}
        <div className="lg:col-span-7 space-y-5">
          {(renderRequestError || project.status === 'error') && (
            <div
              role="alert"
              className="rounded-2xl bg-red-50 border border-red-200 p-4 text-xs md:text-sm text-red-800 space-y-2.5"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="break-words">
                  {renderRequestError || project.errorMessage || 'Render လုပ်ဆောင်စဉ် အမှားဖြစ်ပေါ်ပါသည်။'}
                </span>
              </div>
              {canStartRender && (
                <button
                  type="button"
                  onClick={() => void handleStartRender()}
                  className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Render ပြန်လည်ကြိုးစားမည်</span>
                </button>
              )}
            </div>
          )}

          {downloadError && (
            <div
              role="alert"
              className="rounded-2xl bg-red-50 border border-red-200 p-4 text-xs md:text-sm text-red-800 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="break-words">{downloadError}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleDownloadMp4()}
                className="min-h-[38px] px-3.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>ထပ်မံဒေါင်းလုဒ်မည်</span>
              </button>
            </div>
          )}

          {/* Render Action & Progress Box */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-slate-900">
                  {hasFinalMp4
                    ? 'နောက်ဆုံး 720×1280 MP4 အသင့်ဖြစ်ပါပြီ'
                    : isRendering
                      ? 'FFmpeg ဖြင့် MP4 Render လုပ်ဆောင်နေပါသည်'
                      : project.status === 'ready_for_render'
                        ? 'MP4 Render စတင်ရန် အဆင်သင့်ဖြစ်ပါပြီ'
                        : 'Part 2 AI Voiceover နှင့် စာတန်းထိုး ပြီးစီးရန် လိုအပ်ပါသည်'}
                </h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  720×1280 (9:16) · H.264 (yuv420p) · AAC AI Voiceover Only · မူရင်းဗီဒီယိုအသံ ဖယ်ရှားပြီး · Noto Sans Myanmar Unicode
                </p>
              </div>

              {canStartRender && (
                <button
                  type="button"
                  disabled={!canStartRender}
                  onClick={() => void handleStartRender()}
                  className="min-h-[46px] px-5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50 whitespace-nowrap"
                >
                  {startingRender ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : hasFinalMp4 ? (
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>
                    {startingRender
                      ? 'စတင်နေသည်...'
                      : hasFinalMp4
                        ? 'ပြန်လည် Render မည်'
                        : '720×1280 MP4 Render စတင်မည်'}
                  </span>
                </button>
              )}
            </div>

            {isActiveProcessing && (
              <div className="rounded-xl bg-sky-50/70 border border-sky-200 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-3 text-xs font-semibold text-sky-900">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="w-4 h-4 text-sky-600 animate-spin" aria-hidden="true" />
                    <span>{renderProgressLabel}</span>
                  </span>
                  <span className="font-mono">{renderProgressPct}%</span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-sky-100 overflow-hidden">
                  <div
                    className="h-full bg-sky-600 transition-all duration-300"
                    style={{width: `${renderProgressPct}%`}}
                  />
                </div>
              </div>
            )}

            {hasFinalMp4 && (
              <div className="rounded-xl bg-sky-50/70 border border-sky-200 p-4 space-y-4">
                <div className="flex items-start gap-2.5 text-xs md:text-sm font-medium text-sky-950">
                  <ShieldCheck className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    FFprobe စစ်ဆေးမှု အောင်မြင်ပြီး နောက်ဆုံး 720×1280 MP4 ဗီဒီယို ထုတ်လုပ်ပြီးပါပြီ။
                  </span>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs bg-white rounded-xl border border-sky-100 p-3.5">
                  <div>
                    <dt className="text-slate-500">Resolution &amp; Aspect</dt>
                    <dd className="font-mono font-semibold text-slate-900 mt-0.5">
                      {project.finalWidth ?? 720}×{project.finalHeight ?? 1280} (9:16)
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Video Codec &amp; Pixel</dt>
                    <dd className="font-mono font-semibold text-slate-900 mt-0.5">
                      {(project.finalVideoCodec ?? 'h264').toUpperCase()} · {project.finalPixFmt ?? 'yuv420p'}
                      {project.finalFps ? ` · ${project.finalFps} fps` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Audio Track</dt>
                    <dd className="font-medium text-slate-900 mt-0.5">
                      {(project.finalAudioCodec ?? 'aac').toUpperCase()} · AI Voiceover Only (မူရင်းအသံ ပိတ်ထားပြီး)
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">ဖိုင်အရွယ်အစား နှင့် ကြာချိန်</dt>
                    <dd className="font-mono font-semibold text-slate-900 mt-0.5">
                      {project.finalFileSize ? formatFileSize(project.finalFileSize) : '--'}
                      {' · '}
                      {project.finalVideoDurationSeconds
                        ? formatDuration(project.finalVideoDurationSeconds)
                        : '--:--'}
                    </dd>
                  </div>
                </dl>

                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-slate-600">
                      <span className="text-slate-500">သိမ်းဆည်းမည့် ဖိုင်အမည် — </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {suggestedExportName}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={downloading}
                      onClick={() => void handleDownloadMp4()}
                      className="min-h-[46px] px-5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
                    >
                      {downloading ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>
                        {downloading
                          ? `ဒေါင်းလုဒ်ဆွဲနေသည် (${downloadPercent}%)`
                          : 'MP4 ဒေါင်းလုဒ်မည်'}
                      </span>
                    </button>
                  </div>

                  {downloading && (
                    <div className="space-y-1">
                      <div className="w-full h-2 rounded-full bg-sky-100 overflow-hidden">
                        <div
                          className="h-full bg-sky-600 transition-all duration-150"
                          style={{width: `${downloadPercent}%`}}
                        />
                      </div>
                      <p className="text-[11px] font-mono text-sky-800 text-right">
                        {downloadPercent}%
                      </p>
                    </div>
                  )}

                  {downloadResult && (
                    <div
                      role="status"
                      className="rounded-xl bg-white border border-sky-200 p-3 text-xs text-slate-700 space-y-1"
                    >
                      <p className="font-semibold text-sky-800 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-sky-600" aria-hidden="true" />
                        <span>
                          ဒေါင်းလုဒ် ပြီးဆုံးပါပြီ ({formatFileSize(downloadResult.bytes)})
                        </span>
                      </p>
                      <p className="text-slate-600 font-mono break-all">
                        သိမ်းဆည်းရာနေရာ — {downloadResult.saveLocationText}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Auxiliary Part 2 Downloads */}
            {(project.subtitleUrl || project.combinedVoiceoverUrl) && (
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {project.subtitleUrl && (
                  <a
                    href={resolveApiUrl(`${project.subtitleUrl}?download=1`)}
                    download={`${project.title}.srt`}
                    className="min-h-[38px] px-3.5 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
                    <span>SRT စာတန်းထိုး</span>
                  </a>
                )}
                {project.combinedVoiceoverUrl && (
                  <a
                    href={resolveApiUrl(project.combinedVoiceoverUrl)}
                    download={`${project.title}_voiceover.wav`}
                    className="min-h-[38px] px-3.5 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
                    <span>Voiceover WAV</span>
                  </a>
                )}
              </div>
            )}
          </section>

          <PreparationChecksCard
            report={prepReport}
            loading={prepLoading}
            error={prepError}
            onRefresh={() => void loadPreparation(project.id)}
          />

          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              သိမ်းဆည်းထားသော Studio ဆက်တင်များ
            </h2>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">အသံ (Nara Mini V1)</dt>
                <dd className="font-medium text-slate-900">{voiceLabel}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">စကားပြော အမြန်နှုန်း</dt>
                <dd className="font-mono text-slate-900">
                  {project.settings.speechSpeed.toFixed(2)}x
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">စာတန်းထိုး</dt>
                <dd className="text-slate-900">
                  {project.settings.subtitlesEnabled
                    ? `ဖွင့် (${getSubtitleFontSizeLabel(project.settings.subtitleFontSize)} · Outline ${getSubtitleOutlineLabel(project.settings.subtitleOutline)} · ${getSubtitlePositionLabel(project.settings.subtitlePosition)})`
                    : 'ပိတ်ထားသည်'}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
            <div className="px-4 py-3.5 md:px-5 border-b border-slate-200 bg-slate-50/70">
              <h2 className="text-sm md:text-base font-semibold text-slate-900">
                လုပ်ငန်းစဉ် အဆင့်များ (Pipeline Stages)
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {project.pipelineStages.map((stage, idx) => (
                <div
                  key={stage.id}
                  className="px-4 py-3 md:px-5 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <StageIcon status={stage.status} />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs md:text-sm font-medium text-slate-900">
                        {idx + 1}. {getPipelineStageLabel(stage.id, stage.label)}
                      </p>
                      <p className="text-xs text-slate-500 break-words">{stage.detail}</p>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                      stage.status === 'completed'
                        ? 'text-sky-700'
                        : stage.status === 'failed' || stage.status === 'blocked'
                          ? 'text-red-600'
                          : 'text-slate-500'
                    }`}
                  >
                    {stage.status === 'completed'
                      ? 'ပြီးဆုံး'
                      : stage.status === 'in_progress'
                        ? 'လုပ်ဆောင်နေ'
                        : stage.status === 'failed'
                          ? 'မအောင်မြင်'
                          : stage.status === 'blocked'
                            ? 'ရပ်တန့်နေ'
                            : 'စောင့်ဆိုင်းနေ'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
