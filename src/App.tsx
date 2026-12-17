import {useCallback, useEffect, useState} from 'react';
import {AppShell} from './components/AppShell';
import {
  deleteProjectApi,
  fetchProjectById,
  fetchProjects,
  fetchSettingsStatus,
} from './lib/api';
import {DEFAULT_STUDIO_SETTINGS, isProjectActiveProcessing} from './lib/format';
import {DashboardPage} from './pages/DashboardPage';
import {MovieAnalysisPage} from './pages/MovieAnalysisPage';
import {ProjectHistoryPage} from './pages/ProjectHistoryPage';
import {RecapScriptEditorPage} from './pages/RecapScriptEditorPage';
import {RenderExportPage} from './pages/RenderExportPage';
import {SettingsPage} from './pages/SettingsPage';
import {SubtitleEditorPage} from './pages/SubtitleEditorPage';
import {VideoImportPage} from './pages/VideoImportPage';
import {VideoPreviewPage} from './pages/VideoPreviewPage';
import {VoiceoverStudioPage} from './pages/VoiceoverStudioPage';
import type {
  NaraVoiceOption,
  RecapProject,
  ScreenId,
  SettingsStatusResponse,
  StudioSettings,
} from './types/recap';

const FALLBACK_VOICES: NaraVoiceOption[] = [
  {
    id: 'shoon',
    label: 'Shoon (အမျိုးသမီး)',
    language: 'မြန်မာ',
    gender: 'Female',
    description: 'ကြည်လင်ပြတ်သားသော စကားပြော အမျိုးသမီးအသံ (YeeNyunn/nara-mini-v1)',
  },
  {
    id: 'thazin',
    label: 'Thazin (အမျိုးသမီး)',
    language: 'မြန်မာ',
    gender: 'Female',
    description: 'နွေးထွေးညင်သာသော ဇာတ်လမ်းပြော အမျိုးသမီးအသံ (YeeNyunn/nara-mini-v1)',
  },
  {
    id: 'ko-banyar',
    label: 'Ko Banyar (အမျိုးသား)',
    language: 'မြန်မာ',
    gender: 'Male',
    description: 'တည်ငြိမ်ပြတ်သားသော ဇာတ်လမ်းပြော အမျိုးသားအသံ (YeeNyunn/nara-mini-v1)',
  },
  {
    id: 'htet-myat',
    label: 'Htet Myat (အမျိုးသား)',
    language: 'မြန်မာ',
    gender: 'Male',
    description: 'သွက်လက်ပြတ်သားသော အမျိုးသားအသံ (YeeNyunn/nara-mini-v1)',
  },
];

const ACTIVE_PROJECT_STORAGE_KEY = 'nt_recap_active_project_id';
const ACTIVE_SCREEN_STORAGE_KEY = 'nt_recap_active_screen';
const VALID_SCREENS = new Set<ScreenId>([
  'dashboard',
  'import',
  'analysis',
  'script',
  'voiceover',
  'subtitles',
  'preview',
  'export',
  'history',
  'settings',
]);

function readStoredScreen(): ScreenId {
  try {
    const raw = window.localStorage.getItem(ACTIVE_SCREEN_STORAGE_KEY) as ScreenId | null;
    if (raw && VALID_SCREENS.has(raw)) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'dashboard';
}

function readStoredProjectId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export default function App() {
  const [activeScreen, setActiveScreen] = useState<ScreenId>(() => readStoredScreen());
  const [projects, setProjects] = useState<RecapProject[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);

  const [settingsStatus, setSettingsStatus] = useState<SettingsStatusResponse | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(true);

  const [activeProjectId, setActiveProjectId] = useState<string | null>(() =>
    readStoredProjectId(),
  );
  const [studioSettings, setStudioSettings] = useState<StudioSettings>(
    DEFAULT_STUDIO_SETTINGS,
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(ACTIVE_SCREEN_STORAGE_KEY, activeScreen);
    } catch {
      // ignore storage errors
    }
  }, [activeScreen]);

  useEffect(() => {
    try {
      if (activeProjectId) {
        window.localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, activeProjectId);
      } else {
        window.localStorage.removeItem(ACTIVE_PROJECT_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, [activeProjectId]);

  const loadInitialData = useCallback(async () => {
    setProjectsLoading(true);
    setSettingsLoading(true);
    try {
      const [loadedProjects, loadedStatus] = await Promise.all([
        fetchProjects(),
        fetchSettingsStatus(),
      ]);
      setProjects(loadedProjects);
      setSettingsStatus(loadedStatus);

      const storedId = readStoredProjectId();
      const restored = storedId
        ? loadedProjects.find((project) => project.id === storedId) ?? null
        : null;
      if (restored) {
        setActiveProjectId(restored.id);
        setStudioSettings(restored.settings);
      } else {
        if (storedId) {
          setActiveProjectId(null);
        }
        setStudioSettings((prev) => ({
          ...prev,
          voiceId: loadedStatus.defaultVoiceId || prev.voiceId,
        }));
      }
    } catch {
      // Handled smoothly by empty/retry states in UI
    } finally {
      setProjectsLoading(false);
      setSettingsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  const activeProject =
    projects.find((project) => project.id === activeProjectId) ?? null;

  const activeStatus = activeProject?.status;
  useEffect(() => {
    if (!activeProjectId || !isProjectActiveProcessing(activeStatus)) {
      return;
    }
    let cancelled = false;
    const interval = window.setInterval(async () => {
      try {
        const fresh = await fetchProjectById(activeProjectId);
        if (cancelled) return;
        setProjects((prev) =>
          prev.map((p) => (p.id === fresh.id ? fresh : p)),
        );
      } catch {
        // Retry silently on next interval tick
      }
    }, 1200);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [activeProjectId, activeStatus]);

  const voices = settingsStatus?.voices?.length
    ? settingsStatus.voices
    : FALLBACK_VOICES;

  function handleNavigate(screen: ScreenId) {
    setActiveScreen(screen);
    window.scrollTo({top: 0});
  }

  function handleNewProject() {
    setActiveProjectId(null);
    setStudioSettings({
      ...DEFAULT_STUDIO_SETTINGS,
      voiceId: settingsStatus?.defaultVoiceId ?? DEFAULT_STUDIO_SETTINGS.voiceId,
    });
    setActiveScreen('import');
    window.scrollTo({top: 0});
  }

  function handleOpenProject(project: RecapProject, targetScreen: ScreenId = 'analysis') {
    setActiveProjectId(project.id);
    setStudioSettings(project.settings);
    setActiveScreen(targetScreen);
    window.scrollTo({top: 0});
  }

  const handleProjectSaved = useCallback((saved: RecapProject) => {
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === saved.id);
      if (exists) {
        return prev.map((p) => (p.id === saved.id ? saved : p));
      }
      return [saved, ...prev];
    });
    setActiveProjectId(saved.id);
    setStudioSettings(saved.settings);
  }, []);

  async function handleProjectCleared() {
    if (activeProjectId) {
      const idToRemove = activeProjectId;
      setActiveProjectId(null);
      try {
        await deleteProjectApi(idToRemove);
        setProjects((prev) => prev.filter((p) => p.id !== idToRemove));
      } catch {
        // Ignore if already removed
      }
    }
  }

  async function handleDeleteProject(id: string) {
    await deleteProjectApi(id);
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (activeProjectId === id) {
      setActiveProjectId(null);
    }
  }

  return (
    <AppShell
      activeScreen={activeScreen}
      onNavigate={handleNavigate}
      onNewProject={handleNewProject}
    >
      {activeScreen === 'dashboard' && (
        <DashboardPage
          projects={projects}
          loading={projectsLoading}
          onNewProject={handleNewProject}
          onOpenProject={handleOpenProject}
          onNavigate={handleNavigate}
        />
      )}

      {activeScreen === 'import' && (
        <VideoImportPage
          activeProject={activeProject}
          settings={studioSettings}
          onProjectSaved={handleProjectSaved}
          onProjectCleared={handleProjectCleared}
          onNavigate={handleNavigate}
        />
      )}

      {activeScreen === 'analysis' && (
        <MovieAnalysisPage
          project={activeProject}
          settings={studioSettings}
          voices={voices}
          settingsStatus={settingsStatus}
          onProjectUpdated={handleProjectSaved}
          onNavigate={handleNavigate}
        />
      )}

      {activeScreen === 'script' && (
        <RecapScriptEditorPage
          project={activeProject}
          voices={voices}
          onProjectUpdated={handleProjectSaved}
          onNavigate={handleNavigate}
        />
      )}

      {activeScreen === 'voiceover' && (
        <VoiceoverStudioPage
          project={activeProject}
          settings={studioSettings}
          voices={voices}
          settingsStatus={settingsStatus}
          onSettingsChange={setStudioSettings}
          onProjectUpdated={handleProjectSaved}
          onStatusUpdated={(next) => setSettingsStatus(next)}
          onNavigate={handleNavigate}
        />
      )}

      {activeScreen === 'subtitles' && (
        <SubtitleEditorPage
          project={activeProject}
          settings={studioSettings}
          onSettingsChange={setStudioSettings}
          onProjectUpdated={handleProjectSaved}
          onNavigate={handleNavigate}
        />
      )}

      {activeScreen === 'preview' && (
        <VideoPreviewPage
          project={activeProject}
          settings={studioSettings}
          onNavigate={handleNavigate}
        />
      )}

      {activeScreen === 'export' && (
        <RenderExportPage
          project={activeProject}
          voices={voices}
          onProjectUpdated={handleProjectSaved}
          onNavigate={handleNavigate}
        />
      )}

      {activeScreen === 'history' && (
        <ProjectHistoryPage
          projects={projects}
          loading={projectsLoading}
          onNewProject={handleNewProject}
          onOpenProject={handleOpenProject}
          onDeleteProject={handleDeleteProject}
        />
      )}

      {activeScreen === 'settings' && (
        <SettingsPage
          status={settingsStatus}
          loading={settingsLoading}
          onStatusUpdated={(next) => setSettingsStatus(next)}
        />
      )}
    </AppShell>
  );
}
