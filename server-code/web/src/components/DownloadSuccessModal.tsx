import { CheckCircle2, ExternalLink, FolderOpen } from "lucide-react";
import {
  openSavedFile,
  openSavedFolder,
  SavedFileResult,
} from "../downloadHelper";

interface DownloadSuccessModalProps {
  info: SavedFileResult | null;
  onClose: () => void;
}

export default function DownloadSuccessModal({
  info,
  onClose,
}: DownloadSuccessModalProps) {
  if (!info) return null;

      const handleOpenFile = async () => {
        try {
          await openSavedFile(info);
        } catch {
          // Ignore if no viewer is available
        } finally {
          onClose();
        }
};

    const handleOpenFolder = async () => {
      try {
        await openSavedFolder(info);
      } catch {
        // Ignore if no file manager is available
      } finally {
        onClose();
    }
  };

      return (
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4">
        <div className="w-full max-w-sm bg-surface border border-line rounded-2xl p-6 shadow-xl text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-emerald-brand/10 text-emerald-brand flex items-center justify-center">
            <CheckCircle2 className="w-7 h-7" />
          </div>
        <div className="space-y-1.5">
          <h3 className="font-display text-lg font-bold text-ink">
            Downloaded Successfully
          </h3>
          <p className="text-xs font-semibold text-ink break-all">
            {info.fileName}
          </p>
          <p className="text-xs text-ink-muted leading-relaxed break-all">
            Saved to{" "}
            <span className="font-mono text-emerald-brand font-semibold">
              {info.location}
            </span>
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="py-2.5 px-2 rounded-xl border border-line bg-canvas hover:bg-surface text-xs font-semibold text-ink cursor-pointer"
          >
            OK
          </button>
          {info.savedNative && (
            <>
              <button
                type="button"
                onClick={handleOpenFile}
                className="py-2.5 px-2 rounded-xl border border-emerald-brand/40 bg-emerald-brand/10 hover:bg-emerald-brand/15 text-emerald-brand text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>Open File</span>
              </button>
              <button
                type="button"
                onClick={handleOpenFolder}
                className="py-2.5 px-2 rounded-xl bg-emerald-brand hover:bg-emerald-hover text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                <span>Open Folder</span>
              </button>
            </>
          )}
            </div>
          </div>
        </div>
        );
}
