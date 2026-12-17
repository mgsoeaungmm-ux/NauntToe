import {useEffect, useState} from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Film,
  Loader2,
  Mic,
  RefreshCw,
  Settings,
  Volume2,
  XCircle,
} from 'lucide-react';
import {StudioStepBar} from '../components/StudioStepBar';
import {
  fetchSettingsStatus,
  redubSegmentApi,
  regenerateVoiceoverApi,
  resolveApiUrl,
  testNaraVoice,
  testProviderConnection,
  updateProjectApi,
} from '../lib/api';
import {
  formatTimestampPrecise,
  isProjectActiveProcessing,
} from '../lib/format';
import type {
  NaraVoiceOption,
  RecapProject,
  ScreenId,
  SettingsStatusResponse,
  StudioSettings,
} from '../types/recap';

interface VoiceoverStudioPageProps {
  project: RecapProject | null;
  settings: StudioSettings;
  voices: NaraVoiceOption[];
  settingsStatus: SettingsStatusResponse | null;
  onSettingsChange: (next: StudioSettings) => void;
  onProjectUpdated: (project: RecapProject) => void;
  onStatusUpdated: (next: SettingsStatusResponse) => void;
  onNavigate: (screen: ScreenId) => void;
}

export function VoiceoverStudioPage({
  project,
  settings,
  voices,
  settingsStatus,
  onSettingsChange,
  onProjectUpdated,
  onStatusUpdated,
  onNavigate,
}: VoiceoverStudioPageProps) {
  const [savingPref, setSavingPref] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [testingVoice, setTestingVoice] = useState(false);
  const [redubbingId, setRedubbingId] = useState<string | null>(null);
  const [sampleAudioUrl, setSampleAudioUrl] = useState<string | null>(null);
  const [voiceResult, setVoiceResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (sampleAudioUrl) {
        URL.revokeObjectURL(sampleAudioUrl);
      }
    };
  }, [sampleAudioUrl]);

  async function applySettingsPatch(patch: Partial<StudioSettings>) {
    const next = {...settings, ...patch};
    onSettingsChange(next);
    if (!project) return;
    setSavingPref(true);
    try {
      const updated = await updateProjectApi(project.id, {settings: next});
      onProjectUpdated(updated);
    } catch {
      // Keep local choice if network fails transiently
    } finally {
      setSavingPref(false);
    }
  }

  async function handleTestNaraConnection() {
    setTestingConn(true);
    setConnResult(null);
    try {
      const res = await testProviderConnection('nara');
      setConnResult({ok: res.ok, message: res.message});
      const fresh = await fetchSettingsStatus();
      onStatusUpdated(fresh);
    } catch (err) {
      setConnResult({
        ok: false,
        message:
          err instanceof Error ? err.message : 'NOT CONNECTED: စမ်းသပ်၍မရပါ။',
      });
    } finally {
      setTestingConn(false);
    }
  }

  async function handleTestVoice() {
    setTestingVoice(true);
    setVoiceResult(null);
    if (sampleAudioUrl) {
      URL.revokeObjectURL(sampleAudioUrl);
      setSampleAudioUrl(null);
    }
    try {
      const res = await testNaraVoice(settings.voiceId);
      if (res.ok && res.audioBase64) {
        const bin = atob(res.audioBase64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
        const blob = new Blob([bytes], {type: 'audio/wav'});
        setSampleAudioUrl(URL.createObjectURL(blob));
      }
      setVoiceResult({ok: res.ok, message: res.message});
      const fresh = await fetchSettingsStatus();
      onStatusUpdated(fresh);
    } catch (err) {
      setVoiceResult({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Nara Mini V1 အသံ စမ်းသပ်၍မရပါ။',
      });
    } finally {
      setTestingVoice(false);
    }
  }

  async function handleRegenerateProjectVoiceover() {
    if (!project || project.segments.length === 0) return;
    setRegenerating(true);
    setVoiceResult(null);
    try {
      const {project: updated} = await regenerateVoiceoverApi(project.id, settings);
      onProjectUpdated(updated);
      setVoiceResult({
        ok: true,
        message:
          'ရွေးချယ်ထားသော ဇာတ်ကောင်အသံများနှင့် အမြန်နှုန်းဖြင့် Voiceover နှင့် စာတန်းထိုးများ အသစ်ထုတ်လုပ်နေပါပြီ။',
      });
    } catch (err) {
      setVoiceResult({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Voiceover ပြန်ထုတ်၍မရပါ။',
      });
    } finally {
      setRegenerating(false);
    }
  }

  async function handleRedubSegmentQuick(segmentId: string, segNumber: number) {
    if (!project) return;
    setRedubbingId(segmentId);
    setVoiceResult(null);
    try {
      const updated = await redubSegmentApi(project.id, segmentId);
      onProjectUpdated(updated);
      setVoiceResult({
        ok: true,
        message: `အပိုင်း ${segNumber} ကို အသံပြန်သွင်းပြီး Timeline ချိန်ကိုက်ပြီးပါပြီ။`,
      });
    } catch (err) {
      setVoiceResult({
        ok: false,
        message:
          err instanceof Error ? err.message : `အပိုင်း ${segNumber} အသံပြန်သွင်း၍မရပါ။`,
      });
    } finally {
      setRedubbingId(null);
    }
  }

  const naraConnected = settingsStatus?.naraMiniV1.connectionState === 'CONNECTED';
  const isRunning = isProjectActiveProcessing(project?.status);

  return (
    <div className="space-y-6">
      <StudioStepBar activeScreen="voiceover" onNavigate={onNavigate} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">
            အသံသွင်းခန်း (Nara Mini V1)
          </h1>
          <p className="text-xs md:text-sm text-slate-500">
            {settingsStatus?.naraMiniV1.modelId ?? 'YeeNyunn/nara-mini-v1'} မြန်မာအသံ ရွေးချယ်မှုနှင့် Timeline အသံချိန်ကိုက်မှု။
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('subtitles')}
          className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs md:text-sm font-semibold inline-flex items-center gap-1.5"
        >
          <span>စာတန်းထိုးသို့</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Voice Options + Speed + Sample Test */}
        <section className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 p-5 md:p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">
              Nara Mini V1 အသံရွေးချယ်မှု
            </h2>
            {savingPref && (
              <span className="text-xs text-sky-700 font-medium">သိမ်းဆည်းနေသည်...</span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {voices.map((voice) => {
              const selected = settings.voiceId === voice.id;
              return (
                <button
                  key={voice.id}
                  type="button"
                  onClick={() => void applySettingsPatch({voiceId: voice.id})}
                  className={`text-left rounded-xl p-4 border transition-colors ${
                    selected
                      ? 'bg-sky-50 border-sky-500'
                      : 'bg-white border-slate-200 hover:border-sky-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {voice.label}
                    </span>
                    <span
                      className={`text-[11px] font-mono px-2 py-0.5 rounded-md ${
                        selected
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {voice.id}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                    {voice.description}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between text-xs md:text-sm">
              <label htmlFor="voice-speed-range" className="font-medium text-slate-900">
                စကားပြော အမြန်နှုန်း
              </label>
              <span className="font-mono font-semibold text-sky-700">
                {settings.speechSpeed.toFixed(2)}x
              </span>
            </div>
            <input
              id="voice-speed-range"
              type="range"
              min={0.75}
              max={1.5}
              step={0.05}
              value={settings.speechSpeed}
              onChange={(e) =>
                void applySettingsPatch({speechSpeed: Number(e.target.value)})
              }
              className="w-full accent-sky-600"
            />
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={testingVoice}
                onClick={() => void handleTestVoice()}
                className="min-h-[44px] px-4 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 text-slate-800 text-xs md:text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Volume2 className="w-4 h-4 text-sky-600" aria-hidden="true" />
                <span>
                  {testingVoice ? 'အသံ ထုတ်လုပ်နေသည်...' : 'နမူနာအသံ စမ်းသပ်မည်'}
                </span>
              </button>

              {project && project.segments.length > 0 && (
                <button
                  type="button"
                  disabled={regenerating || isRunning}
                  onClick={() => void handleRegenerateProjectVoiceover()}
                  className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs md:text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
                >
                  {regenerating || isRunning ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>ပရောဂျက် Voiceover အသစ်ထုတ်မည်</span>
                </button>
              )}
            </div>

            {voiceResult && (
              <div
                role="status"
                className={`rounded-xl p-3 text-xs flex items-start gap-2 border ${
                  voiceResult.ok
                    ? 'bg-sky-50 border-sky-200 text-sky-900'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {voiceResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{voiceResult.message}</span>
              </div>
            )}

            {sampleAudioUrl && (
              <audio controls autoPlay src={sampleAudioUrl} className="w-full h-10" />
            )}
          </div>
        </section>

        {/* Right: Connection Status + Synced Timeline Audio */}
        <div className="lg:col-span-6 space-y-5">
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Mic className="w-5 h-5 text-sky-600 shrink-0" aria-hidden="true" />
                <div>
                  <h2 className="text-sm md:text-base font-semibold text-slate-900">
                    Nara Mini V1 ချိတ်ဆက်မှု
                  </h2>
                  <p
                    className={`text-xs font-semibold ${
                      naraConnected ? 'text-sky-700' : 'text-red-600'
                    }`}
                  >
                    {settingsStatus?.naraMiniV1.connectionState ?? 'NOT CONNECTED'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="min-h-[38px] px-3 rounded-xl bg-slate-50 hover:bg-sky-50 border border-slate-200 text-xs font-medium text-sky-700 inline-flex items-center gap-1"
              >
                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                <span>ဆက်တင်</span>
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {settingsStatus?.naraMiniV1.detail ??
                'Nara Mini V1 ချိတ်ဆက်မှုကို စစ်ဆေးပါ။'}
            </p>

            <button
              type="button"
              disabled={testingConn}
              onClick={() => void handleTestNaraConnection()}
              className="w-full min-h-[44px] px-4 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs md:text-sm font-semibold disabled:opacity-50"
            >
              {testingConn ? 'စစ်ဆေးနေသည်...' : 'ချိတ်ဆက်မှု စစ်ဆေးမည်'}
            </button>

            {connResult && (
              <div
                role="status"
                className={`rounded-xl p-3 text-xs flex items-start gap-2 border ${
                  connResult.ok
                    ? 'bg-sky-50 border-sky-200 text-sky-900'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {connResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{connResult.message}</span>
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <h2 className="text-sm md:text-base font-semibold text-slate-900">
              ပရောဂျက် Voiceover Timeline ရလဒ်
            </h2>
            {!project ? (
              <div className="text-xs text-slate-500 flex items-center gap-2">
                <Film className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span>ပရောဂျက် မရွေးချယ်ရသေးပါ။</span>
              </div>
            ) : project.combinedVoiceoverUrl ? (
              <div className="space-y-4">
                <div className="rounded-xl bg-sky-50/70 border border-sky-100 p-3.5 space-y-2">
                  <p className="text-xs text-sky-900 font-semibold">
                    ပေါင်းစည်းချိန်ကိုက်ပြီးသား Voiceover Track (WAV)
                  </p>
                  <audio
                    controls
                    src={resolveApiUrl(`${project.combinedVoiceoverUrl}?v=${project.updatedAt}`)}
                    className="w-full h-10"
                  />
                </div>

                {/* Per-segment Voiceover inspection with measured durations */}
                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {project.segments.map((seg) => (
                    <div
                      key={seg.id}
                      className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">
                            အပိုင်း {seg.index + 1} · {seg.audioDurationSeconds.toFixed(2)}s
                          </span>
                          {(seg.characterLabel || seg.voiceId) && (
                            <span className="text-[11px] font-medium text-sky-800 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-md">
                              {seg.characterLabel || 'ဇာတ်ကောင်'} · {seg.voiceId || project.settings.voiceId}
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-slate-500">
                          {formatTimestampPrecise(seg.timelineStartSeconds)} →{' '}
                          {formatTimestampPrecise(seg.timelineEndSeconds)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        {seg.burmeseText}
                      </p>
                      {seg.timingNote && (
                        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
                          {seg.timingNote}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        {seg.audioUrl && (
                          <audio
                            controls
                            src={resolveApiUrl(
                              `${seg.audioUrl}?v=${seg.audioDurationSeconds}_${seg.timelineStartSeconds}`,
                            )}
                            className="flex-1 min-w-[180px] h-8"
                          />
                        )}
                        <button
                          type="button"
                          disabled={isRunning || regenerating || redubbingId !== null}
                          onClick={() =>
                            void handleRedubSegmentQuick(seg.id, seg.index + 1)
                          }
                          className="min-h-[32px] px-2.5 rounded-lg bg-white hover:bg-sky-50 border border-slate-200 text-sky-700 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          {redubbingId === seg.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          ) : (
                            <RefreshCw className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>ပြန်သွင်း</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 leading-relaxed">
                {project.title} အတွက် Voiceover အသံဖိုင် မထုတ်လုပ်ရသေးပါ။ ဇာတ်လမ်းစိစစ်မှု စာမျက်နှာတွင် Part 2 လုပ်ငန်းစဉ်ကို စတင်ပါ။
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
