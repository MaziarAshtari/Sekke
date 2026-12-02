#!/usr/bin/env node
// Port guard: reads `docker compose config --format json` on stdin and fails unless only Caddy
// publishes ports. With --loopback-only (the behind-proxy override) every published port must
// also be bound to 127.0.0.1.
//
//   docker compose config --format json | node scripts/check-compose-ports.mjs
//   docker compose -f docker-compose.yml -f docker-compose.behind-proxy.yml config --format json \
//     | node scripts/check-compose-ports.mjs --loopback-only

import { fileURLToPath } from "node:url";

/**
 * @param {{ services?: Record<string, { ports?: Array<{ host_ip?: string; published?: string | number; target?: number }> }> }} config
 * @param {{ loopbackOnly?: boolean }} [options]
 * @returns {string[]} problems; empty when the config passes
 */
export function checkComposePorts(config, options = {}) {
  const problems = [];
  const services = Object.entries(config.services ?? {});
  const publishing = services.filter(([, s]) => (s.ports ?? []).length > 0);
  for (const [name] of publishing) {
    if (name !== "caddy") problems.push(`service "${name}" publishes ports; only caddy may`);
  }
  if (!publishing.some(([name]) => name === "caddy")) problems.push("caddy publishes no ports");
  if (options.loopbackOnly) {
    for (const [name, s] of publishing) {
      for (const p of s.ports ?? []) {
        if (p.host_ip !== "127.0.0.1") {
          problems.push(
            `service "${name}" binds ${p.host_ip || "0.0.0.0"}:${p.published ?? "?"} -> ${p.target}; only 127.0.0.1 is allowed`,
          );
        }
      }
    }
  }
  return problems;
}

async function main() {
  const loopbackOnly = process.argv.includes("--loopback-only");
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const config = JSON.parse(input);
  const problems = checkComposePorts(config, { loopbackOnly });
  const exposed = Object.entries(config.services ?? {})
    .filter(([, s]) => (s.ports ?? []).length > 0)
    .map(([name, s]) => `${name} (${s.ports.map((p) => `${p.host_ip || "0.0.0.0"}:${p.published}->${p.target}`).join(", ")})`);
  console.log(`Services publishing ports: ${exposed.join("; ") || "none"}`);
  if (problems.length) {
    for (const p of problems) console.error(`port guard: ${p}`);
    process.exit(1);
  }
  console.log(`port guard: OK${loopbackOnly ? " (loopback only)" : ""}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
