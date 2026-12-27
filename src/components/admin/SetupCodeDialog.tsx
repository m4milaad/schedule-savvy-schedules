import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { portal } from "@/lib/portal";
import { getErrorMessage } from "@/lib/utils";

interface Person { full_name: string; email: string }

/** Gives one person a code to set up an authenticator, for the first time or after losing the old one. */
export function SetupCodeDialog({ person, onClose }: { person: Person | null; onClose: () => void }) {
  return (
    <Dialog open={!!person} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>{person && <SetupCode key={person.email} person={person} onClose={onClose} />}</DialogContent>
    </Dialog>
  );
}

function SetupCode({ person, onClose }: { person: Person; onClose: () => void }) {
  const [given, setGiven] = useState<{ code: string; expires: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ask = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const otp = new FormData(e.currentTarget).get("otp");
    setBusy(true);
    setError("");
    try { setGiven(await portal("setup-code/", { email: person.email, otp })); }
    catch (err) { setError(getErrorMessage(err) ?? "Please try again."); }
    finally { setBusy(false); }
  };

  if (given) return (
    <>
      <DialogHeader>
        <DialogTitle>Setup code for {person.full_name}</DialogTitle>
        <DialogDescription>
          Give it to them in person or by phone. It works once, until {new Date(given.expires).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}.
          You cannot see it again.
        </DialogDescription>
      </DialogHeader>
      <code className="block select-all break-all rounded-md border bg-muted p-3 text-sm">{given.code}</code>
      <p className="text-sm text-muted-foreground">
        On the login page they open “Lost your authenticator?”, choose “I have a setup code”, and enter their email, password and this code.
      </p>
      <Button onClick={onClose}>Done</Button>
    </>
  );
  return (
    <>
      <DialogHeader>
        <DialogTitle>Authenticator help for {person.full_name}</DialogTitle>
        <DialogDescription>
          Make sure you are really talking to {person.full_name}. Their old authenticator keeps working until they finish with the new one.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={(e) => void ask(e)} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="own-otp">Your own authenticator code</Label>
          <Input id="own-otp" name="otp" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required />
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={busy}>Create setup code</Button>
      </form>
    </>
  );
}
