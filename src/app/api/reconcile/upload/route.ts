import { NextResponse } from "next/server";
import { apiHandler } from "@/server/api";
import { MAX_UPLOAD_BYTES, ReconcileError, storeUpload } from "@/server/reconcile";

/** Upload a Blu Bank .xlsx statement (multipart field "file"); returns the mapping preview. */
export const POST = apiHandler(async (req) => {
  const length = Number(req.headers.get("content-length") ?? 0);
  // Multipart overhead on top of the file itself.
  if (length > MAX_UPLOAD_BYTES + 64 * 1024) return NextResponse.json({ error: "too_large" }, { status: 413 });
  let file: FormDataEntryValue | null;
  try {
    file = (await req.formData()).get("file");
  } catch {
    return NextResponse.json({ error: "invalid_file" }, { status: 400 });
  }
  if (!(file instanceof File)) return NextResponse.json({ error: "invalid_file" }, { status: 400 });
  if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
  try {
    const preview = await storeUpload(file.name, Buffer.from(await file.arrayBuffer()));
    return NextResponse.json(preview);
  } catch (err) {
    if (err instanceof ReconcileError) return NextResponse.json({ error: err.code }, { status: err.code === "too_large" ? 413 : 400 });
    throw err;
  }
});
