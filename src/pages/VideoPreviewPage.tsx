import {useEffect, useRef, useState} from 'react';
import {ArrowRight, Captions, Film, Play} from 'lucide-react';
import {StudioStepBar} from '../components/StudioStepBar';
import {resolveApiUrl} from '../lib/api';
import {formatDuration, formatFileSize} from '../lib/format';
import {
  computeRenderedVideoRect,
  computeSubtitleMetrics,
  wrapMyanmarSubtitleLinesShared,
} from '../../shared/subtitleLayout';
import {convertUnicodeToZawgyiSafe} from '../../shared/zawgyi';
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
  const [boxSize, setBoxSize] = useState({width: 320, height: 560});
  const [playbackTime, setPlaybackTime] = useState(0);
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
  const videoSrc = resolveApiUrl(
    isFinalRendered ? project.finalMp4Url! : project.videoUrl,
  );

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
  );

  const currentSegment = project.segments.find(
    (s) => playbackTime >= s.timelineStartSeconds && playbackTime <= s.timelineEndSeconds,
  );
  const subtitleText =
    currentSegment?.burmeseText?.trim() ||
    project.segments[0]?.burmeseText?.trim() ||
    '';
  const wrappedZawgyi = subtitleText
    ? convertUnicodeToZawgyiSafe(
        wrapMyanmarSubtitleLinesShared(
          subtitleText,
          subtitleMetrics.maxGraphemesPerLine,
          4,
        ),
      )
    : '';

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
              : 'တင်ထားသော မူရင်းဗီဒီယိုနှင့် ဆက်တင်များကို အကြိုကြည့်ရှုနေပါသည်။'}
          </p>
        </div>

        <div className="flex items-center gap-2">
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
            <span>Render &amp; Export</span>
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
              src={videoSrc}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={(e) => {
                const vw = e.currentTarget.videoWidth;
                const vh = e.currentTarget.videoHeight;
                if (vw > 0 && vh > 0) {
                  setVideoDims({width: vw, height: vh});
                }
              }}
              onTimeUpdate={(e) => setPlaybackTime(e.currentTarget.currentTime)}
              className="w-full h-full object-contain block"
            />

            {!isFinalRendered && settings.subtitlesEnabled && wrappedZawgyi && (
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
