import { Eye } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";

export function FilePreview({
  url,
  label = "Preview",
  icon = false,
}: {
  url: string;
  label?: string;
  icon?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!/^\/api\/v1\/portal\/file\/[a-f0-9-]+\/$/i.test(url))
    return url.startsWith("https://") ? (
      <a
        className="text-sm underline"
        target="_blank"
        rel="noopener noreferrer"
        href={url}
      >
        Open file
      </a>
    ) : null;
  return (
    <>
      <Button
        type="button"
        aria-label={label}
        variant={icon ? "ghost" : "outline"}
        size={icon ? "icon" : "sm"}
        onClick={() => setOpen(true)}
      >
        {icon ? <Eye className="w-4 h-4" /> : label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-auto">
          <DialogTitle>File preview</DialogTitle>
          <DialogDescription className="sr-only">
            Review the file here or download the original.
          </DialogDescription>
          {open && <Preview key={url} url={url} />}
          <Button asChild size="sm" className="w-fit">
            <a href={url} download>
              Download
            </a>
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Preview({ url }: { url: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<import("pdfjs-dist").PDFDocumentProxy>();
  const [page, setPage] = useState(1);
  const [image, setImage] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    let task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;
    async function load() {
      const res = await fetch(url + "?preview=1", {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) throw Error();
      const type = res.headers.get("Content-Type") || "";
      if (type.startsWith("image/")) {
        const blob = await res.blob();
        if (!controller.signal.aborted) {
          objectUrl = URL.createObjectURL(blob);
          setImage(objectUrl);
        }
      } else if (type.startsWith("text/plain")) setText(await res.text());
      else if (type === "application/pdf") {
        const reader = await import("pdfjs-dist");
        reader.GlobalWorkerOptions.workerSrc = worker;
        const data = await res.arrayBuffer();
        if (controller.signal.aborted) return;
        task = reader.getDocument({ data });
        setPdf(await task.promise);
      } else throw Error();
    }
    load().catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      void task?.destroy();
    };
  }, [url]);
  useEffect(() => {
    if (!pdf) return;
    let stopped = false;
    let render: import("pdfjs-dist").RenderTask | undefined;
    pdf
      .getPage(page)
      .then((p) => {
        if (stopped || !canvas.current) return;
        const size = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({
          scale: Math.min(2, 1600 / Math.max(size.width, size.height)),
        });
        canvas.current.width = viewport.width;
        canvas.current.height = viewport.height;
        render = p.render({ canvas: canvas.current, viewport });
        return render.promise;
      })
      .catch(() => {
        if (!stopped) setError(true);
      });
    return () => {
      stopped = true;
      render?.cancel();
    };
  }, [pdf, page]);
  if (error)
    return (
      <p role="status">
        Preview unavailable for this file. Download it to open it locally.
      </p>
    );
  if (image)
    return (
      <img
        className="mx-auto max-h-[60vh]"
        src={image}
        alt="Uploaded assignment"
      />
    );
  if (text)
    return (
      <div>
        <p className="text-xs text-muted-foreground">Text preview</p>
        <p className="whitespace-pre-wrap break-words">{text}</p>
      </div>
    );
  if (!pdf) return <p>Loading preview…</p>;
  return (
    <div>
      <div className="flex items-center justify-center gap-3 text-sm mb-2">
        <Button
          size="sm"
          variant="outline"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          Previous
        </Button>
        {page} / {pdf.numPages}
        <Button
          size="sm"
          variant="outline"
          disabled={page === pdf.numPages}
          onClick={() => setPage(page + 1)}
        >
          Next
        </Button>
      </div>
      <canvas
        aria-label="PDF preview"
        ref={canvas}
        className="mx-auto max-h-[58vh] max-w-full border"
      />
    </div>
  );
}
