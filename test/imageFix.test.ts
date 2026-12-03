import { describe, expect, it } from "vitest";
import { drawerLogoBox, pngSize } from "../src/integrations/video/imageFix.js";

describe("drawerLogoBox / pngSize", () => {
  it("gives the mark's box only for the measured shape of picture", () => {
    expect(drawerLogoBox(1536, 2752)).toEqual([942, 896, 977, 958]);
    expect(drawerLogoBox(768, 1376)).toEqual([942, 896, 977, 958]);
    expect(drawerLogoBox(2752, 1536)).toBeUndefined();
    expect(drawerLogoBox(1024, 1024)).toBeUndefined();
  });

  it("reads a PNG's size from its header", () => {
    const head = Buffer.alloc(24);
    head.writeUInt32BE(0x89504e47, 0);
    head.write("IHDR", 12, "ascii");
    head.writeUInt32BE(1536, 16);
    head.writeUInt32BE(2752, 20);
    expect(pngSize(head)).toEqual({ width: 1536, height: 2752 });
    expect(pngSize(Buffer.from("not a png, just some text here"))).toBeUndefined();
  });
});
