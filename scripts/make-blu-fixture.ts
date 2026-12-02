/**
 * Write the fake Blu-style statement used by the tests to a file, for trying the reconciliation
 * page by hand. Usage: npm run fixture:blu -- [output path]
 * Defaults to the OS temp directory (outside the repository).
 */
import { writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildBluSampleXlsx } from "../tests/fixtures/blu-statement";

async function main() {
  const out = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), "blu-sample-statement.xlsx"));
  await writeFile(out, await buildBluSampleXlsx());
  console.info(`Wrote fake Blu statement to ${out}`);
}

void main();
