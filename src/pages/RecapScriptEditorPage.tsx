import {useEffect, useState} from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  FileText,
  Film,
  Loader2,
  Mic,
  RefreshCw,
  Save,
  Trash2,
  Users,
} from 'lucide-react';
import {StudioStepBar} from '../components/StudioStepBar';
import {
  redubSegmentApi,
  regenerateVoiceoverApi,
  resolveApiUrl,
  updateProjectApi,
} from '../lib/api';
import {formatTimestampPrecise, isProjectActiveProcessing} from '../lib/format';
import type {NaraVoiceOption, RecapProject, ScreenId} from '../types/recap';

interface RecapScriptEditorPageProps {
  project: RecapProject | null;
  voices: NaraVoiceOption[];
  onProjectUpdated: (project: RecapProject) => void;
  onNavigate: (screen: ScreenId) => void;
}

interface SegmentDraft {
  burmeseText: string;
  voiceId: string;
  startStr: string;
  endStr: string;
}

export function RecapScriptEditorPage({
  project,
  voices,
  onProjectUpdated,
  onNavigate,
}: RecapScriptEditorPageProps) {
  const [drafts, setDrafts] = useState<Record<string, SegmentDraft>>({});
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [redubbingId, setRedubbingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [savingCharSpeaker, setSavingCharSpeaker] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ok: boolean; text: string} | null>(null);

  useEffect(() => {
    if (!project) {
      setDrafts({});
      return;
    }
    const next: Record<string, SegmentDraft> = {};
    for (const seg of project.segments) {
      next[seg.id] = {
        burmeseText: seg.burmeseText,
        voiceId: seg.voiceId || project.settings.voiceId || 'shoon',
        startStr: seg.timelineStartSeconds.toFixed(2),
        endStr: seg.timelineEndSeconds.toFixed(2),
      };
    }
    setDrafts(next);
  }, [project]);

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
              ဇာတ်ကောင် Dialogue ဘာသာပြန်များ တည်းဖြတ်ရန် ဗီဒီယိုတစ်ခု တင်ပါ သို့မဟုတ် မှတ်တမ်းမှ ဖွင့်ပါ။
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

  const isRunning = isProjectActiveProcessing(project.status);
  const isBusy =
    saving ||
    regenerating ||
    isRunning ||
    redubbingId !== null ||
    deletingId !== null ||
    savingCharSpeaker !== null;

  async function saveScriptChanges(): Promise<RecapProject | null> {
    if (!project || project.segments.length === 0) {
      return null;
    }
    const segmentEdits = project.segments.map((seg) => {
      const draft = drafts[seg.id];
      const parsedStart = draft ? Number.parseFloat(draft.startStr) : seg.timelineStartSeconds;
      const parsedEnd = draft ? Number.parseFloat(draft.endStr) : seg.timelineEndSeconds;
      const safeStart =
        Number.isFinite(parsedStart) && parsedStart >= 0
          ? parsedStart
          : seg.timelineStartSeconds;
      const safeEnd =
        Number.isFinite(parsedEnd) && parsedEnd > safeStart + 0.1
          ? parsedEnd
          : Math.max(safeStart + 0.25, seg.timelineEndSeconds);

      return {
        id: seg.id,
        burmeseText: (draft?.burmeseText ?? seg.burmeseText).trim(),
        voiceId: draft?.voiceId ?? seg.voiceId,
        timelineStartSeconds: Math.round(safeStart * 1000) / 1000,
        timelineEndSeconds: Math.round(safeEnd * 1000) / 1000,
      };
    });
    const updated = await updateProjectApi(project.id, {segmentEdits});
    onProjectUpdated(updated);
    return updated;
  }

  async function handleSaveEdits() {
    if (!project || project.segments.length === 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      await saveScriptChanges();
      setFeedback({
        ok: true,
        text: 'Dialogue စာသား၊ အသံရွေးချယ်မှုနှင့် Timeline အချိန်ပြင်ဆင်ချက်များကို သိမ်းဆည်းပြီးပါပြီ။',
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'ပြင်ဆင်ချက်များ သိမ်းဆည်း၍မရပါ။',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAndRegenerateVoiceover() {
    if (!project || project.segments.length === 0) return;
    setRegenerating(true);
    setFeedback(null);
    try {
      await saveScriptChanges();
      const {project: started} = await regenerateVoiceoverApi(
        project.id,
        project.settings,
      );
      onProjectUpdated(started);
      setFeedback({
        ok: true,
        text: 'ဇာတ်ကောင်တစ်ဦးချင်းစီ၏ အသံရွေးချယ်မှုနှင့် စာသားများဖြင့် Nara Mini V1 Dubbing အသစ်ထုတ်လုပ်နေပါပြီ။',
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : 'Voiceover အသစ်ပြန်ထုတ်၍မရပါ။',
      });
    } finally {
      setRegenerating(false);
    }
  }

  async function handleCharacterVoiceUpdate(speakerId: string, newVoiceId: string) {
    if (!project || !project.characterVoices) return;
    setSavingCharSpeaker(speakerId);
    setFeedback(null);
    try {
      const nextAssignments = project.characterVoices.map((cv) =>
        cv.speakerId === speakerId ? {...cv, voiceId: newVoiceId} : cv,
      );
      const updated = await updateProjectApi(project.id, {
        characterVoices: nextAssignments,
      });
      onProjectUpdated(updated);
      const charName =
        nextAssignments.find((c) => c.speakerId === speakerId)?.characterLabel || speakerId;
      setFeedback({
        ok: true,
        text: `${charName} အတွက် Nara Mini v1 (${newVoiceId}) ကို သတ်မှတ်ပြီးပါပြီ — အပိုင်းလိုက် Re-dub သို့မဟုတ် Dubbing အားလုံးပြန်ထုတ်ရန် နှိပ်နိုင်ပါသည်။`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'ဇာတ်ကောင်အသံ ပြောင်းလဲ၍မရပါ။',
      });
    } finally {
      setSavingCharSpeaker(null);
    }
  }

  async function handleRedubSingleSegment(segmentId: string, segmentNumber: number) {
    if (!project) return;
    const draft = drafts[segmentId];
    setRedubbingId(segmentId);
    setFeedback(null);
    try {
      const parsedStart = draft ? Number.parseFloat(draft.startStr) : undefined;
      const parsedEnd = draft ? Number.parseFloat(draft.endStr) : undefined;
      const updated = await redubSegmentApi(project.id, segmentId, {
        burmeseText: draft?.burmeseText.trim() || undefined,
        voiceId: draft?.voiceId || undefined,
        timelineStartSeconds:
          typeof parsedStart === 'number' && Number.isFinite(parsedStart) && parsedStart >= 0
            ? parsedStart
            : undefined,
        timelineEndSeconds:
          typeof parsedEnd === 'number' && Number.isFinite(parsedEnd) && parsedEnd > 0
            ? parsedEnd
            : undefined,
      });
      onProjectUpdated(updated);
      setFeedback({
        ok: true,
        text: `အပိုင်း ${segmentNumber} ကို Nara Mini v1 ဖြင့် အသံပြန်သွင်းပြီး Timeline နှင့် စာတန်းထိုးများ ချိန်ကိုက်ပြီးပါပြီ။`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : `အပိုင်း ${segmentNumber} အသံပြန်သွင်း၍မရပါ။`,
      });
    } finally {
      setRedubbingId(null);
    }
  }

  async function handleDeleteSegment(segmentId: string, segmentNumber: number) {
    if (!project) return;
    setDeletingId(segmentId);
    setFeedback(null);
    try {
      const updated = await updateProjectApi(project.id, {
        deleteSegmentIds: [segmentId],
      });
      onProjectUpdated(updated);
      setFeedback({
        ok: true,
        text: `အပိုင်း ${segmentNumber} ကို ဖယ်ရှားပြီး ကျန် Dialogue Timeline နှင့် စာတန်းထိုးများ ပြန်လည်စီစဉ်ပြီးပါပြီ။`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : `အပိုင်း ${segmentNumber} ကို ဖယ်ရှား၍မရပါ။`,
      });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <StudioStepBar activeScreen="script" onNavigate={onNavigate} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">
            Dialogue ဘာသာပြန်နှင့် ဇာတ်ကောင်အသံ တည်းဖြတ်ခန်း
          </h1>
          <p className="text-xs md:text-sm text-slate-500">
            {project.title} — မူရင်းစကားပြောနှင့် မြန်မာဘာသာပြန် ယှဉ်ကြည့်ပြီး ဇာတ်ကောင်အသံ၊ အချိန်နှင့် အပိုင်းလိုက် Dubbing များကို စိတ်ကြိုက်ပြင်ဆင်ပါ။
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {project.segments.length > 0 && (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleSaveEdits()}
                className="min-h-[44px] px-4 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 text-slate-800 text-xs md:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Save className="w-4 h-4 text-sky-600" aria-hidden="true" />
                <span>{saving ? 'သိမ်းဆည်းနေသည်...' : 'ပြင်ဆင်ချက် သိမ်းမည်'}</span>
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleSaveAndRegenerateVoiceover()}
                className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs md:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {regenerating || isRunning ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                )}
                <span>အားလုံး Dubbing ပြန်ထုတ်မည်</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onNavigate('preview')}
            className="min-h-[44px] px-4 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 text-sky-800 text-xs md:text-sm font-semibold inline-flex items-center gap-1.5"
          >
            <Eye className="w-4 h-4 text-sky-600" aria-hidden="true" />
            <span>ဗီဒီယို အကြိုကြည့်မည်</span>
          </button>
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

      {/* Character Voice Consistency Assignment Bar */}
      {project.characterVoices && project.characterVoices.length > 0 && (
        <section className="rounded-2xl bg-white border border-slate-200 p-4 md:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-sky-600 shrink-0" aria-hidden="true" />
              <h2 className="text-sm md:text-base font-semibold text-slate-900">
                ဇာတ်ကောင်အလိုက် Nara Mini v1 အသံသတ်မှတ်ချက်
              </h2>
            </div>
            <span className="text-xs text-slate-500">
              တူညီသော ဇာတ်ကောင်အတွက် ရုပ်ရှင်တစ်လျှောက် အသံတစ်ခုတည်း ထိန်းသိမ်းပေးပါသည်။
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {project.characterVoices.map((cv) => (
              <div
                key={cv.speakerId}
                className="rounded-xl bg-sky-50/50 border border-sky-100 p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      {cv.characterLabel} (Speaker {cv.speakerId})
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {[cv.role, cv.relationship].filter(Boolean).join(' · ') || 'ဇာတ်ကောင်'}
                    </p>
                  </div>
                  {typeof cv.utteranceCount === 'number' && (
                    <span className="text-[11px] font-mono text-sky-800 bg-white border border-sky-200 px-2 py-0.5 rounded-md">
                      {cv.utteranceCount} ကြောင်း
                    </span>
                  )}
                </div>

                <select
                  aria-label={`${cv.characterLabel} Nara Voice`}
                  disabled={isBusy}
                  value={cv.voiceId}
                  onChange={(e) =>
                    void handleCharacterVoiceUpdate(cv.speakerId, e.target.value)
                  }
                  className="w-full min-h-[38px] rounded-lg bg-white border border-slate-300 px-2.5 text-xs font-medium text-slate-900 focus:border-sky-500 focus:outline-none disabled:opacity-60"
                >
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label} ({v.id})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </section>
      )}

      {project.segments.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-100 mx-auto flex items-center justify-center">
            <FileText className="w-6 h-6 text-sky-600" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="text-base font-semibold text-slate-900">
              မြန်မာ Dialogue အပိုင်းများ မရှိသေးပါ
            </h2>
            <p className="text-xs md:text-sm text-slate-500 leading-relaxed">
              ဇာတ်လမ်းစိစစ်မှု စာမျက်နှာတွင် Part 2 လုပ်ငန်းစဉ်ကို စတင်ပြီးမှသာ ဇာတ်ကောင် Dialogue များနှင့် မြန်မာဘာသာပြန်များကို ဤနေရာတွင် တည်းဖြတ်နိုင်ပါမည်။
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('analysis')}
              className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs md:text-sm font-semibold"
            >
              ဇာတ်လမ်းစိစစ်မှုသို့ သွားမည်
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {project.segments.map((segment) => {
            const draft = drafts[segment.id] ?? {
              burmeseText: segment.burmeseText,
              voiceId: segment.voiceId || project.settings.voiceId || 'shoon',
              startStr: segment.timelineStartSeconds.toFixed(2),
              endStr: segment.timelineEndSeconds.toFixed(2),
            };
            const isRedubbingThis = redubbingId === segment.id;
            const isDeletingThis = deletingId === segment.id;
            const charLabel =
              segment.characterLabel ||
              (segment.speakerId ? `ဇာတ်ကောင် ${segment.speakerId}` : 'ဇာတ်ကောင်');

            return (
              <div
                key={segment.id}
                className="rounded-2xl bg-white border border-slate-200 p-4 md:p-5 space-y-3.5"
              >
                {/* Header Row: Segment #, Character Badge, Tone Badge, Voice Selector */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-sky-700">
                      အပိုင်း {segment.index + 1}
                    </span>
                    <span className="font-semibold text-sky-900 bg-sky-50 border border-sky-200 px-2.5 py-0.5 rounded-md">
                      {charLabel}
                      {segment.speakerId ? ` (${segment.speakerId})` : ''}
                    </span>
                    {segment.speakingTone && (
                      <span className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 px-2 py-0.5 rounded-md">
                        {segment.speakingTone}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor={`seg-voice-${segment.id}`}
                      className="text-[11px] font-medium text-slate-600"
                    >
                      အသံ:
                    </label>
                    <select
                      id={`seg-voice-${segment.id}`}
                      disabled={isBusy}
                      value={draft.voiceId}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [segment.id]: {...draft, voiceId: e.target.value},
                        }))
                      }
                      className="min-h-[34px] rounded-lg bg-white border border-slate-300 px-2 text-xs font-medium text-slate-800 focus:border-sky-500 focus:outline-none"
                    >
                      {voices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label} ({v.id})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Side-by-Side Comparison: Original Dialogue vs Natural Burmese Dubbing */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
                      <span className="font-sans font-semibold text-slate-700">
                        မူရင်း Dialogue (Original)
                      </span>
                      <span>
                        {formatTimestampPrecise(segment.sourceStartSeconds)} →{' '}
                        {formatTimestampPrecise(segment.sourceEndSeconds)}
                      </span>
                    </div>
                    <p className="text-xs md:text-sm text-slate-700 leading-relaxed">
                      {segment.originalTranscript || '—'}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-600">
                      <span className="font-semibold text-sky-900">
                        မြန်မာဘာသာပြန် (Dubbing Script)
                      </span>
                      <span className="font-mono text-slate-500">
                        {segment.audioDurationSeconds > 0
                          ? `WAV ${segment.audioDurationSeconds.toFixed(2)}s`
                          : 'WAV မထုတ်ရသေး'}
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      value={draft.burmeseText}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [segment.id]: {...draft, burmeseText: e.target.value},
                        }))
                      }
                      aria-label={`အပိုင်း ${segment.index + 1} မြန်မာဘာသာပြန်`}
                      className="w-full rounded-xl bg-white border border-slate-300 p-3 text-sm text-slate-900 leading-relaxed focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>

                {segment.timingNote && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                    {segment.timingNote}
                  </p>
                )}

                {/* Timing & Single-Segment Re-dub / Audio Preview / Delete Footer */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <label className="inline-flex items-center gap-1.5 text-slate-600">
                      <span>စချိန် (s):</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        disabled={isBusy}
                        value={draft.startStr}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [segment.id]: {...draft, startStr: e.target.value},
                          }))
                        }
                        className="w-20 min-h-[34px] rounded-lg bg-white border border-slate-300 px-2 font-mono text-xs text-slate-900"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-slate-600">
                      <span>ဆုံးချိန် (s):</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0.2"
                        disabled={isBusy}
                        value={draft.endStr}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [segment.id]: {...draft, endStr: e.target.value},
                          }))
                        }
                        className="w-20 min-h-[34px] rounded-lg bg-white border border-slate-300 px-2 font-mono text-xs text-slate-900"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {segment.audioUrl && (
                      <audio
                        controls
                        src={resolveApiUrl(
                          `${segment.audioUrl}?v=${segment.audioDurationSeconds}_${segment.timelineStartSeconds}`,
                        )}
                        className="h-8 w-44 sm:w-52"
                      />
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        void handleRedubSingleSegment(segment.id, segment.index + 1)
                      }
                      className="min-h-[38px] px-3 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {isRedubbingThis ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {isRedubbingThis
                          ? 'အသံသွင်းနေသည်...'
                          : 'ဤအပိုင်း အသံပြန်သွင်းမည်'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        void handleDeleteSegment(segment.id, segment.index + 1)
                      }
                      aria-label={`အပိုင်း ${segment.index + 1} ဖယ်ရှားမည်`}
                      className="min-h-[38px] px-3 rounded-xl bg-white hover:bg-red-50 border border-slate-200 hover:border-red-200 text-slate-700 hover:text-red-700 text-xs font-medium inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      {isDeletingThis ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>ဖယ်ရှားမည်</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
