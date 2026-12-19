import { it, expect } from "vitest";
import { isPrivateAddress, safeFetch } from "@/lib/server/safeUrl";
it("blocks IPv4 hidden in IPv6 forms and allows global addresses", async () => {
  for (const ip of ["::ffff:7f00:1","::ffff:a9fe:a9fe","64:ff9b::a9fe:a9fe","2002:7f00:1::","::7f00:1","fec0::1","::","::1","::ffff:127.0.0.1"]) expect(isPrivateAddress(ip), ip).toBe(true);
  for (const ip of ["2606:4700::1111","2a00:1450:4001::200e","64:ff9b::808:808","::ffff:8.8.8.8"]) expect(isPrivateAddress(ip), ip).toBe(false);
  await expect(safeFetch("http://[::ffff:7f00:1]/")).rejects.toThrow(/not reachable/);
  await expect(safeFetch("http://[::ffff:a9fe:a9fe]/latest/meta-data/")).rejects.toThrow(/not reachable/);
});

it("refuses private addresses at connect time (DNS rebinding)", async () => {
  const { pinnedLookup } = await import("@/lib/server/safeUrl");
  const err = await new Promise<Error | null>((resolve) => pinnedLookup("localhost", { all: true }, (e) => resolve(e)));
  expect(err?.message).toMatch(/not reachable/);
});
