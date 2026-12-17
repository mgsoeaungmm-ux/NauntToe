import {useEffect, useState} from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Film,
  Save,
} from 'lucide-react';
import {StudioStepBar} from '../components/StudioStepBar';
import {updateProjectApi} from '../lib/api';
import {formatTimestampPrecise} from '../lib/format';
import type {RecapProject, ScreenId} from '../types/recap';

interface RecapScriptEditorPageProps {
  project: RecapProject | null;
  onProjectUpdated: (project: RecapProject) => void;
  onNavigate: (screen: ScreenId) => void;
}

export function RecapScriptEditorPage({
  project,
  onProjectUpdated,
  onNavigate,
}: RecapScriptEditorPageProps) {
  const [draftTexts, setDraftTexts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ok: boolean; text: string} | null>(null);

  useEffect(() => {
    if (!project) {
      setDraftTexts({});
      return;
    }
    const next: Record<string, string> = {};
    for (const seg of project.segments) {
      next[seg.id] = seg.burmeseText;
    }
    setDraftTexts(next);
    setFeedback(null);
  }, [project?.id, project?.segments]);

  if (!project) {
    return (
      <div className="space-y-6">
        <StudioStepBar activeScreen="script" onNavigate={onNavigate} />
        <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-100 mx-auto flex items-center justify-center">
            <Film className="w-6 h-6 text-sky-600" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-slate-900">
              ပရောဂျက် မရွေးချယ်ရသေးပါ
            </h1>
            <p className="text-sm text-slate-500">
              မြန်မာ Recap စာသား တည်းဖြတ်ရန် ဗီဒီယိုတစ်ခု တင်ပါ သို့မဟုတ် မှတ်တမ်းမှ ဖွင့်ပါ။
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

  async function handleSaveEdits() {
    if (!project || project.segments.length === 0) {
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const segmentEdits = project.segments.map((seg) => ({
        id: seg.id,
        burmeseText: (draftTexts[seg.id] ?? seg.burmeseText).trim(),
      }));
      const updated = await updateProjectApi(project.id, {segmentEdits});
      onProjectUpdated(updated);
      setFeedback({
        ok: true,
        text: 'မြန်မာ Recap စာသား ပြင်ဆင်ချက်များကို သိမ်းဆည်းပြီးပါပြီ။',
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'စာသား သိမ်းဆည်း၍မရပါ။',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <StudioStepBar activeScreen="script" onNavigate={onNavigate} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">
            မြန်မာ Recap စာသား တည်းဖြတ်ခန်း
          </h1>
          <p className="text-xs md:text-sm text-slate-500">
            {project.title} — မြန်မာဘာသာ Recap Script အပိုင်းများကို စစ်ဆေးပြင်ဆင်ပါ။
          </p>
        </div>

        <div className="flex items-center gap-2">
          {project.segments.length > 0 && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveEdits()}
              className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs md:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{saving ? 'သိမ်းဆည်းနေသည်...' : 'စာသား သိမ်းဆည်းမည်'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('voiceover')}
            className="min-h-[44px] px-4 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs md:text-sm font-semibold inline-flex items-center gap-1.5"
          >
            <span>အသံသွင်းခန်းသို့</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl p-3.5 text-xs md:text-sm flex items-start gap-2.5 border ${
            feedback.ok
              ? 'bg-sky-50 border-sky-200 text-sky-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {project.segments.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-100 mx-auto flex items-center justify-center">
            <FileText className="w-6 h-6 text-sky-600" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="text-base font-semibold text-slate-900">
              မြန်မာ Recap စာသား အပိုင်းများ မရှိသေးပါ
            </h2>
            <p className="text-xs md:text-sm text-slate-500 leading-relaxed">
              Groq AI ဖြင့် မြန်မာဘာသာ Recap Script ထုတ်လုပ်မှု (Part 2) မစတင်ရသေးပါ။
              စာသားအစစ်များ မရှိဘဲ နမူနာစာသား အတုများ ဖန်တီးဖော်ပြခြင်း မပြုပါ။
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('analysis')}
              className="min-h-[44px] px-4 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 text-slate-700 text-xs md:text-sm font-medium"
            >
              ဇာတ်လမ်းစိစစ်မှုသို့ ပြန်သွားမည်
            </button>
            <button
              type="button"
              onClick={() => onNavigate('voiceover')}
              className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs md:text-sm font-semibold"
            >
              Nara Mini V1 အသံ ရွေးချယ်မည်
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {project.segments.map((segment) => (
            <div
              key={segment.id}
              className="rounded-2xl bg-white border border-slate-200 p-4 md:p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-semibold text-sky-700">
                  အပိုင်း {segment.index + 1}
                  {segment.speakerId ? ` · Speaker ${segment.speakerId}` : ''}
                </span>
                <span className="font-mono">
                  {formatTimestampPrecise(segment.sourceStartSeconds)} →{' '}
                  {formatTimestampPrecise(segment.sourceEndSeconds)}
                </span>
              </div>

              {segment.originalTranscript && (
                <p className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-100">
                  {segment.originalTranscript}
                </p>
              )}

              <textarea
                rows={3}
                value={draftTexts[segment.id] ?? segment.burmeseText}
                onChange={(e) =>
                  setDraftTexts((prev) => ({...prev, [segment.id]: e.target.value}))
                }
                aria-label={`အပိုင်း ${segment.index + 1} မြန်မာစာသား`}
                className="w-full rounded-xl bg-white border border-slate-300 p-3 text-sm text-slate-900 leading-relaxed focus:border-sky-500 focus:outline-none"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
