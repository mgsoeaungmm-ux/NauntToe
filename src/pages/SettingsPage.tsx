import {useEffect, useState, type FormEvent} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Server,
  Smartphone,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  fetchSettingsStatus,
  getConfiguredApiBaseUrl,
  saveSettingsKeys,
  setRuntimeApiBaseUrl,
  testNaraVoice,
  testProviderConnection,
} from '../lib/api';
import type {SettingsStatusResponse} from '../types/recap';

interface SettingsPageProps {
  status: SettingsStatusResponse | null;
  loading: boolean;
  onStatusUpdated: (next: SettingsStatusResponse) => void;
}

export function SettingsPage({
  status,
  loading,
  onStatusUpdated,
}: SettingsPageProps) {
  const [groqInput, setGroqInput] = useState('');
  const [assemblyInput, setAssemblyInput] = useState('');
  const [hfTokenInput, setHfTokenInput] = useState('');
  const [groqModelInput, setGroqModelInput] = useState('llama-3.3-70b-versatile');
  const [naraEndpointInput, setNaraEndpointInput] = useState('');
  const [backendUrlInput, setBackendUrlInput] = useState('');

  const [savingKeys, setSavingKeys] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [testingGroq, setTestingGroq] = useState(false);
  const [groqTestResult, setGroqTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [testingAssembly, setTestingAssembly] = useState(false);
  const [assemblyTestResult, setAssemblyTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [testingNaraConn, setTestingNaraConn] = useState(false);
  const [naraConnResult, setNaraConnResult] = useState<{
    ok: boolean;
    connectionState?: 'CONNECTED' | 'NOT CONNECTED';
    message: string;
  } | null>(null);

  const [testingVoice, setTestingVoice] = useState(false);
  const [testAudioUrl, setTestAudioUrl] = useState<string | null>(null);
  const [voiceTestResult, setVoiceTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (status) {
      setGroqModelInput(status.groq.selectedModel || 'llama-3.3-70b-versatile');
      setNaraEndpointInput(status.naraMiniV1.endpointUrl || '');
    }
  }, [status?.groq.selectedModel, status?.naraMiniV1.endpointUrl]);

  useEffect(() => {
    setBackendUrlInput(getConfiguredApiBaseUrl());
  }, []);

  useEffect(() => {
    return () => {
      if (testAudioUrl) {
        URL.revokeObjectURL(testAudioUrl);
      }
    };
  }, [testAudioUrl]);

  async function handleSaveSettings(event: FormEvent) {
    event.preventDefault();
    setSavingKeys(true);
    setSaveMessage(null);
    try {
      const updated = await saveSettingsKeys({
        groqApiKey: groqInput.trim() || undefined,
        assemblyAiApiKey: assemblyInput.trim() || undefined,
        hfToken: hfTokenInput.trim() || undefined,
        groqModel: groqModelInput.trim() || 'llama-3.3-70b-versatile',
        naraEndpoint: naraEndpointInput.trim(),
      });
      onStatusUpdated(updated);
      setGroqInput('');
      setAssemblyInput('');
      setHfTokenInput('');
      setGroqTestResult(null);
      setAssemblyTestResult(null);
      setNaraConnResult(null);
      setSaveMessage({
        ok: true,
        text: 'API Keys နှင့် Model ဆက်တင်များကို Backend တွင် လုံခြုံစွာ သိမ်းဆည်းပြီးပါပြီ။',
      });
    } catch (error) {
      setSaveMessage({
        ok: false,
        text: error instanceof Error ? error.message : 'ဆက်တင်များ သိမ်းဆည်း၍မရပါ။',
      });
    } finally {
      setSavingKeys(false);
    }
  }

  async function handleClearSecret(provider: 'groq' | 'assemblyai' | 'hf') {
    setSavingKeys(true);
    setSaveMessage(null);
    try {
      const updated = await saveSettingsKeys(
        provider === 'groq'
          ? {clearGroq: true}
          : provider === 'assemblyai'
            ? {clearAssemblyAi: true}
            : {clearHfToken: true},
      );
      onStatusUpdated(updated);
      if (provider === 'groq') setGroqTestResult(null);
      if (provider === 'assemblyai') setAssemblyTestResult(null);
      if (provider === 'hf') setNaraConnResult(null);
      setSaveMessage({
        ok: true,
        text: 'သိမ်းဆည်းထားသော Key / Token ကို Backend မှ ဖယ်ရှားပြီးပါပြီ။',
      });
    } catch (error) {
      setSaveMessage({
        ok: false,
        text: error instanceof Error ? error.message : 'ဖယ်ရှား၍မရပါ။',
      });
    } finally {
      setSavingKeys(false);
    }
  }

  async function handleTestConnection(service: 'groq' | 'assemblyai' | 'nara') {
    if (service === 'groq') {
      setTestingGroq(true);
      setGroqTestResult(null);
      try {
        const res = await testProviderConnection('groq');
        setGroqTestResult(res);
      } catch (error) {
        setGroqTestResult({
          ok: false,
          message: error instanceof Error ? error.message : 'ချိတ်ဆက်မှု စမ်းသပ်ခြင်း မအောင်မြင်ပါ။',
        });
      } finally {
        setTestingGroq(false);
      }
      return;
    }

    if (service === 'assemblyai') {
      setTestingAssembly(true);
      setAssemblyTestResult(null);
      try {
        const res = await testProviderConnection('assemblyai');
        setAssemblyTestResult(res);
      } catch (error) {
        setAssemblyTestResult({
          ok: false,
          message: error instanceof Error ? error.message : 'ချိတ်ဆက်မှု စမ်းသပ်ခြင်း မအောင်မြင်ပါ။',
        });
      } finally {
        setTestingAssembly(false);
      }
      return;
    }

    setTestingNaraConn(true);
    setNaraConnResult(null);
    try {
      const res = await testProviderConnection('nara');
      setNaraConnResult(res);
      const freshStatus = await fetchSettingsStatus();
      onStatusUpdated(freshStatus);
    } catch (error) {
      setNaraConnResult({
        ok: false,
        connectionState: 'NOT CONNECTED',
        message:
          error instanceof Error
            ? `NOT CONNECTED: ${error.message}`
            : 'NOT CONNECTED: Nara Mini v1 ချိတ်ဆက်၍မရပါ။',
      });
    } finally {
      setTestingNaraConn(false);
    }
  }

  async function handleDefaultVoiceChange(voiceId: string) {
    try {
      const updated = await saveSettingsKeys({defaultVoiceId: voiceId});
      onStatusUpdated(updated);
      setVoiceTestResult(null);
    } catch {
      // ignore non-critical error
    }
  }

  async function handleTestVoice() {
    if (!status) return;
    setTestingVoice(true);
    setVoiceTestResult(null);
    if (testAudioUrl) {
      URL.revokeObjectURL(testAudioUrl);
      setTestAudioUrl(null);
    }

    try {
      const res = await testNaraVoice(status.defaultVoiceId);
      if (res.ok && res.audioBase64) {
        const bin = atob(res.audioBase64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
        const blob = new Blob([bytes], {type: 'audio/wav'});
        setTestAudioUrl(URL.createObjectURL(blob));
      }
      setVoiceTestResult({ok: res.ok, message: res.message});
      const freshStatus = await fetchSettingsStatus();
      onStatusUpdated(freshStatus);
    } catch (error) {
      setVoiceTestResult({
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : 'Nara Mini v1 စမ်းသပ်နေစဉ် အမှားဖြစ်ပေါ်ပါသည်။',
      });
    } finally {
      setTestingVoice(false);
    }
  }

  function handleSaveBackendUrl() {
    setRuntimeApiBaseUrl(backendUrlInput);
    setSaveMessage({
      ok: true,
      text: backendUrlInput.trim()
        ? 'Android API Server URL ကို သိမ်းဆည်းပြီးပါပြီ။'
        : 'Default Same-Origin API URL သို့ ပြန်လည်သတ်မှတ်ပြီးပါပြီ။',
    });
  }

  if (loading && !status) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-40 bg-slate-100 rounded-lg" />
        <div className="h-64 rounded-2xl bg-slate-50 border border-slate-200" />
        <div className="h-52 rounded-2xl bg-slate-50 border border-slate-200" />
      </div>
    );
  }

  const groqModelChoices = Array.from(
    new Set([
      'llama-3.3-70b-versatile',
      ...(status?.groq.availableModels ?? []),
      groqModelInput,
    ].filter(Boolean)),
  );

  const naraConnected = status?.naraMiniV1.connectionState === 'CONNECTED';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-slate-900">ဆက်တင်</h1>
        <p className="text-xs md:text-sm text-slate-500">
          Groq, AssemblyAI, Hugging Face Token (HF_TOKEN) နှင့် Nara Mini v1 ({status?.naraMiniV1.modelId ?? 'YeeNyunn/nara-mini-v1'}) ဆက်တင်များ။
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: API Keys & Model Config */}
        <form
          onSubmit={handleSaveSettings}
          className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 md:p-6 space-y-6"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5 text-sky-600" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                API Keys နှင့် AI မော်ဒယ် ဆက်တင်များ
              </h2>
              <p className="text-xs text-slate-500">
                API Keys နှင့် HF_TOKEN တို့ကို Backend Secure Storage တွင်သာ Encrypt လုပ်သိမ်းဆည်းပြီး Log ထဲတွင် ဘယ်တော့မှ မဖော်ပြပါ။
              </p>
            </div>
          </div>

          {saveMessage && (
            <div
              role="status"
              className={`rounded-xl p-3.5 text-xs md:text-sm flex items-start gap-2.5 border ${
                saveMessage.ok
                  ? 'bg-sky-50 border-sky-200 text-sky-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {saveMessage.ok ? (
                <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{saveMessage.text}</span>
            </div>
          )}

          {/* Groq API Key + Model */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="groq-api-key" className="text-sm font-medium text-slate-900">
                Groq API Key
              </label>
              <span className="text-xs font-mono text-slate-500">
                {status?.groq.keyStatus.configured
                  ? `သိမ်းထားပြီး (${status.groq.keyStatus.maskedHint})`
                  : 'မရှိသေးပါ'}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="groq-api-key"
                type="password"
                autoComplete="off"
                placeholder={
                  status?.groq.keyStatus.configured
                    ? 'Groq API Key အသစ်ထည့်ရန်'
                    : 'gsk_...'
                }
                value={groqInput}
                onChange={(e) => setGroqInput(e.target.value)}
                className="flex-1 min-h-[46px] px-3.5 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={testingGroq}
                onClick={() => void handleTestConnection('groq')}
                className="min-h-[46px] px-4 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs md:text-sm font-medium disabled:opacity-45 whitespace-nowrap"
              >
                {testingGroq ? 'စမ်းသပ်နေသည်...' : 'ချိတ်ဆက်မှု စမ်းသပ်မည်'}
              </button>
              {status?.groq.keyStatus.source === 'settings' && (
                <button
                  type="button"
                  disabled={savingKeys}
                  onClick={() => void handleClearSecret('groq')}
                  className="min-h-[46px] px-3.5 rounded-xl bg-white hover:bg-red-50 border border-slate-200 text-slate-600 hover:text-red-600 text-xs font-medium whitespace-nowrap"
                >
                  ဖယ်ရှားမည်
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="groq-model-select" className="block text-xs font-medium text-slate-600">
                Groq Recap Model
              </label>
              <select
                id="groq-model-select"
                value={groqModelInput}
                onChange={(e) => setGroqModelInput(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
              >
                {groqModelChoices.map((modelId) => (
                  <option key={modelId} value={modelId}>
                    {modelId}
                    {modelId === 'llama-3.3-70b-versatile' ? ' (Default)' : ''}
                  </option>
                ))}
              </select>
            </div>

            {groqTestResult && (
              <p
                role="status"
                className={`text-xs flex items-start gap-1.5 ${
                  groqTestResult.ok ? 'text-sky-700' : 'text-red-600'
                }`}
              >
                {groqTestResult.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{groqTestResult.message}</span>
              </p>
            )}
          </div>

          <div className="h-px bg-slate-200" />

          {/* AssemblyAI API Key */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="assemblyai-api-key" className="text-sm font-medium text-slate-900">
                AssemblyAI API Key
              </label>
              <span className="text-xs font-mono text-slate-500">
                {status?.assemblyAi.keyStatus.configured
                  ? `သိမ်းထားပြီး (${status.assemblyAi.keyStatus.maskedHint})`
                  : 'မရှိသေးပါ'}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="assemblyai-api-key"
                type="password"
                autoComplete="off"
                placeholder={
                  status?.assemblyAi.keyStatus.configured
                    ? 'AssemblyAI Key အသစ်ထည့်ရန်'
                    : 'AssemblyAI API Key ထည့်သွင်းပါ'
                }
                value={assemblyInput}
                onChange={(e) => setAssemblyInput(e.target.value)}
                className="flex-1 min-h-[46px] px-3.5 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={testingAssembly}
                onClick={() => void handleTestConnection('assemblyai')}
                className="min-h-[46px] px-4 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs md:text-sm font-medium disabled:opacity-45 whitespace-nowrap"
              >
                {testingAssembly ? 'စမ်းသပ်နေသည်...' : 'ချိတ်ဆက်မှု စမ်းသပ်မည်'}
              </button>
              {status?.assemblyAi.keyStatus.source === 'settings' && (
                <button
                  type="button"
                  disabled={savingKeys}
                  onClick={() => void handleClearSecret('assemblyai')}
                  className="min-h-[46px] px-3.5 rounded-xl bg-white hover:bg-red-50 border border-slate-200 text-slate-600 hover:text-red-600 text-xs font-medium whitespace-nowrap"
                >
                  ဖယ်ရှားမည်
                </button>
              )}
            </div>

            {assemblyTestResult && (
              <p
                role="status"
                className={`text-xs flex items-start gap-1.5 ${
                  assemblyTestResult.ok ? 'text-sky-700' : 'text-red-600'
                }`}
              >
                {assemblyTestResult.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{assemblyTestResult.message}</span>
              </p>
            )}
          </div>

          <div className="h-px bg-slate-200" />

          {/* Hugging Face Token (HF_TOKEN) & Optional Nara Endpoint */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="hf-token-input" className="text-sm font-medium text-slate-900">
                Hugging Face Token (HF_TOKEN)
              </label>
              <span className="text-xs font-mono text-slate-500">
                {status?.naraMiniV1.hfTokenStatus.configured
                  ? `သိမ်းထားပြီး (${status.naraMiniV1.hfTokenStatus.maskedHint})`
                  : 'မရှိသေးပါ'}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="hf-token-input"
                type="password"
                autoComplete="off"
                placeholder={
                  status?.naraMiniV1.hfTokenStatus.configured
                    ? 'HF_TOKEN အသစ်ထည့်ရန်'
                    : 'hf_...'
                }
                value={hfTokenInput}
                onChange={(e) => setHfTokenInput(e.target.value)}
                className="flex-1 min-h-[46px] px-3.5 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
              />
              {status?.naraMiniV1.hfTokenStatus.source === 'settings' && (
                <button
                  type="button"
                  disabled={savingKeys}
                  onClick={() => void handleClearSecret('hf')}
                  className="min-h-[46px] px-3.5 rounded-xl bg-white hover:bg-red-50 border border-slate-200 text-slate-600 hover:text-red-600 text-xs font-medium whitespace-nowrap"
                >
                  ဖယ်ရှားမည်
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="nara-endpoint-input" className="block text-xs font-medium text-slate-600">
                Nara Mini v1 Hosting / Gradio Endpoint (Optional — Local ONNX သုံးလျှင် ဗလာထားပါ)
              </label>
              <input
                id="nara-endpoint-input"
                type="url"
                placeholder="https://... (Gradio သို့မဟုတ် Hosting URL ရှိမှ ထည့်ပါ)"
                value={naraEndpointInput}
                onChange={(e) => setNaraEndpointInput(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingKeys}
            className="min-h-[48px] px-6 rounded-xl bg-sky-600 hover:bg-sky-500 active:bg-sky-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
          >
            {savingKeys ? 'သိမ်းဆည်းနေသည်...' : 'ဆက်တင် သိမ်းဆည်းမည်'}
          </button>
        </form>

        {/* Right: Nara Mini V1 Honest Status + Voice + Android Backend URL */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-2xl bg-white border border-slate-200 p-5 md:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center shrink-0">
                  <Volume2 className="w-5 h-5 text-sky-600" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Nara Mini V1</h2>
                  <p
                    className={`text-xs font-semibold ${
                      naraConnected ? 'text-sky-700' : 'text-red-600'
                    }`}
                  >
                    {status?.naraMiniV1.connectionState ?? 'NOT CONNECTED'}
                  </p>
                </div>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {status?.naraMiniV1.detail}
            </p>

            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">မော်ဒယ် ID</dt>
                <dd className="font-mono text-slate-900">
                  {status?.naraMiniV1.modelId ?? 'YeeNyunn/nara-mini-v1'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">စနစ်အမျိုးအစား</dt>
                <dd className="text-slate-900 font-medium">
                  {status?.naraMiniV1.mode === 'remote-endpoint'
                    ? 'Remote Endpoint'
                    : 'Local ONNX CPU'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Local ONNX Voices</dt>
                <dd className="font-mono text-slate-900">
                  {status?.naraMiniV1.cachedVoices?.length
                    ? status.naraMiniV1.cachedVoices.join(', ')
                    : 'မရှိသေးပါ'}
                </dd>
              </div>
            </dl>

            <div className="space-y-2">
              <label
                htmlFor="settings-nara-voice"
                className="block text-xs font-medium text-slate-600"
              >
                အသံရွေးချယ်မှု (shoon, thazin, ko-banyar, htet-myat)
              </label>
              <select
                id="settings-nara-voice"
                value={status?.defaultVoiceId ?? 'shoon'}
                onChange={(e) => void handleDefaultVoiceChange(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
              >
                {(status?.voices ?? []).map((voice) => (
                  <option key={voice.id} value={voice.id}>
                    {voice.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={testingNaraConn || !status}
                onClick={() => void handleTestConnection('nara')}
                className="min-h-[46px] px-4 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs md:text-sm font-semibold disabled:opacity-50"
              >
                {testingNaraConn ? 'စစ်ဆေးနေသည်...' : 'ချိတ်ဆက်မှု စစ်ဆေးမည်'}
              </button>
              <button
                type="button"
                disabled={testingVoice || !status}
                onClick={() => void handleTestVoice()}
                className="min-h-[46px] px-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs md:text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Volume2 className="w-4 h-4 text-sky-600" aria-hidden="true" />
                <span>{testingVoice ? 'ထုတ်လုပ်နေသည်...' : 'အသံ စမ်းသပ်မည်'}</span>
              </button>
            </div>

            {naraConnResult && (
              <div
                role="status"
                className={`rounded-xl p-3 text-xs flex items-start gap-2 border ${
                  naraConnResult.ok
                    ? 'bg-sky-50 border-sky-200 text-sky-900'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {naraConnResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{naraConnResult.message}</span>
              </div>
            )}

            {voiceTestResult && (
              <div
                role="status"
                className={`rounded-xl p-3 text-xs flex items-start gap-2 border ${
                  voiceTestResult.ok
                    ? 'bg-sky-50 border-sky-200 text-sky-900'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {voiceTestResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{voiceTestResult.message}</span>
              </div>
            )}

            {testAudioUrl && (
              <audio controls autoPlay src={testAudioUrl} className="w-full h-10" />
            )}
          </div>

          {/* Android API Server & System Summary */}
          <div className="rounded-2xl bg-white border border-slate-200 p-5 md:p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Smartphone className="w-4 h-4 text-sky-600" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">
                Android APK & FFmpeg အခြေအနေ
              </h2>
            </div>

            <div className="space-y-2">
              <label htmlFor="android-api-url" className="block text-xs font-medium text-slate-600">
                Backend Server URL (Android APK မှ ချိတ်ဆက်ရန်)
              </label>
              <div className="flex gap-2">
                <input
                  id="android-api-url"
                  type="url"
                  placeholder="https://your-server-url.run.app"
                  value={backendUrlInput}
                  onChange={(e) => setBackendUrlInput(e.target.value)}
                  className="flex-1 min-h-[42px] px-3 rounded-xl bg-white border border-slate-300 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveBackendUrl}
                  className="min-h-[42px] px-3.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs font-semibold whitespace-nowrap"
                >
                  သတ်မှတ်မည်
                </button>
              </div>
            </div>

            <div className="h-px bg-slate-100" />

            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-slate-500 inline-flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
                  <span>FFmpeg / FFprobe</span>
                </dt>
                <dd
                  className={
                    status?.ffmpeg.available
                      ? 'text-sky-700 font-semibold'
                      : 'text-red-600 font-semibold'
                  }
                >
                  {status?.ffmpeg.available ? 'အသင့်ရှိသည်' : 'မတွေ့ရှိပါ'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl bg-sky-50/60 border border-sky-200 p-5 space-y-2.5">
            <h2 className="text-sm font-semibold text-sky-950">
              API အသုံးပြုမှု နှင့် Free / Rate Limit သတိပြုရန်
            </h2>
            <ul className="space-y-1.5 text-xs text-sky-900/90 leading-relaxed list-disc pl-4">
              <li>
                <strong>Groq API:</strong> Free Tier တွင် တစ်မိနစ်လျှင် Request နှင့် Token Rate Limit ကန့်သတ်ချက်ရှိပါသည်။
              </li>
              <li>
                <strong>AssemblyAI:</strong> Free Credit ကုန်ဆုံးပါက Account Plan ပေါ်မူတည်၍ ကန့်သတ်ချက် ရှိနိုင်ပါသည်။
              </li>
              <li>
                <strong>Nara Mini V1:</strong> YeeNyunn/nara-mini-v1 ကို Local ONNX CPU ဖြင့် Backend တွင် စမ်းသပ်/သုံးစွဲနိုင်သော်လည်း အခမဲ့ Cloud TTS Hosting အမြဲဖွင့်ပေးထားခြင်း မရှိပါ။ Remote Endpoint သုံးလိုပါက ကိုယ်ပိုင် Gradio / Hugging Face Space URL ထည့်သွင်းရပါမည်။
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
