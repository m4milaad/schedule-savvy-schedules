import { useRef, useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import "./upload-motion.css";

export function UploadMotion({
  file,
  change,
  accept,
  busy,
  progress,
  compact = false,
  limit = 10,
}: {
  file: File | null;
  change: (file: File | null) => void;
  accept: string;
  busy: boolean;
  progress: number;
  compact?: boolean;
  limit?: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");
  function choose(files: FileList | null) {
    setOver(false);
    if (busy || !files?.length) return;
    const item = files[0];
    if (!item) return;
    const ext = "." + item.name.split(".").pop()?.toLowerCase();
    const issue =
      files.length !== 1
        ? "Choose one file at a time."
        : !accept.split(",").includes(ext)
          ? "Choose a supported file type."
          : !item.size
            ? "This file is empty."
            : item.size > limit * 1024 * 1024
              ? "File exceeds " + limit + " MB. Try a smaller file."
              : "";
    setError(issue);
    change(issue ? null : item);
  }
  const ext = file?.name.split(".").pop()?.toUpperCase();
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!busy) setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        choose(e.dataTransfer.files);
      }}
      className="relative min-w-0"
    >
      <input
        type="file"
        className="hidden"
        ref={input}
        accept={accept}
        disabled={busy}
        onChange={(e) => {
          choose(e.target.files);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        data-dragging={over}
        className={
          "acadex-drop w-full rounded-lg border text-center transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring " +
          (compact
            ? "p-3 flex items-center justify-center gap-2 text-sm font-medium"
            : "border-2 border-dashed p-6") +
          " " +
          (over ? "border-primary bg-primary/5" : "")
        }
      >
        {!file || over ? (
          <>
            <span className="folder-motion" data-compact={compact}>
              <span />
              <i />
              <b />
            </span>
            <span className="block text-sm">
              {over
                ? "Drop your file here"
                : compact
                  ? "Upload Reference Material"
                  : "Click to upload or drag and drop"}
            </span>
            {!compact && (
              <span className="block text-xs text-muted-foreground">
                {accept.split(".").join("").toUpperCase().split(",").join(", ")}{" "}
                (Max {limit}MB)
              </span>
            )}
          </>
        ) : (
          <span className="file-arrival flex gap-3 items-center text-left pr-6">
            <span className="file-kind" data-type={ext}>
              {ext}
            </span>
            <span className="flex-1 min-w-0">
              <span className="font-medium truncate block">{file.name}</span>
              <span className="text-xs text-muted-foreground">
                {(file.size / 1048576).toFixed(2)} MB{" "}
                {busy && " · " + progress + "%"}
              </span>
              {busy && (
                <progress
                  aria-label="Upload progress"
                  className="block h-1 mt-1 w-full accent-primary"
                  max={100}
                  value={progress}
                />
              )}
            </span>
            {busy && progress === 100 && (
              <CheckCircle2 className="file-arrival text-green-600 h-5 w-5" />
            )}
          </span>
        )}
      </button>
      {file && !busy && !over && (
        <button
          type="button"
          aria-label="Remove file"
          onClick={() => change(null)}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1"
        >
          <X size={16} />
        </button>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
