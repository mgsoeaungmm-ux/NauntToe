import {useEffect, useRef, useState} from 'react';
import {ArrowRight, Captions, Film, Play, Volume2} from 'lucide-react';
import {StudioStepBar} from '../components/StudioStepBar';
import {resolveApiUrl} from '../lib/api';
import {formatDuration, formatFileSize} from '../lib/format';
import {
  computeRenderedVideoRect,
  computeSubtitleMetrics,
  wrapMyanmarSubtitleLinesShared,
} from '../../shared/subtitleLayout';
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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);

  const [boxSize, setBoxSize] = useState({width: 320, height: 560});
  const [playbackTime, setPlaybackTime] = useState(0);
  const [useVoiceoverPreview, setUseVoiceoverPreview] = useState(true);
  const [videoDims, setVideoDims] = useState<{width: number; height: number}>({
    width: project?.width || 720,
    height: project?.height || 1280,
  });

  useEffect(() => {
    setVideoDims({
      width: project?.width && project.width > 0 ? project.width : 720,
      height: project?.height && project.height > 0 ? project.height : 1280,
    });
    setPlaybackTime(0);
  }, [project?.id, project?.width, project?.height]);

  useEffect(() => {
    const el = containerRef.current;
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
  const hasVoiceover = Boolean(project.combinedVoiceoverUrl) && !isFinalRendered;
  const videoSrc = resolveApiUrl(
    isFinalRendered ? project.finalMp4Url! : project.videoUrl,
  );

  const outlineKey = settings.subtitleOutline ?? 'medium';
  const positionKey = settings.subtitlePosition ?? 'bottom';

  const renderedRect = computeRenderedVideoRect(
    boxSize.width,
    boxSize.height,
    videoDims.width,
    videoDims.height,
  );
  const subtitleMetrics = computeSubtitleMetrics(
    renderedRect.width,
    renderedRect.height,
    settings.subtitleFontSize,
    outlineKey,
    positionKey,
  );

  const cues =
    project.subtitles && project.subtitles.length > 0
      ? project.subtitles
      : project.segments.map((seg, idx) => ({
          id: seg.id,
          index: idx,
          startSeconds: seg.timelineStartSeconds,
          endSeconds: seg.timelineEndSeconds,
          text: seg.burmeseText,
        }));

  const currentCue = cues.find(
    (c) => playbackTime >= c.startSeconds && playbackTime <= c.endSeconds,
  );
  const subtitleText =
    currentCue?.text?.trim() || cues[0]?.text?.trim() || '';
  const wrappedUnicode = subtitleText
    ? wrapMyanmarSubtitleLinesShared(
        subtitleText,
        subtitleMetrics.maxGraphemesPerLine,
        4,
      )
    : '';

  const positionStyle: Record<string, string> =
    positionKey === 'top'
      ? {top: `${subtitleMetrics.marginTopNorm * 100}%`}
      : positionKey === 'middle'
        ? {top: '50%', transform: 'translateY(-50%)'}
        : {bottom: `${subtitleMetrics.marginBottomNorm * 100}%`};

  function syncVoiceAudio(action: 'play' | 'pause' | 'seek') {
    const audioEl = voiceAudioRef.current;
    const videoEl = videoRef.current;
    if (!audioEl || !videoEl || !hasVoiceover || !useVoiceoverPreview) return;

    if (action === 'pause') {
      audioEl.pause();
      return;
    }
    if (Math.abs(audioEl.currentTime - videoEl.currentTime) > 0.22) {
      audioEl.currentTime = videoEl.currentTime;
    }
    if (action === 'play') {
      void audioEl.play().catch(() => {});
    }
  }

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
              ? 'Render လုပ်ပြီးသော နောက်ဆုံး MP4 ဗီဒီယိုကို ကြည့်ရှုနေပါသည်။'
              : 'Nara Mini V1 Voiceover နှင့် Noto Sans Myanmar Unicode စာတန်းထိုး ချိန်ကိုက်မှုကို အကြိုစစ်ဆေးပါ။'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasVoiceover && (
            <button
              type="button"
              onClick={() => {
                const next = !useVoiceoverPreview;
                setUseVoiceoverPreview(next);
                if (!next && voiceAudioRef.current) {
                  voiceAudioRef.current.pause();
                }
              }}
              className={`min-h-[44px] px-3.5 rounded-xl border text-xs md:text-sm font-medium inline-flex items-center gap-1.5 ${
                useVoiceoverPreview
                  ? 'bg-sky-50 border-sky-300 text-sky-900'
                  : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              <Volume2 className="w-4 h-4 text-sky-600" aria-hidden="true" />
              <span>
                {useVoiceoverPreview
                  ? 'မြန်မာ Voiceover ဖွင့်ထားသည်'
                  : 'မူရင်းအသံဖြင့် ကြည့်နေသည်'}
              </span>
            </button>
          )}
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
            <span>Part 2 အခြေအနေ</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="p-4 md:p-6 flex justify-center bg-slate-50/70">
          <div
            ref={containerRef}
            style={{aspectRatio: `${videoDims.width} / ${videoDims.height}`}}
            className="relative w-full max-w-[380px] max-h-[65dvh] rounded-xl overflow-hidden bg-slate-100"
          >
            <video
              ref={videoRef}
              src={videoSrc}
              controls
              playsInline
              muted={hasVoiceover && useVoiceoverPreview}
              preload="metadata"
              onLoadedMetadata={(e) => {
                const w = e.currentTarget.videoWidth;
                const h = e.currentTarget.videoHeight;
                if (w > 0 && h > 0) {
                  setVideoDims({width: w, height: h});
                }
              }}
              onPlay={() => syncVoiceAudio('play')}
              onPause={() => syncVoiceAudio('pause')}
              onSeeked={() => syncVoiceAudio('seek')}
              onTimeUpdate={(e) => setPlaybackTime(e.currentTarget.currentTime)}
              className="w-full h-full object-contain block"
            />

            {hasVoiceover && project.combinedVoiceoverUrl && (
              <audio
                ref={voiceAudioRef}
                src={resolveApiUrl(project.combinedVoiceoverUrl)}
                preload="auto"
              />
            )}

            {!isFinalRendered && settings.subtitlesEnabled && wrappedUnicode && (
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
        </div>

        <div className="px-4 py-3.5 md:px-6 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-2 min-w-0">
            <Play className="w-4 h-4 text-sky-600 shrink-0" aria-hidden="true" />
            <span className="font-semibold text-slate-900 truncate">{project.title}</span>
          </div>
          <div className="flex items-center gap-3 font-mono">
            <span>
              {videoDims.width}×{videoDims.height}
            </span>
            <span>·</span>
            <span>{formatFileSize(project.fileSize)}</span>
            <span>·</span>
            <span>
              {formatDuration(playbackTime)} /{' '}
              {project.durationSeconds > 0
                ? formatDuration(project.durationSeconds)
                : '--:--'}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
