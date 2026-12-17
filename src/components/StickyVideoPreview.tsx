import {useEffect, useRef, useState} from 'react';
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {resolveApiUrl} from '../lib/api';
import {formatDuration} from '../lib/format';
import {
  computeRenderedVideoRect,
  computeSubtitleMetrics,
  wrapMyanmarSubtitleLinesShared,
} from '../../shared/subtitleLayout';
import type {
  RecapProject,
  StudioSettings,
  SubtitleCueItem,
} from '../types/recap';

interface StickyVideoPreviewProps {
  project: RecapProject;
  settings: StudioSettings;
  cuesOverride?: SubtitleCueItem[];
  preferFinalMp4?: boolean;
  sticky?: boolean;
  fallbackSampleText?: string;
}

export function StickyVideoPreview({
  project,
  settings,
  cuesOverride,
  preferFinalMp4 = true,
  sticky = true,
  fallbackSampleText = '',
}: StickyVideoPreviewProps) {
  const fullscreenHostRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);

  const isFinalRendered =
    preferFinalMp4 &&
    project.status === 'completed' &&
    Boolean(project.finalMp4Url);

  const hasVoiceoverPreview =
    Boolean(project.combinedVoiceoverUrl) && !isFinalRendered;

  const videoSrc = resolveApiUrl(
    isFinalRendered ? project.finalMp4Url! : project.videoUrl,
  );

  const [boxSize, setBoxSize] = useState({width: 240, height: 426});
  const [videoDims, setVideoDims] = useState<{width: number; height: number}>({
    width: isFinalRendered
      ? project.finalWidth || 720
      : project.width || 720,
    height: isFinalRendered
      ? project.finalHeight || 1280
      : project.height || 1280,
  });
  const [playing, setPlaying] = useState(false);
  const [playbackTime, setPlaybackTime] = useState(0);
  const [duration, setDuration] = useState(
    isFinalRendered
      ? project.finalVideoDurationSeconds || project.durationSeconds || 0
      : project.durationSeconds || 0,
  );
  const [useVoiceoverPreview, setUseVoiceoverPreview] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    setVideoDims({
      width: isFinalRendered
        ? project.finalWidth || 720
        : project.width || 720,
      height: isFinalRendered
        ? project.finalHeight || 1280
        : project.height || 1280,
    });
    setDuration(
      isFinalRendered
        ? project.finalVideoDurationSeconds || project.durationSeconds || 0
        : project.durationSeconds || 0,
    );
    setPlaybackTime(0);
    setPlaying(false);
  }, [
    project.id,
    isFinalRendered,
    project.finalWidth,
    project.finalHeight,
    project.width,
    project.height,
    project.finalVideoDurationSeconds,
    project.durationSeconds,
  ]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setBoxSize({width: rect.width, height: rect.height});
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [project.id, isFullscreen]);

  useEffect(() => {
    function handleFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  function syncVoiceAudio(action: 'play' | 'pause' | 'seek') {
    const audioEl = voiceAudioRef.current;
    const videoEl = videoRef.current;
    if (!audioEl || !videoEl || !hasVoiceoverPreview || !useVoiceoverPreview) {
      return;
    }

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

  function handleTogglePlay() {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    if (videoEl.paused || videoEl.ended) {
      void videoEl.play().catch(() => {});
    } else {
      videoEl.pause();
    }
  }

  function handleSeek(nextTime: number) {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    const clamped = Math.max(0, Math.min(duration || 0, nextTime));
    videoEl.currentTime = clamped;
    setPlaybackTime(clamped);
    syncVoiceAudio('seek');
  }

  async function handleToggleFullscreen() {
    const host = fullscreenHostRef.current;
    const videoEl = videoRef.current;
    if (!host) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (typeof host.requestFullscreen === 'function') {
        await host.requestFullscreen();
      } else if (videoEl && 'webkitEnterFullscreen' in videoEl) {
        (
          videoEl as HTMLVideoElement & {webkitEnterFullscreen?: () => void}
        ).webkitEnterFullscreen?.();
      }
    } catch {
      // Ignore fullscreen denial in restricted iframes
    }
  }

  const outlineKey = settings.subtitleOutline ?? 'medium';
  const positionKey = settings.subtitlePosition ?? 'bottom';

  // When rendering live preview inside a strict 9:16 portrait stage:
  // Portrait videos fit edge-to-edge (9:16) with zero black bars; landscape videos contain cleanly.
  const sourceRatio = videoDims.width / Math.max(1, videoDims.height);
  const isNearNineSixteen = Math.abs(sourceRatio - 9 / 16) < 0.08;

  const renderedRect = isNearNineSixteen
    ? {left: 0, top: 0, width: boxSize.width, height: boxSize.height}
    : computeRenderedVideoRect(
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

  const activeCues =
    cuesOverride ??
    (project.subtitles && project.subtitles.length > 0
      ? project.subtitles
      : project.segments.map((seg, idx) => ({
          id: seg.id,
          index: idx,
          startSeconds: seg.timelineStartSeconds,
          endSeconds: seg.timelineEndSeconds,
          text: seg.burmeseText,
          segmentId: seg.id,
        })));

  const currentCue = activeCues.find(
    (c) => playbackTime >= c.startSeconds && playbackTime <= c.endSeconds,
  );
  const rawSubtitle =
    currentCue?.text?.trim() ||
    (fallbackSampleText ? activeCues[0]?.text?.trim() || fallbackSampleText : '');
  const wrappedUnicode = rawSubtitle
    ? wrapMyanmarSubtitleLinesShared(
        rawSubtitle,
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

  const showLiveSubtitleOverlay =
    !isFinalRendered && settings.subtitlesEnabled && Boolean(wrappedUnicode);

  return (
    <div
      ref={fullscreenHostRef}
      className={`${
        sticky ? 'sticky top-[54px] md:top-[76px] z-20' : ''
      } rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden flex flex-col ${
        isFullscreen ? 'w-screen h-screen rounded-none border-0 bg-slate-950 p-3' : 'p-3 md:p-4'
      }`}
    >
      {/* Top 9:16 Portrait Stage (zero unnecessary black bars) */}
      <div className="flex justify-center items-center flex-1 min-h-0">
        <div
          ref={stageRef}
          style={{aspectRatio: '9 / 16'}}
          onClick={handleTogglePlay}
          className={`relative rounded-xl overflow-hidden cursor-pointer select-none ${
            isFullscreen
              ? 'h-full max-h-[calc(100vh-88px)] w-auto bg-slate-900'
              : 'h-[34dvh] min-h-[210px] sm:h-[38dvh] lg:h-[58dvh] max-h-[540px] w-auto max-w-full bg-slate-100'
          }`}
        >
          <video
            ref={videoRef}
            src={videoSrc}
            playsInline
            muted={hasVoiceoverPreview && useVoiceoverPreview}
            preload="metadata"
            onLoadedMetadata={(e) => {
              const el = e.currentTarget;
              if (el.videoWidth > 0 && el.videoHeight > 0) {
                setVideoDims({width: el.videoWidth, height: el.videoHeight});
              }
              if (Number.isFinite(el.duration) && el.duration > 0) {
                setDuration(el.duration);
              }
            }}
            onPlay={() => {
              setPlaying(true);
              syncVoiceAudio('play');
            }}
            onPause={() => {
              setPlaying(false);
              syncVoiceAudio('pause');
            }}
            onEnded={() => {
              setPlaying(false);
              syncVoiceAudio('pause');
            }}
            onSeeked={() => syncVoiceAudio('seek')}
            onTimeUpdate={(e) => setPlaybackTime(e.currentTarget.currentTime)}
            className={`w-full h-full block ${
              isNearNineSixteen ? 'object-cover' : 'object-contain'
            }`}
          />

          {hasVoiceoverPreview && project.combinedVoiceoverUrl && (
            <audio
              ref={voiceAudioRef}
              src={resolveApiUrl(project.combinedVoiceoverUrl)}
              preload="auto"
            />
          )}

          {/* Play overlay badge when paused */}
          {!playing && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/10">
              <div className="w-11 h-11 rounded-full bg-sky-600/90 text-white shadow flex items-center justify-center">
                <Play className="w-5 h-5 fill-current ml-0.5" aria-hidden="true" />
              </div>
            </div>
          )}

          {/* Instant Live Noto Sans Myanmar Unicode Subtitle Overlay (also works in Fullscreen!) */}
          {showLiveSubtitleOverlay && (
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
      </div>

      {/* Custom Touch-Friendly Player Controls (Play/Pause, Seek, Voiceover, Fullscreen) */}
      <div
        className={`mt-2.5 pt-2.5 border-t space-y-2 ${
          isFullscreen
            ? 'border-slate-800 text-slate-100 max-w-md w-full mx-auto'
            : 'border-slate-100 text-slate-700'
        }`}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label={playing ? 'ခဏရပ်မည်' : 'ဖွင့်မည်'}
            className="min-h-[40px] min-w-[40px] rounded-xl bg-sky-600 hover:bg-sky-500 text-white inline-flex items-center justify-center shrink-0"
          >
            {playing ? (
              <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
            )}
          </button>

          <input
            type="range"
            aria-label="ဗီဒီယို အချိန်ရွှေ့ရန်"
            min={0}
            max={duration > 0 ? duration : 1}
            step={0.05}
            value={Math.min(playbackTime, duration > 0 ? duration : 1)}
            onChange={(e) => handleSeek(Number(e.target.value))}
            className="flex-1 accent-sky-600 h-2 cursor-pointer"
          />

          <span className="text-[11px] font-mono whitespace-nowrap shrink-0">
            {formatDuration(playbackTime)} / {duration > 0 ? formatDuration(duration) : '--:--'}
          </span>

          <button
            type="button"
            onClick={() => void handleToggleFullscreen()}
            aria-label={isFullscreen ? 'မျက်နှာပြင်အပြည့် ပိတ်မည်' : 'မျက်နှာပြင်အပြည့် ကြည့်မည်'}
            className={`min-h-[40px] min-w-[40px] rounded-xl border inline-flex items-center justify-center shrink-0 ${
              isFullscreen
                ? 'bg-slate-800 border-slate-700 text-white'
                : 'bg-white hover:bg-sky-50 border-slate-200 text-slate-700'
            }`}
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Maximize2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-mono text-slate-500">
            {isFinalRendered
              ? `${project.finalWidth ?? 720}×${project.finalHeight ?? 1280} · 9:16 · AI Voiceover Only`
              : `${videoDims.width}×${videoDims.height} → 9:16 အကြိုပြကွက်`}
          </span>

          {hasVoiceoverPreview ? (
            <button
              type="button"
              onClick={() => {
                const next = !useVoiceoverPreview;
                setUseVoiceoverPreview(next);
                if (!next && voiceAudioRef.current) {
                  voiceAudioRef.current.pause();
                } else if (next && playing) {
                  syncVoiceAudio('play');
                }
              }}
              className={`min-h-[30px] px-2.5 rounded-lg border inline-flex items-center gap-1 font-medium ${
                useVoiceoverPreview
                  ? 'bg-sky-50 border-sky-200 text-sky-800'
                  : 'bg-white border-slate-200 text-slate-600'
              }`}
            >
              {useVoiceoverPreview ? (
                <Volume2 className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              )}
              <span>
                {useVoiceoverPreview ? 'Voiceover အသံဖွင့်' : 'မူရင်းအသံစမ်း'}
              </span>
            </button>
          ) : isFinalRendered ? (
            <span className="text-sky-700 font-medium inline-flex items-center gap-1">
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>မူရင်းအသံ ပိတ်ထားပြီး</span>
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
