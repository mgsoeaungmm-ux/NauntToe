import {CheckCircle2, Loader2, RefreshCw, XCircle} from 'lucide-react';
import type {PreparationReport} from '../types/recap';

interface PreparationChecksCardProps {
  report: PreparationReport | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

export function PreparationChecksCard({
  report,
  loading,
  error,
  onRefresh,
}: PreparationChecksCardProps) {
  return (
    <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
      <div className="px-4 py-3.5 md:px-5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
        <div className="min-w-0">
          <h2 className="text-sm md:text-base font-semibold text-slate-900">
            လုပ်ငန်းစဉ် မစတင်မီ စစ်ဆေးချက်များ
          </h2>
          <p className="text-xs text-slate-500">
            ဗီဒီယို၊ FFmpeg၊ Storage၊ API နှင့် Network အခြေအနေ
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={onRefresh}
          className="min-h-[40px] px-3.5 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 hover:border-sky-200 text-sky-700 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>ပြန်စစ်မည်</span>
        </button>
      </div>

      {error ? (
        <div className="p-4 text-xs md:text-sm text-red-700 bg-red-50">
          {error}
        </div>
      ) : loading && !report ? (
        <div className="p-5 flex items-center gap-2.5 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-sky-600" aria-hidden="true" />
          <span>စနစ်အခြေအနေ စစ်ဆေးနေသည်...</span>
        </div>
      ) : report ? (
        <div className="divide-y divide-slate-100">
          {report.checks.map((item) => (
            <div
              key={item.id}
              className="px-4 py-3 md:px-5 flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                {item.ok ? (
                  <CheckCircle2
                    className="w-4 h-4 text-sky-600 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                ) : (
                  <XCircle
                    className="w-4 h-4 text-red-500 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs md:text-sm font-medium text-slate-900">
                    {item.label}
                  </p>
                  <p className="text-xs text-slate-500 break-words">{item.detail}</p>
                </div>
              </div>
              <span
                className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                  item.ok ? 'text-sky-700' : 'text-red-600'
                }`}
              >
                {item.ok ? 'အသင့်' : 'မပြည့်စုံ'}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
