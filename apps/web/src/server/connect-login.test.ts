import { describe, expect, it } from "vitest";

import { resolveConnectLogin } from "./connect-login";

describe("resolveConnectLogin", () => {
  it("returns to the selected leaderboard under the configured base", () => {
    expect(resolveConnectLogin("facility", "http://127.0.0.1:3017")).toEqual({
      scope: "facility",
      destination: "http://127.0.0.1:3017/bang-xep-hang/co-so",
    });
    expect(resolveConnectLogin("company", "https://workforce.test/connect/")).toEqual({
      scope: "company",
      destination: "https://workforce.test/connect/bang-xep-hang/toan-ald",
    });
  });

  it("ignores unknown, repeated, or user-supplied redirect destinations", () => {
    for (const scope of [undefined, "https://other.test", "//other.test", ["facility", "company"]]) {
      expect(resolveConnectLogin(scope, "https://workforce.test/connect")).toBeNull();
    }
  });

  it.each([
    "",
    "not-a-url",
    "http://workforce.test",
    "javascript:alert(1)",
    "https://admin@workforce.test",
    "https://workforce.test/connect?next=elsewhere",
    "https://workforce.test/connect#fragment",
  ])("ignores invalid public URL %s", (publicUrl) => {
    expect(resolveConnectLogin("facility", publicUrl)).toBeNull();
  });
});
