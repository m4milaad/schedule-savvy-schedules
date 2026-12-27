import { useEffect, useState, type ChangeEvent } from "react";
import { Section } from "@/components/admin/AdminProfileTab";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, openFile, uploadCourseFile } from "@/integrations/supabase/api";
import { attempt } from "@/lib/portal";

const LIMIT = 5 * 1024 * 1024;

/** The student's own photo. It is printed on the hall ticket. */
export function PhotoSection({ studentId, photo, onChange }: { studentId: string; photo: string | null; onChange: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [picture, setPicture] = useState("");
  useEffect(() => {
    if (!photo) return;
    let current = true;
    let shown = "";
    openFile(photo).then((blob) => { if (current) setPicture(shown = URL.createObjectURL(blob)); }, () => undefined);
    return () => { current = false; URL.revokeObjectURL(shown); };
  }, [photo]);
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    let url = "";
    if (await attempt(async () => {
      if (!["image/jpeg", "image/png"].includes(file.type)) throw Error("Choose a JPEG or PNG picture.");
      if (file.size > LIMIT) throw Error("Choose a picture smaller than 5 MB.");
      url = await uploadCourseFile(file, () => undefined, "photo");
      return api.from("students").update({ photo_url: url }).eq("student_id", studentId);
    }, "Photo saved")) onChange(url);
    input.value = "";
    setBusy(false);
  };
  return (
    <Section title="Photo" description="Printed on your hall ticket. Use a clear passport-style picture of yourself.">
      <div className="flex items-end gap-4">
        {photo && picture
          ? <img src={picture} alt="You, as printed on the hall ticket" className="h-28 w-[87px] shrink-0 rounded-md border object-cover" />
          : <div className="grid h-28 w-[87px] shrink-0 place-items-center rounded-md border border-dashed p-2 text-center text-xs text-muted-foreground">{photo ? "Loading photo" : "No photo yet"}</div>}
        <div className="min-w-0 space-y-2">
          <Label htmlFor="photo">{busy ? "Uploading…" : photo ? "Change photo" : "Add photo"}</Label>
          <Input id="photo" type="file" accept="image/jpeg,image/png" disabled={busy} onChange={(e) => void pick(e)} />
          <p className="text-xs text-muted-foreground">JPEG or PNG, up to 5 MB</p>
        </div>
      </div>
    </Section>
  );
}
