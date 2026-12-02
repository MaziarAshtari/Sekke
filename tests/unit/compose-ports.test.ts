import { describe, expect, it } from "vitest";
import { checkComposePorts } from "../../scripts/check-compose-ports.mjs";

const standalone = {
  services: {
    db: {},
    app: {},
    caddy: {
      ports: [
        { mode: "ingress", target: 80, published: "80", protocol: "tcp" },
        { mode: "ingress", target: 443, published: "443", protocol: "tcp" },
        { mode: "ingress", target: 443, published: "443", protocol: "udp" },
      ],
    },
  },
};

const behindProxy = {
  services: {
    db: {},
    app: {},
    caddy: { ports: [{ mode: "ingress", host_ip: "127.0.0.1", target: 80, published: "8088", protocol: "tcp" }] },
  },
};

describe("compose port guard", () => {
  it("accepts the standalone stack (only caddy publishes)", () => {
    expect(checkComposePorts(standalone)).toEqual([]);
  });

  it("accepts the behind-proxy override in loopback-only mode", () => {
    expect(checkComposePorts(behindProxy, { loopbackOnly: true })).toEqual([]);
  });

  it("rejects public bindings in loopback-only mode", () => {
    expect(checkComposePorts(standalone, { loopbackOnly: true })).toHaveLength(3);
    const leaky = { services: { caddy: { ports: [...behindProxy.services.caddy.ports, { target: 443, published: "443" }] } } };
    expect(checkComposePorts(leaky, { loopbackOnly: true })).toEqual([
      'service "caddy" binds 0.0.0.0:443 -> 443; only 127.0.0.1 is allowed',
    ]);
  });

  it("rejects any other service publishing ports, even on loopback", () => {
    const appExposed = {
      services: { ...behindProxy.services, app: { ports: [{ host_ip: "127.0.0.1", target: 3000, published: "3000" }] } },
    };
    expect(checkComposePorts(appExposed, { loopbackOnly: true })).toEqual(['service "app" publishes ports; only caddy may']);
    expect(checkComposePorts({ services: { caddy: {} } })).toEqual(["caddy publishes no ports"]);
  });
});
