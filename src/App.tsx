import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Database, Dumbbell, WifiOff } from 'lucide-react';
import { db } from './db/db';
import { ensureSeedExercises } from './db/seed';
import { BottomNav } from './components/BottomNav';
import { RestTimerBar, type RestTimerState } from './components/RestTimerBar';
import { DashboardView } from './components/DashboardView';
import type { AppSettings, AppTab } from './types/models';
import { subscribeAiFallback } from './utils/aiClient';
import { loadSettings, saveSettings } from './utils/storage';
import { t } from './i18n/translations';

const WorkoutView = lazy(() =>
  import('./components/WorkoutView').then((mod) => ({ default: mod.WorkoutView })),
);

const AnalyticsView = lazy(() =>
  import('./components/AnalyticsView').then((mod) => ({ default: mod.AnalyticsView })),
);

const SettingsView = lazy(() =>
  import('./components/SettingsView').then((mod) => ({ default: mod.SettingsView })),
);

function getInitialTab(): AppTab {
  if (typeof window === 'undefined') return 'dashboard';
  const param = new URLSearchParams(window.location.search).get('tab');
  if (param === 'dashboard' || param === 'workout' || param === 'analytics' || param === 'settings') {
    return param;
  }
  return 'dashboard';
}

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>(getInitialTab);
  const [dbReady, setDbReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [restTimer, setRestTimer] = useState<RestTimerState | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [pendingDetailWorkoutId, setPendingDetailWorkoutId] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  useEffect(() => {
    document.documentElement.lang =
      settings.language === 'zh-HK'
        ? 'zh-Hant-HK'
        : settings.language === 'zh-CN'
          ? 'zh-Hans-CN'
          : 'en';
  }, [settings.language]);

  useEffect(() => {
    let active = true;
    ensureSeedExercises()
      .then(() => {
        if (active) setDbReady(true);
      })
      .catch((err: unknown) => {
        if (active) {
          setDbError(err instanceof Error ? err.message : '本地資料庫初始化失敗');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const id = window.setTimeout(() => setToastMessage(null), 3600);
    return () => window.clearTimeout(id);
  }, [toastMessage]);

  useEffect(() => {
    if (!fallbackNotice) return;
    const id = window.setTimeout(() => setFallbackNotice(null), 5000);
    return () => window.clearTimeout(id);
  }, [fallbackNotice]);

  useEffect(() => {
    return subscribeAiFallback((ev) => {
      setFallbackNotice(`主模型忙碌，已自動切換備援模型（${ev.toModel}）完成`);
    });
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleSelectTab = useCallback((tab: AppTab) => {
    setActiveTab(tab);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    window.history.replaceState({}, '', url.toString());
  }, []);

  const handleStartRestTimer = useCallback(
    (overrideSeconds?: 60 | 90 | 120) => {
      const duration = overrideSeconds ?? settings.defaultRestSeconds;
      const now = Date.now();
      setRestTimer({
        id: now,
        durationSeconds: duration,
        endTimeMs: now + duration * 1000,
      });
    },
    [settings.defaultRestSeconds],
  );

  const handleAddRestSeconds = useCallback((delta: number) => {
    setRestTimer((prev) => {
      if (!prev) return prev;
      const now = Date.now();
      const baseEnd = Math.max(prev.endTimeMs, now);
      return {
        id: now,
        durationSeconds: prev.durationSeconds + delta,
        endTimeMs: baseEnd + delta * 1000,
      };
    });
  }, []);

  const exercises = useLiveQuery(() => db.exercises.orderBy('createdAt').toArray(), []);
  const activeWorkout = useLiveQuery(
    () => db.workouts.where('status').equals('in_progress').first(),
    [],
  );
  const bodyMetrics = useLiveQuery(
    () => db.bodyMetrics.orderBy('recordedAt').reverse().toArray(),
    [],
  );

  const latestWeightKg =
    bodyMetrics?.find((item) => item.weightKg !== null)?.weightKg ?? null;

  return (
    <div className="min-h-dvh bg-bg-canvas text-text-primary">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent-volt focus:px-4 focus:py-2 focus:font-bold focus:text-bg-canvas"
      >
        {t(settings.language, 'skipToContent')}
      </a>

      {/* Fixed Top High-Contrast Toast & AI Auto-Fallback Stack (above modals) */}
      {(toastMessage || fallbackNotice) && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 z-[60] space-y-2 px-4"
          style={{ top: 'calc(4.1rem + var(--safe-top))' }}
        >
          {fallbackNotice && (
            <div className="mx-auto max-w-md rounded-xl border border-accent-cyan bg-bg-surface/95 px-4 py-2.5 text-xs font-extrabold text-accent-cyan shadow-2xl backdrop-blur-md">
              {fallbackNotice}
            </div>
          )}
          {toastMessage && (
            <div className="mx-auto max-w-md rounded-xl border border-accent-volt bg-accent-volt px-4 py-2.5 text-sm font-extrabold text-bg-canvas shadow-2xl">
              {toastMessage}
            </div>
          )}
        </div>
      )}

      <div
        className="mx-auto flex min-h-dvh max-w-md flex-col"
        style={{ paddingTop: 'var(--safe-top)' }}
      >
        {/* Compact high-contrast top bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-border-subtle bg-bg-canvas/95 px-4 py-3 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-bg-surface">
              <Dumbbell className="h-4 w-4 text-accent-volt" strokeWidth={2.25} aria-hidden="true" />
            </span>
            <h1 className="text-lg font-extrabold tracking-tight text-text-primary" translate="no">
              IronLog
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {isOffline && (
              <span className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-bg-surface px-2 py-1 text-xs font-medium text-accent-cyan">
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                {t(settings.language, 'offlineMode')}
              </span>
            )}
            <span
              className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-bg-surface px-2.5 py-1 text-xs font-medium text-text-muted"
              title="IndexedDB 本地離線儲存狀態"
            >
              <Database
                className={`h-3.5 w-3.5 ${dbReady ? 'text-accent-volt' : 'text-text-muted'}`}
                aria-hidden="true"
              />
              {dbReady ? t(settings.language, 'instantSave') : t(settings.language, 'loading')}
            </span>
          </div>
        </header>

        {/* Main Scrollable Content */}
        <main
          id="main-content"
          className="flex-1 px-4 pt-4"
          style={{
            paddingBottom: restTimer
              ? 'calc(13.5rem + var(--safe-bottom))'
              : 'calc(5.5rem + var(--safe-bottom))',
          }}
        >
          {dbError && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-danger/50 bg-danger/10 p-4 text-sm text-text-primary"
            >
              本地資料庫發生錯誤：{dbError}。請重新整理頁面再試。
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              activeWorkout={activeWorkout}
              bodyMetrics={bodyMetrics ?? []}
              settings={settings}
              pendingDetailWorkoutId={pendingDetailWorkoutId}
              onConsumePendingDetail={() => setPendingDetailWorkoutId(null)}
              onGoToWorkout={() => handleSelectTab('workout')}
              onGoToSettings={() => handleSelectTab('settings')}
              onNotify={(msg) => setToastMessage(msg)}
            />
          )}

          {activeTab === 'workout' && (
            <Suspense
              fallback={
                <div className="rounded-2xl border border-border-subtle bg-bg-surface p-6 text-center text-sm text-text-muted">
                  {t(settings.language, 'loading')}
                </div>
              }
            >
              <WorkoutView
                activeWorkout={activeWorkout}
                exercises={exercises ?? []}
                settings={settings}
                latestWeightKg={latestWeightKg}
                onStartRestTimer={() => handleStartRestTimer()}
                onWorkoutFinished={(finishedWorkoutId) => {
                  setRestTimer(null);
                  setPendingDetailWorkoutId(finishedWorkoutId);
                  setToastMessage('✓ 訓練已儲存，可立即查看或生成 AI 教練點評');
                  handleSelectTab('dashboard');
                }}
                onNotify={(msg) => setToastMessage(msg)}
              />
            </Suspense>
          )}

          {activeTab === 'analytics' && (
            <Suspense
              fallback={
                <div className="rounded-2xl border border-border-subtle bg-bg-surface p-6 text-center text-sm text-text-muted">
                  {t(settings.language, 'loading')}
                </div>
              }
            >
              <AnalyticsView
                exercises={exercises ?? []}
                bodyMetrics={bodyMetrics ?? []}
                profile={settings.profile}
                language={settings.language}
              />
            </Suspense>
          )}

          {activeTab === 'settings' && (
            <Suspense
              fallback={
                <div className="rounded-2xl border border-border-subtle bg-bg-surface p-6 text-center text-sm text-text-muted">
                  {t(settings.language, 'loading')}
                </div>
              }
            >
              <SettingsView
                exercises={exercises ?? []}
                settings={settings}
                latestWeightKg={latestWeightKg}
                onUpdateSettings={handleUpdateSettings}
                onNotify={(msg) => setToastMessage(msg)}
              />
            </Suspense>
          )}
        </main>
      </div>

      {/* Floating Rest Timer Bar */}
      <RestTimerBar
        timer={restTimer}
        muted={settings.restTimerMuted}
        onSelectPreset={(sec) => {
          handleUpdateSettings({ defaultRestSeconds: sec });
          handleStartRestTimer(sec);
        }}
        onAddSeconds={handleAddRestSeconds}
        onToggleMute={() => handleUpdateSettings({ restTimerMuted: !settings.restTimerMuted })}
        onDismiss={() => setRestTimer(null)}
      />

      <BottomNav
        activeTab={activeTab}
        language={settings.language}
        hasActiveWorkout={Boolean(activeWorkout)}
        onSelectTab={handleSelectTab}
      />
    </div>
  );
}

export default App;
