'use client';

import { useState } from 'react';
import { api } from '@/lib/client';
import { useToast } from '../Toast';
import { Modal } from '../Modals';
import DownloadPanel from '../DownloadPanel';
import UploadPanel from '../UploadPanel';
import type { DownloadTask } from '../types';

interface AddMusicSheetProps {
  tasks: DownloadTask[];
  onClose: () => void;
  onRefreshTasks: () => void;
  onLibraryChanged: () => void;
}

/** "New" pane from Apple Music, expressed as a modal sheet. */
export default function AddMusicSheet({
  tasks,
  onClose,
  onRefreshTasks,
  onLibraryChanged,
}: AddMusicSheetProps) {
  const [tab, setTab] = useState<'download' | 'upload'>('download');

  return (
    <Modal title="Add Music" onClose={onClose}>
      <div className="mb-4 flex gap-1 rounded-[var(--r-sm)] bg-surface-2 p-1" role="tablist">
        {(['download', 'upload'] as const).map((id) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`press t-caption flex-1 rounded-[var(--r-xs)] py-1.5 font-medium capitalize transition-colors duration-[var(--dur-fast)] ${
              tab === id ? 'bg-surface text-label shadow' : 'text-label-2 hover:text-label'
            }`}
          >
            {id}
          </button>
        ))}
      </div>

      <div className="max-h-[60vh] overflow-y-auto scrollbar-thin">
        {tab === 'download' ? (
          <DownloadPanel tasks={tasks} onRefresh={onRefreshTasks} />
        ) : (
          <UploadPanel onUploaded={onLibraryChanged} />
        )}
      </div>
    </Modal>
  );
}
