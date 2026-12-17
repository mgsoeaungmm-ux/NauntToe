import {
  ArrowRight,
  Film,
  FolderOpen,
  Plus,
  Settings,
} from 'lucide-react';
import {resolveApiUrl} from '../lib/api';
import {
  formatDuration,
  formatFileSize,
  formatRelativeDate,
  getStatusLabel,
} from '../lib/format';
import type {RecapProject, ScreenId} from '../types/recap';

interface DashboardPageProps {
  projects: RecapProject[];
  loading: boolean;
  onNewProject: () => void;
  onOpenProject: (project: RecapProject, targetScreen?: ScreenId) => void;
  onNavigate: (screen: ScreenId) => void;
}

const WORKFLOW_STEPS: Array<{
  num: string;
  screen: ScreenId;
  title: string;
  description: string;
}> = [
  {
    num: '01',
    screen: 'import',
    title: 'ဗီဒီယို ရွေးချယ်တင်ခြင်း (Video Import)',
    description: 'MP4, MOV သို့မဟုတ် MKV ဗီဒီယိုကို ဖုန်းမှ ရွေးချယ်ပြီး ကြာချိန်နှင့် Resolution စစ်ဆေးပါ။',
  },
  {
    num: '02',
    screen: 'analysis',
    title: 'ဇာတ်လမ်း စိစစ်ခြင်း (Movie Analysis)',
    description: 'AssemblyAI ဖြင့် စကားပြောစာသား ခွဲထုတ်ရန်နှင့် Groq ဖြင့် ဇာတ်လမ်းနားလည်ရန် ပြင်ဆင်ပါ။',
  },
  {
    num: '03',
    screen: 'script',
    title: 'မြန်မာ Recap စာသား တည်းဖြတ်ခြင်း',
    description: 'မြန်မာဘာသာ Recap Script အပိုင်းများကို စစ်ဆေးပြင်ဆင် သိမ်းဆည်းပါ။',
  },
  {
    num: '04',
    screen: 'voiceover',
    title: 'အသံသွင်းခန်း (Voiceover Studio)',
    description: 'Nara Mini V1 ဖြင့် shoon, thazin, ko-banyar, htet-myat အသံများကို ရွေးချယ်ပါ။',
  },
  {
    num: '05',
    screen: 'subtitles',
    title: 'စာတန်းထိုး ချိန်ညှိခြင်း (Subtitle Editor)',
    description: 'စာလုံးအရွယ်အစား၊ အရောင်နှင့် စာတန်းထိုး ဖွင့်/ပိတ် ဆက်တင်များ ချိန်ညှိပါ။',
  },
  {
    num: '06',
    screen: 'preview',
    title: 'ဗီဒီယို အကြိုကြည့်ရှုခြင်း (Video Preview)',
    description: 'Render မလုပ်မီ ဗီဒီယိုနှင့် စာတန်းထိုး အနေအထားကို ကြိုတင်စစ်ဆေးပါ။',
  },
  {
    num: '07',
    screen: 'export',
    title: 'Render & MP4 Export',
    description: 'နောက်ဆုံး MP4 ဖန်တီးမှု အခြေအနေကို စစ်ဆေးပြီး ဖိုင်ဒေါင်းလုဒ်လုပ်ပါ။',
  },
];

export function DashboardPage({
  projects,
  loading,
  onNewProject,
  onOpenProject,
  onNavigate,
}: DashboardPageProps) {
  const recentProjects = projects.slice(0, 4);
  const completedCount = projects.filter((p) => p.status === 'completed').length;

  return (
    <div className="space-y-8">
      {/* Clean White & Soft Sky Blue Hero */}
      <section className="rounded-2xl bg-sky-50/70 border border-sky-100 p-6 md:p-9">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="max-w-2xl space-y-4">
            <div className="space-y-1.5">
              <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-slate-900 text-balance">
                NT <span className="text-sky-600">Recap</span>
              </h1>
              <p className="text-sm md:text-base font-medium text-sky-900">
                မြန်မာ AI ရုပ်ရှင်အနှစ်ချုပ် Android စတူဒီယို
              </p>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed max-w-xl">
              ရုပ်ရှင်ဗီဒီယို တင်ခြင်းမှစ၍ ဇာတ်လမ်းစိစစ်ခြင်း၊ မြန်မာစာသား တည်းဖြတ်ခြင်း၊
              Nara Mini V1 အသံသွင်းခြင်း၊ စာတန်းထိုးထည့်ခြင်းနှင့် MP4 ထုတ်ယူခြင်းအထိ တစ်နေရာတည်းတွင် လုပ်ဆောင်နိုင်ပါသည်။
            </p>

            <div className="pt-1 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onNewProject}
                className="min-h-[48px] px-6 rounded-xl bg-sky-600 hover:bg-sky-500 active:bg-sky-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-sky-600"
              >
                <Plus className="w-4 h-4 text-sky-100" aria-hidden="true" />
                <span>ပရောဂျက်အသစ်</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="min-h-[48px] px-5 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 hover:border-sky-200 text-slate-700 text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-sky-600"
              >
                <Settings className="w-4 h-4 text-sky-600" aria-hidden="true" />
                <span>App ဆက်တင်</span>
              </button>
            </div>
          </div>

          {/* Clean Project Count Summary */}
          <div className="grid grid-cols-2 gap-3 sm:max-w-xs lg:w-72 shrink-0">
            <div className="rounded-2xl bg-white border border-sky-100 p-4 space-y-1">
              <p className="text-xs text-slate-500">စုစုပေါင်း ပရောဂျက်</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {loading ? '--' : projects.length}
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-sky-100 p-4 space-y-1">
              <p className="text-xs text-slate-500">ပြီးစီးပြီး MP4</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-sky-600">
                {loading ? '--' : completedCount}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Recent Projects */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base md:text-lg font-semibold text-slate-900">
            မကြာသေးမီက ပရောဂျက်များ
          </h2>
          {projects.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs md:text-sm font-medium text-sky-700 hover:text-sky-600 min-h-[44px] inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>မှတ်တမ်းအားလုံး</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {loading ? (
          <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
            {[0, 1].map((idx) => (
              <div key={idx} className="p-4 flex items-center justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-44 bg-slate-100 rounded" />
                  <div className="h-3 w-64 bg-slate-100 rounded" />
                </div>
                <div className="h-9 w-20 bg-slate-100 rounded-lg" />
              </div>
            ))}
          </div>
        ) : recentProjects.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-6 md:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center shrink-0">
                <FolderOpen className="w-5 h-5 text-sky-600" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900">
                  ပရောဂျက်များ မရှိသေးပါ
                </p>
                <p className="text-xs md:text-sm text-slate-500">
                  ပထမဆုံး ပရောဂျက်စတင်ရန် MP4, MOV သို့မဟုတ် MKV ဗီဒီယိုတစ်ခု တင်ပါ။
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onNewProject}
              className="min-h-[44px] px-4 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-sm font-medium whitespace-nowrap self-start sm:self-center"
            >
              ဗီဒီယို တင်မည်
            </button>
          </div>
        ) : (
          <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
            {recentProjects.map((project) => (
              <button
                key={project.id}
                type="button"
                onClick={() => onOpenProject(project, 'analysis')}
                className="w-full text-left p-4 md:px-5 flex items-center justify-between gap-4 hover:bg-sky-50/40 transition-colors min-h-[72px] first:rounded-t-2xl last:rounded-b-2xl focus-visible:outline-2 focus-visible:outline-sky-600"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  {project.thumbnailUrl ? (
                    <img
                      src={resolveApiUrl(project.thumbnailUrl)}
                      alt={project.title}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0 bg-slate-100"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center shrink-0">
                      <Film className="w-5 h-5 text-sky-600" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm md:text-base font-semibold text-slate-900 truncate">
                      {project.title}
                    </p>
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
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="font-sans text-sky-700 font-medium">
                        {getStatusLabel(project.status)}
                      </span>
                      <span className="mx-1.5 hidden sm:inline" aria-hidden="true">·</span>
                      <span className="hidden sm:inline font-sans">
                        {formatRelativeDate(project.updatedAt)}
                      </span>
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-sky-700 whitespace-nowrap shrink-0">
                  ဖွင့်မည်
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Clear Step-by-Step Workflow List */}
      <section className="space-y-3.5">
        <div>
          <h2 className="text-base md:text-lg font-semibold text-slate-900">
            လုပ်ဆောင်ရန် အဆင့်များ
          </h2>
          <p className="text-xs md:text-sm text-slate-500">
            အဆင့်တစ်ခုချင်းစီကို နှိပ်၍ သက်ဆိုင်ရာ စာမျက်နှာသို့ တိုက်ရိုက်သွားနိုင်ပါသည်။
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
          {WORKFLOW_STEPS.map((step) => (
            <button
              key={step.num}
              type="button"
              onClick={() => onNavigate(step.screen)}
              className="w-full text-left px-4 py-3.5 md:px-5 flex items-center justify-between gap-4 hover:bg-sky-50/40 transition-colors first:rounded-t-2xl last:rounded-b-2xl"
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <span className="text-xs font-mono font-semibold text-sky-700 pt-0.5 shrink-0">
                  {step.num}.
                </span>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold text-slate-900">
                    {step.title}
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {step.description}
                  </p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
