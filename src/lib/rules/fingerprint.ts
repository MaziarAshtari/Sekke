import { createHash } from "node:crypto";

/** Stable fingerprint of a statement row identity (see `withOccurrences`). Server-side only. */
export function rowFingerprint(bank: string, identity: string): string {
  return createHash("sha256").update(`${bank}|v1|${identity}`).digest("hex");
}
