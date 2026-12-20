import { Dumbbell, LayoutGrid, Settings, TrendingUp } from 'lucide-react';
import type { AppLanguage, AppTab } from '../types/models';
import { t, type UiStringKey } from '../i18n/translations';

interface BottomNavProps {
  activeTab: AppTab;
  language: AppLanguage;
  hasActiveWorkout: boolean;
  onSelectTab: (tab: AppTab) => void;
}

const NAV_ITEMS: ReadonlyArray<{
  id: AppTab;
  labelKey: UiStringKey;
  Icon: typeof LayoutGrid;
}> = [
  { id: 'dashboard', labelKey: 'navDashboard', Icon: LayoutGrid },
  { id: 'workout', labelKey: 'navWorkout', Icon: Dumbbell },
  { id: 'analytics', labelKey: 'navAnalytics', Icon: TrendingUp },
  { id: 'settings', labelKey: 'navSettings', Icon: Settings },
];

export function BottomNav({
  activeTab,
  language,
  hasActiveWorkout,
  onSelectTab,
}: BottomNavProps) {
  return (
    <nav
      aria-label="主導覽列"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border-subtle bg-bg-canvas/95 backdrop-blur-md"
      style={{ paddingBottom: 'var(--safe-bottom)' }}
    >
      <div className="mx-auto grid max-w-md grid-cols-4">
        {NAV_ITEMS.map(({ id, labelKey, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className={[
                'relative flex min-h-14 flex-col items-center justify-center gap-1 px-2 py-2',
                'transition-colors duration-150 select-none active:bg-bg-elevated',
                isActive ? 'text-accent-volt' : 'text-text-muted hover:text-text-primary',
              ].join(' ')}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-5 top-0 h-[2px] bg-accent-volt"
                />
              )}

              <span className="relative flex items-center justify-center">
                <Icon className="h-5 w-5" strokeWidth={isActive ? 2.25 : 1.9} aria-hidden="true" />
                {id === 'workout' && hasActiveWorkout && (
                  <span
                    aria-label="進行中的訓練"
                    className="absolute -right-2 -top-1 h-2 w-2 rounded-full bg-accent-volt"
                  />
                )}
              </span>

              <span className="text-[11px] font-semibold leading-none tracking-tight">
                {t(language, labelKey)}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
