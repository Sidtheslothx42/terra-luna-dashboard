// Chain configuration. Read-only public endpoints; no wallet, no keys.
(function (root) {
  "use strict";
  root.TG_CONFIG = {
    siteUrl: "https://sidtheslothx42.github.io/terra-luna-dashboard/",
    refreshMs: 60000,
    deepstateValidator: "terravaloper1re2zywqcy5j9a55mzln0c8wya35qluen2w5vnr",
    deepstateUrl: "https://sidtheslothx42.github.io/deepstate-dashboard/#validator",
    governanceUrl: "https://sidtheslothx42.github.io/terra-governance-tracker/#overview/luna",
    chains: {
      luna: {
        key: "luna", label: "LUNA", name: "Terra 2.0", chainId: "phoenix-1", denom: "LUNA",
        lcds: [
          "https://terra-rest.publicnode.com",
          "https://terra-lcd.publicnode.com",
          "https://terra2-api.meshrpc.com",
          "https://terra-api.cosmosrescue.dev:8443"
        ],
        explorerValidator: "https://www.mintscan.io/terra/validators/",
        explorerBlock: "https://www.mintscan.io/terra/blocks/",
        explorerProposal: "https://www.mintscan.io/terra/proposals/"
      }
    }
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
