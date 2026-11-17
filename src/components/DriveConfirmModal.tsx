import React from 'react';
import { FolderUp, X } from 'lucide-react';

interface Props {
  isOpen: boolean;
  targetFolder: 'Build' | 'Tests';
  filesToSave: string[];
  isSaving: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const DriveConfirmModal: React.FC<Props> = ({
  isOpen,
  targetFolder,
  filesToSave,
  isSaving,
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#271C24]/35 p-4">
      <div className="w-full max-w-md bg-white border border-[#EADFE6] rounded-2xl p-6 space-y-4 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#FAF1F5] border border-[#E6CEDB] flex items-center justify-center text-[#7C3F5B]">
              <FolderUp className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-display font-semibold text-[#271C24]">
                Save to Google Drive?
              </h3>
              <p className="text-xs text-[#6E5A67]">
                Destination: Pattern Engine / {targetFolder}
              </p>
            </div>
          </div>
          <button
            onClick={onCancel}
            disabled={isSaving}
            aria-label="Cancel save"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#6E5A67] hover:bg-[#FAF4F7]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 rounded-xl bg-[#FDFBFC] border border-[#EADFE6] space-y-1.5">
          <div className="text-xs font-medium text-[#271C24]">
            {filesToSave.length} file(s) will be created in your Google Drive:
          </div>
          <ul className="text-xs font-mono text-[#6E5A67] space-y-1">
            {filesToSave.map((f, i) => (
              <li key={i} className="truncate">
                • {f}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            onClick={onCancel}
            disabled={isSaving}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-[#6E5A67] border border-[#EADFE6] rounded-xl hover:bg-[#FAF4F7] transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={isSaving}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-[#9D5C7A] rounded-xl hover:bg-[#7C3F5B] transition-colors disabled:opacity-50"
          >
            {isSaving ? 'Uploading...' : 'Confirm & Save to Drive'}
          </button>
        </div>
      </div>
    </div>
  );
};
