import { FormEvent, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { djangoRequest } from "@/integrations/django/client";

const actions = {
  setup: "Set up authenticator",
  codes: "Generate new recovery codes",
  replace: "Change authenticator",
  recover: "Recover with a backup code",
  invite: "I have a setup code",
};
type Mode = keyof typeof actions;

export function ProfileMfa() {
  const [account, setAccount] = useState<{ email: string; enabled: boolean }>();
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<Mode>();
  useEffect(() => {
    let current = true;
    djangoRequest("portal/session/")
      .then(({ session }) => {
        if (!session?.user.email) throw Error();
        if (current)
          setAccount({
            email: session.user.email,
            enabled: session.user.user_metadata.mfa_enabled === true,
          });
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, []);
  if (!account)
    return (
      <p role="status">
        {failed
          ? "Unable to load security settings. Refresh or sign in again."
          : "Checking your account…"}
      </p>
    );
  const options: Mode[] = account.enabled ? ["codes", "replace"] : ["setup"];
  return (
    <div className="space-y-4" data-testid="profile-mfa">
      <p className="flex items-center gap-2 text-sm font-medium">
        <ShieldCheck
          className={
            account.enabled
              ? "h-4 w-4 text-emerald-600"
              : "h-4 w-4 text-muted-foreground"
          }
        />
        {account.enabled ? "MFA enabled" : "MFA not enabled"}
      </p>
      {mode ? (
        <FactorForm
          mode={mode}
          email={account.email}
          cancel={() => setMode(undefined)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {options.map((item) => (
            <Button
              key={item}
              size="sm"
              type="button"
              variant={item === "setup" ? "default" : "outline"}
              onClick={() => setMode(item)}
            >
              {actions[item]}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function FactorForm({
  mode,
  email,
  cancel,
}: {
  mode: Mode;
  email?: string;
  cancel?: () => void;
}) {
  const [key, setKey] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const refresh = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", refresh);
    return () => window.removeEventListener("pageshow", refresh);
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    try {
      const result = key
        ? await djangoRequest("auth/mfa/confirm/", fields)
        : await djangoRequest("auth/mfa/start/", {
            ...fields,
            email: email ?? fields.email,
            mode,
          });
      form.reset();
      setKey(result.key ?? "");
      setCodes(result.codes ?? []);
    } catch (err) {
      setError(
        (err as { status?: number }).status === 429
          ? "Too many attempts. Wait ten minutes before trying again."
          : key
            ? "Check the new code. If five minutes have passed, start again."
            : "Check your details. If you just signed in with a code, wait for the next one.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (codes.length)
    return (
      <Dialog open>
        <DialogContent
          className="max-h-[90vh] overflow-y-auto [&>button.absolute]:hidden"
          onEscapeKeyDown={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogTitle>Save your recovery codes</DialogTitle>
          <DialogDescription>
            All sessions have been signed out. Store these eight codes privately
            now. Using one replaces the entire set.
          </DialogDescription>
          <ul className="font-mono text-xs sm:text-sm space-y-2 break-all">
            {codes.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ul>
          <Button onClick={() => window.location.replace("/")}>
            I saved my codes. Go to login
          </Button>
        </DialogContent>
      </Dialog>
    );
  return (
    <form
      key={key ? "confirm" : "start"}
      onSubmit={submit}
      className="space-y-4 text-sm"
    >
      {key ? (
        <>
          <p>
            Add a time-based account named Acadex in your authenticator app with
            this private setup key.
          </p>
          <code className="block bg-muted p-3 break-all select-all">{key}</code>
          <label htmlFor="new-otp" className="block">
            New authenticator code
            <Input
              id="new-otp"
              name="otp"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoComplete="one-time-code"
            />
          </label>
          <p>
            Confirm within five minutes. Your previous authenticator stays
            active until confirmation.
          </p>
        </>
      ) : (
        <>
          {email ? (
            <p className="break-all font-medium">{email}</p>
          ) : (
            <label htmlFor="security-email" className="block">
              Email
              <Input
                id="security-email"
                name="email"
                type="email"
                autoComplete="username"
                required
              />
            </label>
          )}
          <label htmlFor="security-password" className="block">
            Current password
            <Input
              id="security-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          {mode !== "setup" && (
            <label className="block">
              {mode === "recover"
                ? "Recovery code"
                : mode === "invite"
                  ? "Setup code from your administrator"
                  : "Current authenticator code"}
              <Input
                name="proof"
                type="password"
                autoComplete="one-time-code"
                required
                pattern={mode === "replace" || mode === "codes" ? "[0-9]{6}" : "[a-fA-F0-9]{32}"}
              />
            </label>
          )}
          <p className="text-muted-foreground">
            Finishing signs out all devices and replaces any previous recovery
            codes.
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Checking…" : key ? "Confirm authenticator" : "Continue"}
        </Button>
        {cancel && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={cancel}
          >
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

export default function AccountSecurity() {
  const [mode, setMode] = useState<"recover" | "invite">("recover");
  return (
    <main className="min-h-screen bg-background p-5 text-foreground grid place-items-center">
      <section className="w-full max-w-md space-y-5 rounded-2xl bg-card border p-6">
        <ShieldCheck className="text-primary" aria-hidden />
        <h1 className="text-2xl font-semibold">Set up your authenticator again</h1>
        <p className="text-sm text-muted-foreground">
          {mode === "recover"
            ? "Use one of the recovery codes you saved. If you lost those too, ask your administrator for a setup code."
            : "Use the code your administrator gave you, for a first authenticator or a lost one. It works once, for one hour."}
        </p>
        <div className="flex gap-2">
          {(["recover", "invite"] as const).map((item) => (
            <Button key={item} type="button" size="sm" variant={mode === item ? "default" : "outline"} aria-pressed={mode === item} onClick={() => setMode(item)}>
              {item === "recover" ? "I have a recovery code" : actions.invite}
            </Button>
          ))}
        </div>
        <FactorForm key={mode} mode={mode} />
        <a className="block text-center text-sm hover:underline" href="/">
          Back to login
        </a>
      </section>
    </main>
  );
}
