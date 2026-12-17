import {ArrowRight, Captions, Film} from 'lucide-react';
import {StickyVideoPreview} from '../components/StickyVideoPreview';
import {StudioStepBar} from '../components/StudioStepBar';
import {formatDuration, formatFileSize} from '../lib/format';
import type {RecapProject, ScreenId, StudioSettings} from '../types/recap';

interface VideoPreviewPageProps {
  project: RecapProject | null;
  settings: StudioSettings;
  onNavigate: (screen: ScreenId) => void;
}

export function VideoPreviewPage({
  project,
  settings,
  onNavigate,
}: VideoPreviewPageProps) {
  if (!project) {
    return (
      <div className="space-y-6">
        <StudioStepBar activeScreen="preview" onNavigate={onNavigate} />
        <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-100 mx-auto flex items-center justify-center">
            <Film className="w-6 h-6 text-sky-600" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-slate-900">
              အကြိုကြည့်ရှုရန် ဗီဒီယို မရှိသေးပါ
            </h1>
            <p className="text-sm text-slate-500">
              ပရောဂျက် ဗီဒီယိုတစ်ခု တင်ပါ သို့မဟုတ် မှတ်တမ်းမှ ဖွင့်ပါ။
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

  const isFinalRendered =
    project.status === 'completed' && Boolean(project.finalMp4Url);

  return (
    <div className="space-y-6">
      <StudioStepBar activeScreen="preview" onNavigate={onNavigate} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">
            ဗီဒီယို အကြိုကြည့်ရှုမှု
          </h1>
          <p className="text-xs md:text-sm text-slate-500">
            {isFinalRendered
              ? '720×1280 MP4 Render ပြီးစီးသော နောက်ဆုံးဗီဒီယိုကို ကြည့်ရှုနေပါသည်။'
              : '9:16 ပြကွက်တွင် Nara Mini V1 Voiceover နှင့် Noto Sans Myanmar Unicode စာတန်းထိုး ချိန်ကိုက်မှုကို အကြိုစစ်ဆေးပါ။'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('subtitles')}
            className="min-h-[44px] px-3.5 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 text-slate-700 text-xs md:text-sm font-medium inline-flex items-center gap-1.5"
          >
            <Captions className="w-4 h-4 text-sky-600" aria-hidden="true" />
            <span>စာတန်းထိုး</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('export')}
            className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs md:text-sm font-semibold inline-flex items-center gap-1.5"
          >
            <span>Render &amp; Export (720×1280)</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <StickyVideoPreview
        project={project}
        settings={settings}
        preferFinalMp4
        sticky
        fallbackSampleText="မြန်မာ Unicode စာတန်းထိုး နမူနာ ပြသမှု"
      />

      <section className="rounded-2xl bg-white border border-slate-200 p-4 md:p-5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <span className="font-semibold text-slate-900">{project.title}</span>
        <div className="flex flex-wrap items-center gap-3 font-mono">
          <span>
            {project.width && project.height ? `${project.width}×${project.height}` : '--'}
          </span>
          <span>·</span>
          <span>{formatFileSize(project.fileSize)}</span>
          <span>·</span>
          <span>
            {project.durationSeconds > 0
              ? formatDuration(project.durationSeconds)
              : '--:--'}
          </span>
        </div>
      </section>
    </div>
  );
}
