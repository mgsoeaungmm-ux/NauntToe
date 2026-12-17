import {useEffect, useState} from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Film,
  Settings,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {PreparationChecksCard} from '../components/PreparationChecksCard';
import {StudioStepBar} from '../components/StudioStepBar';
import {fetchPreparationChecks, resolveApiUrl} from '../lib/api';
import {
  formatDuration,
  formatFileSize,
  formatTimestampPrecise,
  getStatusLabel,
} from '../lib/format';
import type {
  PreparationReport,
  RecapProject,
  ScreenId,
  SettingsStatusResponse,
} from '../types/recap';

interface MovieAnalysisPageProps {
  project: RecapProject | null;
  settingsStatus: SettingsStatusResponse | null;
  onNavigate: (screen: ScreenId) => void;
}

export function MovieAnalysisPage({
  project,
  settingsStatus,
  onNavigate,
}: MovieAnalysisPageProps) {
  const [prepReport, setPrepReport] = useState<PreparationReport | null>(null);
  const [prepLoading, setPrepLoading] = useState(false);
  const [prepError, setPrepError] = useState<string | null>(null);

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

  return (
    <div className="space-y-6">
      <StudioStepBar activeScreen="analysis" onNavigate={onNavigate} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">
            ဇာတ်လမ်း စိစစ်မှု
          </h1>
          <p className="text-xs md:text-sm text-slate-500">
            ဗီဒီယို ပြင်ဆင်မှု စစ်ဆေးချက်များနှင့် AI စိစစ်ရေး အသင့်ဖြစ်မှု အခြေအနေ။
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('script')}
          className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs md:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <span>စာသားတည်းဖြတ်မှုသို့</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Selected Project Summary */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 md:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
        <span className="text-xs font-semibold text-sky-700 bg-sky-50 border border-sky-100 px-3 py-1.5 rounded-lg self-start sm:self-center whitespace-nowrap">
          {getStatusLabel(project.status)}
        </span>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6">
          <PreparationChecksCard
            report={prepReport}
            loading={prepLoading}
            error={prepError}
            onRefresh={() => void loadPreparation(project.id)}
          />
        </div>

        <div className="lg:col-span-6 space-y-5">
          {/* AI Service Readiness */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-5 h-5 text-sky-600 shrink-0" aria-hidden="true" />
                <div>
                  <h2 className="text-sm md:text-base font-semibold text-slate-900">
                    AI စိစစ်ရေး ချိတ်ဆက်မှု အခြေအနေ
                  </h2>
                  <p className="text-xs text-slate-500">
                    AssemblyAI (စကားပြောစာသား) နှင့် Groq (ဇာတ်လမ်းစိစစ်ခြင်း)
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
                  <p className="font-medium text-slate-900">AssemblyAI Transcription</p>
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
                    Groq Story &amp; Recap ({settingsStatus?.groq.selectedModel ?? 'llama-3.3-70b-versatile'})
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

          {/* Real Transcript / Summary Display (No Fake Results) */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <h2 className="text-sm md:text-base font-semibold text-slate-900">
              စကားပြောစာသားနှင့် ဇာတ်လမ်းအနှစ်ချုပ်
            </h2>

            {project.storySummary && (
              <div className="rounded-xl bg-sky-50/70 border border-sky-100 p-3.5 space-y-1">
                <p className="text-xs font-semibold text-sky-900">ဇာတ်လမ်းအကျဉ်း</p>
                <p className="text-xs md:text-sm text-slate-800 leading-relaxed">
                  {project.storySummary}
                </p>
              </div>
            )}

            {project.transcript?.utterances?.length ? (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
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
                      {utt.speakerId && <span>Speaker {utt.speakerId}</span>}
                    </div>
                    <p className="text-xs md:text-sm text-slate-800">{utt.text}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs md:text-sm text-slate-600 leading-relaxed">
                Part 1 အဆင့်တွင် ဗီဒီယိုဖိုင် စစ်ဆေးခြင်း၊ Thumbnail ထုတ်ယူခြင်းနှင့် API ချိတ်ဆက်မှု ပြင်ဆင်ခြင်းများကို ဆောင်ရွက်ပေးထားပါသည်။
                AssemblyAI ဖြင့် အသံစာသားခွဲထုတ်မှုနှင့် Groq ဖြင့် ဇာတ်လမ်းစိစစ်မှု ရလဒ်အစစ်များသည် Part 2 လုပ်ငန်းစဉ် စတင်ပြီးမှသာ ဤနေရာတွင် ပေါ်လာပါမည်။
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
