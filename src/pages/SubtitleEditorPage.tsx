import {useEffect, useRef, useState} from 'react';
import {
  ArrowRight,
  Captions,
  Download,
  Film,
} from 'lucide-react';
import {StudioStepBar} from '../components/StudioStepBar';
import {
  fetchSubtitlesText,
  resolveApiUrl,
  updateProjectApi,
} from '../lib/api';
import {
  computeRenderedVideoRect,
  computeSubtitleMetrics,
  wrapMyanmarSubtitleLinesShared,
} from '../../shared/subtitleLayout';
import {convertUnicodeToZawgyiSafe} from '../../shared/zawgyi';
import type {
  RecapProject,
  ScreenId,
  StudioSettings,
  SubtitleColor,
  SubtitleFontSize,
} from '../types/recap';

interface SubtitleEditorPageProps {
  project: RecapProject | null;
  settings: StudioSettings;
  onSettingsChange: (next: StudioSettings) => void;
  onProjectUpdated: (project: RecapProject) => void;
  onNavigate: (screen: ScreenId) => void;
}

const SUBTITLE_COLORS: Array<{value: SubtitleColor; label: string}> = [
  {value: '#FFFFFF', label: 'အဖြူ'},
  {value: '#FACC15', label: 'အဝါနု'},
  {value: '#67E8F9', label: 'မိုးပြာနု'},
];

const SUBTITLE_SIZES: Array<{value: SubtitleFontSize; label: string}> = [
  {value: 'small', label: 'အသေး'},
  {value: 'medium', label: 'အလတ်'},
  {value: 'large', label: 'အကြီး'},
];

export function SubtitleEditorPage({
  project,
  settings,
  onSettingsChange,
  onProjectUpdated,
  onNavigate,
}: SubtitleEditorPageProps) {
  const previewBoxRef = useRef<HTMLDivElement | null>(null);
  const [boxSize, setBoxSize] = useState({width: 280, height: 420});
  const [playbackTime, setPlaybackTime] = useState(0);
  const [srtText, setSrtText] = useState<string | null>(null);

  useEffect(() => {
    const el = previewBoxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setBoxSize({width: rect.width, height: rect.height});
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [project?.id]);

  useEffect(() => {
    if (!project?.subtitleUrl) {
      setSrtText(null);
      return;
    }
    void fetchSubtitlesText(project.id)
      .then((text) => setSrtText(text))
      .catch(() => setSrtText(null));
  }, [project?.id, project?.subtitleUrl]);

  async function applySubtitlePatch(patch: Partial<StudioSettings>) {
    const next = {...settings, ...patch};
    onSettingsChange(next);
    if (!project) return;
    try {
      const updated = await updateProjectApi(project.id, {settings: next});
      onProjectUpdated(updated);
    } catch {
      // Keep local preview state smoothly
    }
  }

  if (!project) {
    return (
      <div className="space-y-6">
        <StudioStepBar activeScreen="subtitles" onNavigate={onNavigate} />
        <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-100 mx-auto flex items-center justify-center">
            <Film className="w-6 h-6 text-sky-600" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-slate-900">
              ပရောဂျက် မရွေးချယ်ရသေးပါ
            </h1>
            <p className="text-sm text-slate-500">
              စာတန်းထိုး ချိန်ညှိရန် ဗီဒီယိုတစ်ခု တင်ပါ သို့မဟုတ် မှတ်တမ်းမှ ဖွင့်ပါ။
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

  const vw = project.width && project.width > 0 ? project.width : 720;
  const vh = project.height && project.height > 0 ? project.height : 1280;

  const renderedRect = computeRenderedVideoRect(
    boxSize.width,
    boxSize.height,
    vw,
    vh,
  );
  const subtitleMetrics = computeSubtitleMetrics(
    renderedRect.width,
    renderedRect.height,
    settings.subtitleFontSize,
  );

  const matchingSegment = project.segments.find(
    (s) => playbackTime >= s.timelineStartSeconds && playbackTime <= s.timelineEndSeconds,
  );
  const rawSubtitle =
    matchingSegment?.burmeseText?.trim() ||
    project.segments[0]?.burmeseText?.trim() ||
    'မြန်မာစာတန်းထိုး နမူနာ ပြသမှု';

  // Zawgyi-One is used strictly for the video subtitle preview overlay, never app UI
  const wrappedZawgyi = convertUnicodeToZawgyiSafe(
    wrapMyanmarSubtitleLinesShared(
      rawSubtitle,
      subtitleMetrics.maxGraphemesPerLine,
      4,
    ),
  );

  return (
    <div className="space-y-6">
      <StudioStepBar activeScreen="subtitles" onNavigate={onNavigate} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">
            စာတန်းထိုး ချိန်ညှိခန်း
          </h1>
          <p className="text-xs md:text-sm text-slate-500">
            ဗီဒီယိုပေါ်တွင် ပေါ်မည့် စာတန်းထိုး အရွယ်အစားနှင့် အရောင်ကို ချိန်ညှိပါ။
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('preview')}
          className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs md:text-sm font-semibold inline-flex items-center gap-1.5"
        >
          <span>ဗီဒီယို အကြိုကြည့်မည်</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Frame Preview */}
        <section className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 p-4 flex justify-center">
          <div
            ref={previewBoxRef}
            style={{aspectRatio: `${vw} / ${vh}`}}
            className="relative w-full max-w-[340px] max-h-[60dvh] rounded-xl overflow-hidden bg-slate-100"
          >
            <video
              src={resolveApiUrl(project.videoUrl)}
              controls
              playsInline
              preload="metadata"
              onTimeUpdate={(e) => setPlaybackTime(e.currentTarget.currentTime)}
              className="w-full h-full object-contain block"
            />

            {settings.subtitlesEnabled && (
              <div
                style={{
                  left: `${renderedRect.left}px`,
                  top: `${renderedRect.top}px`,
                  width: `${renderedRect.width}px`,
                  height: `${renderedRect.height}px`,
                }}
                className="pointer-events-none absolute overflow-hidden"
              >
                <div
                  style={{
                    left: `${subtitleMetrics.marginXNorm * 100}%`,
                    right: `${subtitleMetrics.marginXNorm * 100}%`,
                    bottom: `${subtitleMetrics.marginBottomNorm * 100}%`,
                    maxHeight: '80%',
                  }}
                  className="absolute flex justify-center overflow-hidden"
                >
                  <span
                    style={{
                      color: settings.subtitleColor,
                      fontFamily: "'Zawgyi-One', sans-serif",
                      fontSize: `${subtitleMetrics.fontSizePx}px`,
                      lineHeight: subtitleMetrics.lineHeight,
                      paintOrder: 'stroke fill',
                      WebkitTextStroke: `${(subtitleMetrics.outlinePx * 1.9).toFixed(2)}px #000000`,
                      textShadow: `0 ${subtitleMetrics.shadowPx.toFixed(1)}px ${(subtitleMetrics.shadowPx * 2).toFixed(1)}px rgba(0, 0, 0, 0.75)`,
                    }}
                    className="max-w-full text-center whitespace-pre-line break-words select-none"
                  >
                    {wrappedZawgyi}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right: Subtitle Controls + SRT */}
        <div className="lg:col-span-6 space-y-5">
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Captions className="w-5 h-5 text-sky-600" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-900">
                  စာတန်းထိုး ဆက်တင်များ
                </h2>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.subtitlesEnabled}
                onClick={() =>
                  void applySubtitlePatch({
                    subtitlesEnabled: !settings.subtitlesEnabled,
                  })
                }
                className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold border transition-colors ${
                  settings.subtitlesEnabled
                    ? 'bg-sky-600 border-sky-600 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                {settings.subtitlesEnabled ? 'ဖွင့်ထားသည်' : 'ပိတ်ထားသည်'}
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-600">စာလုံး အရွယ်အစား</p>
              <div className="grid grid-cols-3 gap-2">
                {SUBTITLE_SIZES.map((opt) => {
                  const active = settings.subtitleFontSize === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        void applySubtitlePatch({subtitleFontSize: opt.value})
                      }
                      className={`min-h-[42px] rounded-xl text-xs font-semibold border transition-colors ${
                        active
                          ? 'bg-sky-50 border-sky-500 text-sky-800'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-sky-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-600">စာသား အရောင်</p>
              <div className="grid grid-cols-3 gap-2">
                {SUBTITLE_COLORS.map((opt) => {
                  const active = settings.subtitleColor === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        void applySubtitlePatch({subtitleColor: opt.value})
                      }
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold border inline-flex items-center justify-center gap-2 transition-colors ${
                        active
                          ? 'bg-sky-50 border-sky-500 text-sky-800'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-sky-300'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                        style={{backgroundColor: opt.value}}
                        aria-hidden="true"
                      />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900">SRT စာတန်းထိုး ဖိုင်</h2>
              {project.subtitleUrl && (
                <a
                  href={resolveApiUrl(project.subtitleUrl)}
                  download={`${project.title}.srt`}
                  className="text-xs font-semibold text-sky-700 hover:text-sky-600 inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>SRT ဒေါင်းလုဒ်</span>
                </a>
              )}
            </div>

            {srtText ? (
              <pre className="text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3 max-h-52 overflow-y-auto whitespace-pre-wrap">
                {srtText}
              </pre>
            ) : (
              <p className="text-xs text-slate-500 leading-relaxed">
                SRT စာတန်းထိုးဖိုင် မထုတ်လုပ်ရသေးပါ။ Recap စာသားနှင့် Voiceover ပြီးစီးချိန်တွင် SRT ဖိုင် ဖန်တီးပေးပါမည်။
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
