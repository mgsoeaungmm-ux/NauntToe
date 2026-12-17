import {useState} from 'react';
import {
  Activity,
  Download,
  Film,
  FolderOpen,
  Loader2,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  buildFinalMp4DownloadName,
  resolveApiUrl,
  verifyAndDownloadFinalMp4,
} from '../lib/api';
import {
  formatDuration,
  formatFileSize,
  formatRelativeDate,
  getStatusLabel,
} from '../lib/format';
import type {RecapProject, ScreenId} from '../types/recap';

interface ProjectHistoryPageProps {
  projects: RecapProject[];
  loading: boolean;
  onNewProject: () => void;
  onOpenProject: (project: RecapProject, targetScreen?: ScreenId) => void;
  onDeleteProject: (id: string) => Promise<void>;
}

export function ProjectHistoryPage({
  projects,
  loading,
  onNewProject,
  onOpenProject,
  onDeleteProject,
}: ProjectHistoryPageProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadPercent, setDownloadPercent] = useState(0);
  const [statusNote, setStatusNote] = useState<{ok: boolean; text: string} | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirmDelete(id: string) {
    setDeletingId(id);
    setError(null);
    try {
      await onDeleteProject(id);
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ပရောဂျက်ကို ဖျက်၍မရပါ။');
    } finally {
      setDeletingId(null);
    }
  }

  async function handleDirectDownload(project: RecapProject) {
    if (!project.finalDownloadUrl || downloadingId) return;
    setDownloadingId(project.id);
    setDownloadPercent(0);
    setError(null);
    setStatusNote(null);
    try {
      const filename = buildFinalMp4DownloadName(project.title);
      const info = await verifyAndDownloadFinalMp4(
        project.finalDownloadUrl,
        filename,
        {
          onProgress: (pct) => setDownloadPercent(pct),
        },
      );
      setStatusNote({
        ok: true,
        text: `ဒေါင်းလုဒ်ပြီးဆုံး — ${info.saveLocationText}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MP4 ဒေါင်းလုဒ် မအောင်မြင်ပါ။');
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">
            ပရောဂျက် မှတ်တမ်း
          </h1>
          <p className="text-xs md:text-sm text-slate-500">
            သိမ်းဆည်းထားသော ဗီဒီယိုများနှင့် Recap ပရောဂျက် မှတ်တမ်းများ။
          </p>
        </div>

        <button
          type="button"
          onClick={onNewProject}
          className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-4 h-4 text-sky-100" aria-hidden="true" />
          <span>ပရောဂျက်အသစ်</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {statusNote && (
        <div
          role="status"
          className="rounded-xl bg-sky-50 border border-sky-200 p-4 text-xs md:text-sm text-sky-900 font-mono break-all"
        >
          {statusNote.text}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="p-5 flex items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="h-4 w-48 bg-slate-100 rounded" />
                <div className="h-3 w-72 bg-slate-100 rounded" />
              </div>
              <div className="h-10 w-28 bg-slate-100 rounded-xl" />
            </div>
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-100 mx-auto flex items-center justify-center">
            <FolderOpen className="w-6 h-6 text-sky-600" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">
              သိမ်းဆည်းထားသော ပရောဂျက် မရှိသေးပါ
            </h2>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              ပထမဆုံး ပရောဂျက်ကို သိမ်းဆည်းရန် MP4, MOV သို့မဟုတ် MKV ဗီဒီယို တင်ပါ။
            </p>
          </div>
          <button
            type="button"
            onClick={onNewProject}
            className="min-h-[46px] px-5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>ပထမဆုံး ပရောဂျက် ဖန်တီးမည်</span>
          </button>
        </div>
      ) : (
        <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
          {projects.map((project) => {
            const confirming = confirmDeleteId === project.id;
            const deleting = deletingId === project.id;
            const isDownloadingRow = downloadingId === project.id;
            const hasFinalMp4 =
              project.status === 'completed' && Boolean(project.finalMp4Url);

            return (
              <div
                key={project.id}
                className="p-4 md:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  {project.thumbnailUrl ? (
                    <img
                      src={resolveApiUrl(project.thumbnailUrl)}
                      alt={project.title}
                      referrerPolicy="no-referrer"
                      className="w-12 h-16 rounded-xl object-cover border border-slate-200 shrink-0 bg-slate-100"
                    />
                  ) : (
                    <div className="w-12 h-16 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center shrink-0">
                      <Film className="w-5 h-5 text-sky-600" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0 space-y-1">
                    <h2 className="text-sm md:text-base font-semibold text-slate-900 truncate">
                      {project.title}
                    </h2>
                    <p className="text-xs text-slate-500 font-mono truncate">
                      <span>{project.filename}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>
                        မူရင်း {formatFileSize(project.fileSize)}
                        {project.finalFileSize
                          ? ` / Final MP4 ${formatFileSize(project.finalFileSize)}`
                          : ''}
                      </span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>
                        {project.durationSeconds > 0
                          ? formatDuration(project.durationSeconds)
                          : '--:--'}
                      </span>
                      {project.finalWidth && project.finalHeight ? (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>
                            {project.finalWidth}×{project.finalHeight}
                          </span>
                        </>
                      ) : project.width && project.height ? (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>
                            {project.width}×{project.height}
                          </span>
                        </>
                      ) : null}
                    </p>
                    <p className="text-xs text-slate-600">
                      <span
                        className={
                          project.status === 'completed'
                            ? 'text-sky-700 font-medium'
                            : project.status === 'error' || project.status === 'blocked'
                              ? 'text-red-600 font-medium'
                              : 'text-slate-700'
                        }
                      >
                        {getStatusLabel(project.status)}
                      </span>
                      <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                      <span className="text-slate-500">
                        {formatRelativeDate(project.createdAt)}
                      </span>
                    </p>
                    {project.errorMessage && (
                      <p className="text-xs text-red-600 break-words line-clamp-2">
                        {project.errorMessage}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {hasFinalMp4 ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenProject(project, 'export')}
                        className="min-h-[44px] px-3.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs md:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        <span>ကြည့်ရှုမည်</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(downloadingId)}
                        onClick={() => void handleDirectDownload(project)}
                        className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs md:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                      >
                        {isDownloadingRow ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {isDownloadingRow
                            ? `${downloadPercent}%`
                            : 'MP4 ဒေါင်းလုဒ်'}
                        </span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenProject(project, 'analysis')}
                      className="min-h-[44px] px-3.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs md:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Activity className="w-4 h-4 text-sky-600" aria-hidden="true" />
                      <span>စတူဒီယို ဖွင့်မည်</span>
                    </button>
                  )}

                  {confirming ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleConfirmDelete(project.id)}
                        className="min-h-[44px] px-3.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                      >
                        {deleting ? 'ဖျက်နေသည်...' : 'အတည်ပြုမည်'}
                      </button>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium whitespace-nowrap"
                      >
                        မဖျက်တော့ပါ
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(project.id)}
                      aria-label={`${project.title} ကို ဖျက်မည်`}
                      className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-white hover:bg-red-50 border border-slate-200 hover:border-red-200 text-slate-500 hover:text-red-600 inline-flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
