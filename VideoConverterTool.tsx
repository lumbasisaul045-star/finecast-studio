import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Film, Loader2, Upload } from 'lucide-react';
import { convertVideoBlobToMp4, triggerFileDownload } from '../lib/convertToMp4';

interface VideoConverterToolProps {
  compact?: boolean;
}

export const VideoConverterTool: React.FC<VideoConverterToolProps> = ({ compact = false }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState<'uploading' | 'converting' | 'downloading'>('uploading');
  const [error, setError] = useState<string | null>(null);
  const [doneFile, setDoneFile] = useState<{ downloadUrl: string; fileName: string } | null>(null);

  useEffect(() => {
    return () => {
      if (doneFile?.downloadUrl.startsWith('blob:')) {
        URL.revokeObjectURL(doneFile.downloadUrl);
      }
    };
  }, [doneFile]);

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;

    const looksLikeVideo =
      file.type.startsWith('video/') ||
      /\.(webm|mp4|mkv|mov|m4v|3gp|avi|ogg)$/i.test(file.name);
    if (!looksLikeVideo) {
      setError('Please select a valid video file (e.g. .webm from your Downloads folder).');
      if (inputRef.current) inputRef.current.value = '';
      return;
    }

    if (doneFile?.downloadUrl.startsWith('blob:')) {
      URL.revokeObjectURL(doneFile.downloadUrl);
    }

    setError(null);
    setDoneFile(null);
    setBusy(true);
    setProgress(2);
    setStage('uploading');

    try {
      const res = await convertVideoBlobToMp4(file, file.name, (pct, st) => {
        setProgress(pct);
        setStage(st);
      });
      const preferredUrl = res.serverDownloadUrl || res.downloadUrl;
      if (res.serverDownloadUrl && res.downloadUrl.startsWith('blob:')) {
        URL.revokeObjectURL(res.downloadUrl);
      }
      setDoneFile({ downloadUrl: preferredUrl, fileName: res.fileName });
      triggerFileDownload(preferredUrl, res.fileName);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to convert video to MP4.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div
      className={`rounded-2xl border border-slate-200 bg-white shadow-xs ${
        compact ? 'p-4' : 'p-5 sm:p-6'
      }`}
    >
      {/* Omit restrictive accept="video/*" so Android File Picker exposes Downloads/.webm files */}
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        onChange={(e) => void handleFileSelected(e.target.files?.[0])}
      />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-[#1D63DC]">
            <Film className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-sm font-bold text-slate-950">
              Convert Recorded Video (.webm) to MP4
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Pick your <span className="font-mono font-semibold text-slate-900">.webm</span> file
              from <strong className="text-slate-900">Downloads / Files</strong> to convert it into
              universal <span className="font-mono font-semibold text-slate-900">.mp4 (H.264 + AAC)</span>{' '}
              ready for WhatsApp, TikTok, Instagram, and Phone Gallery.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-lg bg-[#1D63DC] px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
        >
          {busy ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>
                {stage === 'uploading'
                  ? `Uploading ${progress}%`
                  : stage === 'converting'
                    ? `Converting ${progress}%`
                    : `Saving MP4 ${progress}%`}
              </span>
            </>
          ) : (
            <>
              <Upload className="h-4 w-4" />
              <span>Choose Video to Convert</span>
            </>
          )}
        </button>
      </div>

      {busy && (
        <div className="mt-3">
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full bg-[#1D63DC] transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {doneFile && !busy && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>
              MP4 Ready: <strong className="font-mono">{doneFile.fileName}</strong>
            </span>
          </span>
          <a
            href={doneFile.downloadUrl}
            download={doneFile.fileName}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download MP4 Again</span>
          </a>
        </div>
      )}
    </div>
  );
};

export default VideoConverterTool;
