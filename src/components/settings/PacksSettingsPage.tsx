import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { formatBytes } from '../../utils/analytics';
import { performSelectiveStorageCleanup } from '../../utils/db';
import { StrokePacksManager } from '../StrokePacksManager';

interface PacksSettingsPageProps {
  strokeCharsCount: number;
  strokeApproxBytes: number;
  installedPacksCount: number;
  onPacksChanged: () => Promise<void>;
}

export function PacksSettingsPage({
  strokeCharsCount,
  strokeApproxBytes,
  installedPacksCount,
  onPacksChanged,
}: PacksSettingsPageProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const handleClearStrokeCache = async () => {
    setClearing(true);
    setStatusMsg(null);
    try {
      await performSelectiveStorageCleanup({ deleteStrokeData: true });
      await onPacksChanged();
      setRefreshKey((k) => k + 1);
      setConfirmClear(false);
      setStatusMsg('Кэш порядка черт и скачанные пакеты удалены с устройства.');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-4 max-w-2xl pb-page-safe lg:pb-10">
      {statusMsg && (
        <div className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--divider-strong)] text-xs font-medium">
          {statusMsg}
        </div>
      )}

      <StrokePacksManager
        key={refreshKey}
        mode="embedded"
        onPacksChanged={() => void onPacksChanged()}
      />

      <section className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--divider)] space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Очистка кэша черт</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
              Сейчас в памяти: {strokeCharsCount.toLocaleString('ru-RU')} зн. · пакетов:{' '}
              {installedPacksCount} · ~{formatBytes(strokeApproxBytes)}
            </p>
          </div>
        </div>

        {!confirmClear ? (
          <button
            type="button"
            disabled={strokeCharsCount === 0 && installedPacksCount === 0}
            onClick={() => setConfirmClear(true)}
            className="min-h-[42px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--divider-strong)] disabled:opacity-45 text-xs font-semibold text-[#C82E2E] dark:text-[#FF8E8E] inline-flex items-center gap-1.5"
          >
            <Trash2 size={14} />
            Очистить весь кэш черт
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={clearing}
              onClick={() => void handleClearStrokeCache()}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#C82E2E] text-white text-xs font-semibold disabled:opacity-50"
            >
              {clearing ? 'Очищаю...' : 'Подтвердить очистку'}
            </button>
            <button
              type="button"
              disabled={clearing}
              onClick={() => setConfirmClear(false)}
              className="min-h-[40px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--divider)] text-xs font-medium"
            >
              Отмена
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
