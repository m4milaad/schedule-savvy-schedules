import { FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { djangoRequest } from "@/integrations/django/client";
import { downloadBlob } from "@/lib/download";
import { unregisterPush } from "@/lib/push";
import { getErrorMessage } from "@/lib/utils";

/** A copy of everything stored about the signed-in person. Students can also close their account. */
export function MyData({ canClose = false }: { canClose?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [password, setPassword] = useState("");
  const { toast } = useToast();

  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast({ title: failure, description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const download = () => run(async () => {
    const data = await djangoRequest("portal/export/");
    await downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), "my-acadex-data.json");
  }, "Download failed");

  const close = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await djangoRequest("portal/close/", { current_password: password });
      await unregisterPush().catch(() => {});
      localStorage.clear();
      window.location.replace("/");
    }, "Your account was not closed. Check your password.");
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void download()}>
          Download my data
        </Button>
        {canClose && !closing && (
          <Button type="button" size="sm" variant="outline" className="text-destructive" onClick={() => setClosing(true)}>
            Close my account
          </Button>
        )}
      </div>
      {closing && (
        <form onSubmit={close} className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            This removes your sign-in, contact details and notifications. It cannot be undone. The university
            keeps your marks, attendance and results. Download your data first if you want a copy.
          </p>
          <div className="flex flex-col gap-2">
            <Label htmlFor="close-password">Current password</Label>
            <Input id="close-password" type="password" autoComplete="current-password" required
              value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant="destructive" disabled={busy || !password}>
              {busy ? "Closing…" : "Close account for good"}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={busy}
              onClick={() => { setClosing(false); setPassword(""); }}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
