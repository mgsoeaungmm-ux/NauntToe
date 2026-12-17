import {useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  ArrowRight,
  Captions,
  CheckCircle2,
  Download,
  Film,
  Plus,
  Save,
  Trash2,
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
import type {
  RecapProject,
  ScreenId,
  StudioSettings,
  SubtitleColor,
  SubtitleCueItem,
  SubtitleFontSize,
  SubtitleOutline,
  SubtitlePosition,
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

const SUBTITLE_OUTLINES: Array<{value: SubtitleOutline; label: string}> = [
  {value: 'thin', label: 'ပါး'},
  {value: 'medium', label: 'အလတ်'},
  {value: 'thick', label: 'ထူ'},
];

const SUBTITLE_POSITIONS: Array<{value: SubtitlePosition; label: string}> = [
  {value: 'top', label: 'အပေါ်'},
  {value: 'middle', label: 'အလယ်'},
  {value: 'bottom', label: 'အောက်'},
];

function createClientCueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cue_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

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
  const [draftCues, setDraftCues] = useState<SubtitleCueItem[]>([]);
  const [savingCues, setSavingCues] = useState(false);
  const [cueFeedback, setCueFeedback] = useState<{ok: boolean; text: string} | null>(
    null,
  );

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
    if (!project) {
      setDraftCues([]);
      return;
    }
    if (project.subtitles && project.subtitles.length > 0) {
      setDraftCues(project.subtitles);
    } else if (project.segments.length > 0) {
      setDraftCues(
        project.segments.map((seg, idx) => ({
          id: seg.id,
          index: idx,
          startSeconds: seg.timelineStartSeconds,
          endSeconds: seg.timelineEndSeconds,
          text: seg.burmeseText,
          segmentId: seg.id,
        })),
      );
    } else {
      setDraftCues([]);
    }
  }, [project?.id, project?.subtitles, project?.segments]);

  useEffect(() => {
    if (!project?.subtitleUrl) {
      setSrtText(null);
      return;
    }
    void fetchSubtitlesText(project.id)
      .then((text) => setSrtText(text))
      .catch(() => setSrtText(null));
  }, [project?.id, project?.subtitleUrl, project?.updatedAt]);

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

  function handleAddCue() {
    const lastEnd =
      draftCues.length > 0 ? draftCues[draftCues.length - 1].endSeconds : 0;
    const nextStart = Math.round((lastEnd + 0.2) * 100) / 100;
    const nextEnd = Math.round((nextStart + 2.5) * 100) / 100;
    setDraftCues((prev) => [
      ...prev,
      {
        id: createClientCueId(),
        index: prev.length,
        startSeconds: nextStart,
        endSeconds: nextEnd,
        text: 'စာတန်းထိုး စာသားအသစ်',
        segmentId: null,
      },
    ]);
  }

  function handleDeleteCue(id: string) {
    setDraftCues((prev) => prev.filter((c) => c.id !== id));
  }

  function handleCueFieldChange(
    id: string,
    patch: Partial<Pick<SubtitleCueItem, 'startSeconds' | 'endSeconds' | 'text'>>,
  ) {
    setDraftCues((prev) =>
      prev.map((c) => (c.id === id ? {...c, ...patch} : c)),
    );
  }

  async function handleSaveCues() {
    if (!project) return;
    setSavingCues(true);
    setCueFeedback(null);
    try {
      const updated = await updateProjectApi(project.id, {
        subtitleCues: draftCues.map((c) => ({
          id: c.id,
          startSeconds: Number.isFinite(c.startSeconds) ? Math.max(0, c.startSeconds) : 0,
          endSeconds: Number.isFinite(c.endSeconds)
            ? Math.max((c.startSeconds || 0) + 0.2, c.endSeconds)
            : (c.startSeconds || 0) + 1.5,
          text: c.text.trim(),
          segmentId: c.segmentId ?? null,
        })),
      });
      onProjectUpdated(updated);
      if (updated.subtitleUrl) {
        const freshSrt = await fetchSubtitlesText(updated.id);
        setSrtText(freshSrt);
      }
      setCueFeedback({
        ok: true,
        text: 'မြန်မာ Unicode စာတန်းထိုးများနှင့် SRT ဖိုင်ကို သိမ်းဆည်းပြီးပါပြီ။',
      });
    } catch (err) {
      setCueFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'စာတန်းထိုး သိမ်းဆည်း၍မရပါ။',
      });
    } finally {
      setSavingCues(false);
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

  const outlineKey = settings.subtitleOutline ?? 'medium';
  const positionKey = settings.subtitlePosition ?? 'bottom';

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
    outlineKey,
    positionKey,
  );

  const activeCue = draftCues.find(
    (c) => playbackTime >= c.startSeconds && playbackTime <= c.endSeconds,
  );
  const rawSubtitle =
    activeCue?.text?.trim() ||
    draftCues[0]?.text?.trim() ||
    'မြန်မာ Unicode စာတန်းထိုး နမူနာ ပြသမှု';

  // Pure Myanmar Unicode + Noto Sans Myanmar — never convert to Zawgyi
  const wrappedUnicode = wrapMyanmarSubtitleLinesShared(
    rawSubtitle,
    subtitleMetrics.maxGraphemesPerLine,
    4,
  );

  const positionStyle: Record<string, string> =
    positionKey === 'top'
      ? {top: `${subtitleMetrics.marginTopNorm * 100}%`}
      : positionKey === 'middle'
        ? {top: '50%', transform: 'translateY(-50%)'}
        : {bottom: `${subtitleMetrics.marginBottomNorm * 100}%`};

  return (
    <div className="space-y-6">
      <StudioStepBar activeScreen="subtitles" onNavigate={onNavigate} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">
            စာတန်းထိုး တည်းဖြတ်ခန်း (Noto Sans Myanmar Unicode)
          </h1>
          <p className="text-xs md:text-sm text-slate-500">
            မြန်မာ Unicode စာတန်းထိုး အချိန်၊ စာသား၊ အရွယ်အစား၊ အရောင်၊ အနားသတ်နှင့် နေရာကို တည်းဖြတ်ပါ။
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
        <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-4 flex justify-center">
          <div
            ref={previewBoxRef}
            style={{aspectRatio: `${vw} / ${vh}`}}
            className="relative w-full max-w-[340px] max-h-[62dvh] rounded-xl overflow-hidden bg-slate-100"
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
                    maxHeight: '80%',
                    ...positionStyle,
                  }}
                  className="absolute flex justify-center overflow-hidden"
                >
                  <span
                    style={{
                      color: settings.subtitleColor,
                      fontFamily: "'Noto Sans Myanmar', sans-serif",
                      fontSize: `${subtitleMetrics.fontSizePx}px`,
                      lineHeight: subtitleMetrics.lineHeight,
                      paintOrder: 'stroke fill',
                      WebkitTextStroke: `${(subtitleMetrics.outlinePx * 1.9).toFixed(2)}px #000000`,
                      textShadow: `0 ${subtitleMetrics.shadowPx.toFixed(1)}px ${(subtitleMetrics.shadowPx * 2).toFixed(1)}px rgba(0, 0, 0, 0.75)`,
                    }}
                    className="max-w-full text-center whitespace-pre-line break-words select-none bg-transparent"
                  >
                    {wrappedUnicode}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right: Appearance Controls + Cue Editor + SRT */}
        <div className="lg:col-span-7 space-y-5">
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Captions className="w-5 h-5 text-sky-600" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-900">
                  စာတန်းထိုး ပုံစံဆက်တင်များ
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                        className={`min-h-[40px] rounded-xl text-xs font-semibold border transition-colors ${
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
                        className={`min-h-[40px] px-2.5 rounded-xl text-xs font-semibold border inline-flex items-center justify-center gap-1.5 transition-colors ${
                          active
                            ? 'bg-sky-50 border-sky-500 text-sky-800'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-sky-300'
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
                          style={{backgroundColor: opt.value}}
                          aria-hidden="true"
                        />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-600">အမည်းရောင် Outline</p>
                <div className="grid grid-cols-3 gap-2">
                  {SUBTITLE_OUTLINES.map((opt) => {
                    const active = outlineKey === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          void applySubtitlePatch({subtitleOutline: opt.value})
                        }
                        className={`min-h-[40px] rounded-xl text-xs font-semibold border transition-colors ${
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
                <p className="text-xs font-medium text-slate-600">စာတန်းထိုး နေရာ</p>
                <div className="grid grid-cols-3 gap-2">
                  {SUBTITLE_POSITIONS.map((opt) => {
                    const active = positionKey === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          void applySubtitlePatch({subtitlePosition: opt.value})
                        }
                        className={`min-h-[40px] rounded-xl text-xs font-semibold border transition-colors ${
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
            </div>
          </section>

          {/* Editable Subtitle Cues List */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm md:text-base font-semibold text-slate-900">
                စာတန်းထိုး အကြောင်းအရာများ ({draftCues.length})
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddCue}
                  className="min-h-[38px] px-3 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
                  <span>အသစ်ထည့်မည်</span>
                </button>
                <button
                  type="button"
                  disabled={savingCues}
                  onClick={() => void handleSaveCues()}
                  className="min-h-[38px] px-3.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{savingCues ? 'သိမ်းနေသည်...' : 'SRT သိမ်းဆည်းမည်'}</span>
                </button>
              </div>
            </div>

            {cueFeedback && (
              <div
                role="status"
                className={`rounded-xl p-3 text-xs flex items-start gap-2 border ${
                  cueFeedback.ok
                    ? 'bg-sky-50 border-sky-200 text-sky-900'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {cueFeedback.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{cueFeedback.text}</span>
              </div>
            )}

            {draftCues.length > 0 ? (
              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {draftCues.map((cue, idx) => (
                  <div
                    key={cue.id}
                    className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-sky-700">
                        #{idx + 1}
                      </span>
                      <div className="flex items-center gap-2 text-xs">
                        <label className="flex items-center gap-1 text-slate-600">
                          <span>စချိန်</span>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={cue.startSeconds}
                            onChange={(e) =>
                              handleCueFieldChange(cue.id, {
                                startSeconds: Number(e.target.value),
                              })
                            }
                            className="w-20 rounded-lg bg-white border border-slate-300 px-2 py-1 font-mono text-xs text-slate-900"
                          />
                        </label>
                        <label className="flex items-center gap-1 text-slate-600">
                          <span>ဆုံးချိန်</span>
                          <input
                            type="number"
                            step="0.1"
                            min="0.2"
                            value={cue.endSeconds}
                            onChange={(e) =>
                              handleCueFieldChange(cue.id, {
                                endSeconds: Number(e.target.value),
                              })
                            }
                            className="w-20 rounded-lg bg-white border border-slate-300 px-2 py-1 font-mono text-xs text-slate-900"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => handleDeleteCue(cue.id)}
                          aria-label={`စာတန်းထိုး ${idx + 1} ဖျက်မည်`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={cue.text}
                      onChange={(e) =>
                        handleCueFieldChange(cue.id, {text: e.target.value})
                      }
                      style={{fontFamily: "'Noto Sans Myanmar', sans-serif"}}
                      className="w-full rounded-lg bg-white border border-slate-300 p-2 text-xs md:text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                စာတန်းထိုး အကြောင်းအရာများ မရှိသေးပါ။ “အသစ်ထည့်မည်” ဖြင့် ကိုယ်တိုင်ထည့်နိုင်သလို Part 2 မှလည်း အလိုအလျောက် ဖန်တီးပေးပါမည်။
              </p>
            )}
          </section>

          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900">
                SRT စာတန်းထိုး ဖိုင် (UTF-8 Unicode)
              </h2>
              {project.subtitleUrl && (
                <a
                  href={resolveApiUrl(`${project.subtitleUrl}?download=1`)}
                  download={`${project.title}.srt`}
                  className="text-xs font-semibold text-sky-700 hover:text-sky-600 inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>SRT ဒေါင်းလုဒ်</span>
                </a>
              )}
            </div>

            {srtText ? (
              <pre
                style={{fontFamily: "'Noto Sans Myanmar', monospace"}}
                className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3 max-h-48 overflow-y-auto whitespace-pre-wrap"
              >
                {srtText}
              </pre>
            ) : (
              <p className="text-xs text-slate-500 leading-relaxed">
                SRT စာတန်းထိုးဖိုင် မထုတ်လုပ်ရသေးပါ။ Voiceover ပြီးစီးချိန် သို့မဟုတ် “SRT သိမ်းဆည်းမည်” နှိပ်ချိန်တွင် UTF-8 SRT ဖိုင် ဖန်တီးပေးပါမည်။
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
