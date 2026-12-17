import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Film,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import {PreparationChecksCard} from '../components/PreparationChecksCard';
import {
  fetchPreparationChecks,
  resolveApiUrl,
  uploadVideoProject,
} from '../lib/api';
import {formatDuration, formatFileSize} from '../lib/format';
import type {
  PreparationReport,
  RecapProject,
  ScreenId,
  StudioSettings,
} from '../types/recap';

interface VideoImportPageProps {
  activeProject: RecapProject | null;
  settings: StudioSettings;
  onProjectSaved: (project: RecapProject) => void;
  onProjectCleared: () => Promise<void>;
  onNavigate: (screen: ScreenId) => void;
}

const ALLOWED_EXTENSIONS = ['.mp4', '.mov', '.mkv'];
const MAX_CLIENT_BYTES = 500 * 1024 * 1024;

export function VideoImportPage({
  activeProject,
  settings,
  onProjectSaved,
  onProjectCleared,
  onNavigate,
}: VideoImportPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [localBlobUrl, setLocalBlobUrl] = useState<string | null>(null);
  const [clientThumbnailUrl, setClientThumbnailUrl] = useState<string | null>(null);
  const [localMeta, setLocalMeta] = useState<{
    filename: string;
    fileSize: number;
    durationSeconds: number;
    width: number;
    height: number;
  } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [removing, setRemoving] = useState(false);

  const [prepReport, setPrepReport] = useState<PreparationReport | null>(null);
  const [prepLoading, setPrepLoading] = useState(false);
  const [prepError, setPrepError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (localBlobUrl) {
        URL.revokeObjectURL(localBlobUrl);
      }
    };
  }, [localBlobUrl]);

  async function refreshPreparation(projectId?: string | null) {
    setPrepLoading(true);
    setPrepError(null);
    try {
      const report = await fetchPreparationChecks(projectId ?? activeProject?.id ?? null);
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
    void refreshPreparation(activeProject?.id ?? null);
  }, [activeProject?.id]);

  function validateFileClient(file: File): string | null {
    const lowerName = file.name.toLowerCase();
    const hasValidExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!hasValidExt) {
      return `"${file.name}" ဖိုင်အမျိုးအစားကို ပံ့ပိုးမထားပါ။ MP4, MOV သို့မဟုတ် MKV ဗီဒီယိုကို ရွေးချယ်ပါ။`;
    }
    if (file.size <= 0) {
      return 'ရွေးချယ်ထားသော ဗီဒီယိုဖိုင်သည် ဗလာ (0 bytes) ဖြစ်နေပါသည်။';
    }
    if (file.size > MAX_CLIENT_BYTES) {
      return 'ဗီဒီယိုဖိုင်သည် 500 MB ကန့်သတ်ချက်ထက် ကျော်လွန်နေပါသည်။';
    }
    return null;
  }

  async function inspectClientVideoMetadata(
    objectUrl: string,
  ): Promise<{durationSeconds: number; width: number; height: number; thumbnailDataUrl: string | null}> {
    return new Promise((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      let settled = false;

      const finish = (result: {
        durationSeconds: number;
        width: number;
        height: number;
        thumbnailDataUrl: string | null;
      }) => {
        if (settled) return;
        settled = true;
        video.removeAttribute('src');
        video.load();
        resolve(result);
      };

      const timeout = window.setTimeout(() => {
        finish({durationSeconds: 0, width: 0, height: 0, thumbnailDataUrl: null});
      }, 4500);

      video.onloadeddata = () => {
        const dur = Number.isFinite(video.duration) ? video.duration : 0;
        const w = video.videoWidth || 0;
        const h = video.videoHeight || 0;
        let thumb: string | null = null;
        if (w > 0 && h > 0) {
          try {
            const canvas = document.createElement('canvas');
            const targetW = 480;
            const targetH = Math.max(1, Math.round((h / w) * targetW));
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, targetW, targetH);
              thumb = canvas.toDataURL('image/jpeg', 0.8);
            }
          } catch {
            thumb = null;
          }
        }
        window.clearTimeout(timeout);
        finish({durationSeconds: dur, width: w, height: h, thumbnailDataUrl: thumb});
      };

      video.onerror = () => {
        window.clearTimeout(timeout);
        finish({durationSeconds: 0, width: 0, height: 0, thumbnailDataUrl: null});
      };

      video.src = objectUrl;
    });
  }

  async function processSelectedFile(file: File) {
    setUploadError(null);
    const validationErr = validateFileClient(file);
    if (validationErr) {
      setUploadError(validationErr);
      return;
    }

    if (localBlobUrl) {
      URL.revokeObjectURL(localBlobUrl);
    }
    const objectUrl = URL.createObjectURL(file);
    setLocalBlobUrl(objectUrl);
    setClientThumbnailUrl(null);
    setLocalMeta({
      filename: file.name,
      fileSize: file.size,
      durationSeconds: 0,
      width: 0,
      height: 0,
    });
    setUploadProgress(0);

    // Probe browser metadata + thumbnail (note: MKV may rely on backend FFprobe/FFmpeg if Android WebView doesn't decode MKV natively)
    const meta = await inspectClientVideoMetadata(objectUrl);
    if (meta.thumbnailDataUrl) {
      setClientThumbnailUrl(meta.thumbnailDataUrl);
    }
    setLocalMeta({
      filename: file.name,
      fileSize: file.size,
      durationSeconds: meta.durationSeconds,
      width: meta.width,
      height: meta.height,
    });

    try {
      const saved = await uploadVideoProject(file, settings, {
        durationSeconds: meta.durationSeconds,
        replaceProjectId: activeProject?.id ?? null,
        onProgress: (pct) => setUploadProgress(pct),
      });
      setUploadProgress(null);
      onProjectSaved(saved);
      void refreshPreparation(saved.id);
    } catch (err) {
      setUploadProgress(null);
      setUploadError(
        err instanceof Error
          ? err.message
          : 'ဗီဒီယိုဖိုင်ကို ဖတ်၍မရပါ သို့မဟုတ် တင်၍မရပါ။',
      );
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      void processSelectedFile(file);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void processSelectedFile(file);
    }
  }

  async function handleRemove() {
    setRemoving(true);
    setUploadError(null);
    setUploadProgress(null);
    setClientThumbnailUrl(null);
    setLocalMeta(null);
    if (localBlobUrl) {
      URL.revokeObjectURL(localBlobUrl);
      setLocalBlobUrl(null);
    }
    await onProjectCleared();
    setRemoving(false);
  }

  const displayFilename = activeProject?.filename ?? localMeta?.filename ?? null;
  const displaySize = activeProject?.fileSize ?? localMeta?.fileSize ?? 0;
  const displayDuration =
    (activeProject?.durationSeconds ?? 0) > 0
      ? activeProject!.durationSeconds
      : localMeta?.durationSeconds ?? 0;
  const displayWidth = activeProject?.width ?? localMeta?.width ?? 0;
  const displayHeight = activeProject?.height ?? localMeta?.height ?? 0;
  const displayThumb =
    (activeProject?.thumbnailUrl ? resolveApiUrl(activeProject.thumbnailUrl) : null) ??
    clientThumbnailUrl;

  return (
    <div className="space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/x-matroska,.mp4,.mov,.mkv"
        onChange={handleFileChange}
        className="sr-only"
        aria-label="MP4, MOV သို့မဟုတ် MKV ဗီဒီယိုဖိုင် ရွေးချယ်ရန်"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">
            ဗီဒီယို တင်မည်
          </h1>
          <p className="text-xs md:text-sm text-slate-500">
            Android ဖုန်းမှ MP4, MOV, MKV ဗီဒီယိုကို ရွေးချယ်ပြီး ပရောဂျက်အဖြစ် သိမ်းဆည်းပါ။
          </p>
        </div>

        {activeProject && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={uploadProgress !== null}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-3.5 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 text-slate-700 text-xs md:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className="w-4 h-4 text-sky-600" aria-hidden="true" />
              <span>အစားထိုးမည်</span>
            </button>
            <button
              type="button"
              disabled={removing || uploadProgress !== null}
              onClick={() => void handleRemove()}
              className="min-h-[44px] px-3.5 rounded-xl bg-white hover:bg-red-50 border border-slate-200 hover:border-red-200 text-slate-600 hover:text-red-600 text-xs md:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>ဖယ်ရှားမည်</span>
            </button>
          </div>
        )}
      </div>

      {uploadError && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 p-4 flex items-start gap-3 text-red-800"
        >
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-sm space-y-0.5">
            <p className="font-semibold">ဗီဒီယို စစ်ဆေးမှု အမှား</p>
            <p className="text-red-700">{uploadError}</p>
          </div>
        </div>
      )}

      {/* Upload Dropzone / Imported Video Metadata Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-4">
          {!displayFilename ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`rounded-2xl border-2 border-dashed p-8 md:p-12 text-center transition-colors ${
                isDragging
                  ? 'border-sky-500 bg-sky-50'
                  : 'border-slate-300 bg-slate-50/70'
              }`}
            >
              <div className="max-w-sm mx-auto space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-white border border-sky-100 mx-auto flex items-center justify-center">
                  <Upload className="w-6 h-6 text-sky-600" aria-hidden="true" />
                </div>

                <div className="space-y-1.5">
                  <h2 className="text-base md:text-lg font-semibold text-slate-900">
                    ရုပ်ရှင်ဗီဒီယို ရွေးချယ်ပါ
                  </h2>
                  <p className="text-xs md:text-sm text-slate-500">
                    500 MB အထိ MP4, MOV နှင့် MKV ဖိုင်များကို လက်ခံပါသည်။
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[48px] px-6 rounded-xl bg-sky-600 hover:bg-sky-500 active:bg-sky-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-sky-600"
                >
                  <Upload className="w-4 h-4 text-sky-100" aria-hidden="true" />
                  <span>ဖုန်းထဲမှ ဗီဒီယို ရွေးမည်</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
              {/* Video Thumbnail + Details */}
              <div className="p-4 md:p-5 flex flex-col sm:flex-row gap-4 items-start">
                <div className="w-full sm:w-44 aspect-video rounded-xl overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                  {displayThumb ? (
                    <img
                      src={displayThumb}
                      alt={displayFilename}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Film className="w-8 h-8 text-sky-500" aria-hidden="true" />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-base font-semibold text-slate-900 break-words">
                      {activeProject?.title ?? displayFilename}
                    </h2>
                    {activeProject && uploadProgress === null && (
                      <CheckCircle2
                        className="w-5 h-5 text-sky-600 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </div>

                  <p className="text-xs text-slate-500 font-mono truncate">
                    {displayFilename}
                  </p>

                  <dl className="grid grid-cols-3 gap-3 pt-1 text-xs">
                    <div>
                      <dt className="text-slate-400">အရွယ်အစား</dt>
                      <dd className="font-mono font-semibold text-slate-900 mt-0.5">
                        {formatFileSize(displaySize)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">ကြာချိန်</dt>
                      <dd className="font-mono font-semibold text-slate-900 mt-0.5">
                        {displayDuration > 0 ? formatDuration(displayDuration) : '--:--'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Resolution</dt>
                      <dd className="font-mono font-semibold text-slate-900 mt-0.5">
                        {displayWidth > 0 && displayHeight > 0
                          ? `${displayWidth}×${displayHeight}`
                          : '--'}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>

              {uploadProgress !== null && (
                <div className="px-4 pb-4 md:px-5">
                  <div className="flex items-center justify-between text-xs text-sky-700 font-medium mb-1.5">
                    <span>ဆာဗာသို့ ဗီဒီယို တင်နေသည်...</span>
                    <span className="font-mono tabular-nums">{uploadProgress}%</span>
                  </div>
                  <div className="h-2 w-full bg-sky-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-sky-600 transition-all duration-150"
                      style={{width: `${uploadProgress}%`}}
                    />
                  </div>
                </div>
              )}

              {activeProject && uploadProgress === null && (
                <div className="px-4 py-3.5 md:px-5 bg-sky-50/60 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-sky-900 font-medium">
                    ပရောဂျက်အဖြစ် သိမ်းဆည်းပြီးပါပြီ။
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('analysis')}
                    className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs md:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <span>ဇာတ်လမ်းစိစစ်မှုသို့ သွားမည်</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Movie Processing Preparation */}
        <div className="lg:col-span-5">
          <PreparationChecksCard
            report={prepReport}
            loading={prepLoading}
            error={prepError}
            onRefresh={() => void refreshPreparation(activeProject?.id ?? null)}
          />
        </div>
      </div>
    </div>
  );
}
