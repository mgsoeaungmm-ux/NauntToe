import {useEffect, useState} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Film,
  Loader2,
  XCircle,
} from 'lucide-react';
import {PreparationChecksCard} from '../components/PreparationChecksCard';
import {StudioStepBar} from '../components/StudioStepBar';
import {
  fetchPreparationChecks,
  resolveApiUrl,
  verifyAndDownloadFinalMp4,
} from '../lib/api';
import {
  formatDuration,
  formatFileSize,
  getPipelineStageLabel,
  getStatusLabel,
  getSubtitleFontSizeLabel,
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
  onNavigate,
}: RenderExportPageProps) {
  const [prepReport, setPrepReport] = useState<PreparationReport | null>(null);
  const [prepLoading, setPrepLoading] = useState(false);
  const [prepError, setPrepError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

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

  const hasFinalMp4 =
    project.status === 'completed' && Boolean(project.finalMp4Url);
  const voiceLabel =
    voices.find((v) => v.id === project.settings.voiceId)?.label ??
    project.settings.voiceId;

  async function handleDownloadMp4() {
    if (!project?.finalDownloadUrl) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      const slug =
        project.title
          .normalize('NFKD')
          .replace(/[^\x20-\x7E]/g, '')
          .replace(/[^a-zA-Z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '') || 'nt_recap';
      await verifyAndDownloadFinalMp4(
        project.finalDownloadUrl,
        `${slug}_nt_recap.mp4`,
      );
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'MP4 ဒေါင်းလုဒ် မအောင်မြင်ပါ။',
      );
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="space-y-6">
      <StudioStepBar activeScreen="export" onNavigate={onNavigate} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">
            Render &amp; MP4 Export
          </h1>
          <p className="text-xs md:text-sm text-slate-500">
            {project.title} — {getStatusLabel(project.status)}
          </p>
        </div>
      </div>

      {downloadError && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs md:text-sm text-red-800 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{downloadError}</span>
        </div>
      )}

      {hasFinalMp4 && project.finalMp4Url ? (
        <section className="rounded-2xl bg-sky-50/70 border border-sky-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                နောက်ဆုံး MP4 ဗီဒီယို အသင့်ဖြစ်ပါပြီ
              </h2>
              <p className="text-xs text-slate-600 font-mono mt-0.5">
                {project.finalWidth && project.finalHeight
                  ? `${project.finalWidth}×${project.finalHeight}`
                  : '--'}
                {' · '}
                {project.finalFileSize ? formatFileSize(project.finalFileSize) : '--'}
                {' · '}
                {project.finalVideoDurationSeconds
                  ? formatDuration(project.finalVideoDurationSeconds)
                  : '--:--'}
              </p>
            </div>
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownloadMp4()}
              className="min-h-[46px] px-5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>{downloading ? 'စစ်ဆေးနေသည်...' : 'MP4 ဒေါင်းလုဒ်မည်'}</span>
            </button>
          </div>

          <video
            controls
            playsInline
            src={resolveApiUrl(project.finalMp4Url)}
            className="w-full max-h-[55dvh] rounded-xl bg-slate-100"
          />
        </section>
      ) : (
        <section className="rounded-2xl bg-sky-50/70 border border-sky-100 p-5 space-y-2">
          <h2 className="text-sm md:text-base font-semibold text-sky-950">
            Part 1 ပြင်ဆင်မှု အခြေအနေ
          </h2>
          <p className="text-xs md:text-sm text-sky-900/90 leading-relaxed">
            လက်ရှိ Part 1 အဆင့်တွင် ဗီဒီယိုဖိုင်၊ FFmpeg နှင့် API ဆက်တင် ပြင်ဆင်မှုများကို တိကျစွာ စစ်ဆေးသိမ်းဆည်းပေးထားပါသည်။
            နောက်ဆုံး MP4 Render နှင့် ဒေါင်းလုဒ်အစစ်သည် Part 2 နှင့် Part 3 လုပ်ငန်းစဉ်များ ပြီးဆုံးမှသာ ရရှိနိုင်ပါမည်။
          </p>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-5">
          <PreparationChecksCard
            report={prepReport}
            loading={prepLoading}
            error={prepError}
            onRefresh={() => void loadPreparation(project.id)}
          />

          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              သိမ်းဆည်းထားသော Render ဆက်တင်များ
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
                    ? `ဖွင့် (${getSubtitleFontSizeLabel(project.settings.subtitleFontSize)})`
                    : 'ပိတ်ထားသည်'}
                </dd>
              </div>
            </dl>
          </section>
        </div>

        <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 overflow-hidden">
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
  );
}
