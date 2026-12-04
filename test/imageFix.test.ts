import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { drawerLogoBox, imageSize, pngSize } from "../src/integrations/video/imageFix.js";

describe("drawerLogoBox / pngSize / imageSize", () => {
  it("gives the mark's box for 9:16, 16:9 and 1:1 pictures and skips unknown ratios", () => {
    expect(drawerLogoBox(1536, 2752)).toEqual([942, 896, 977, 958]);
    expect(drawerLogoBox(768, 1376)).toEqual([942, 896, 977, 958]);
    expect(drawerLogoBox(2752, 1536)).toEqual([896, 942, 958, 977]);
    expect(drawerLogoBox(1024, 1024)).toEqual([922, 922, 969, 969]);
    expect(drawerLogoBox(1000, 300)).toBeUndefined();
  });

  it("reads a PNG's size from its header and via imageSize()", async () => {
    const head = Buffer.alloc(24);
    head.writeUInt32BE(0x89504e47, 0);
    head.write("IHDR", 12, "ascii");
    head.writeUInt32BE(1536, 16);
    head.writeUInt32BE(2752, 20);
    expect(pngSize(head)).toEqual({ width: 1536, height: 2752 });
    expect(pngSize(Buffer.from("not a png, just some text here"))).toBeUndefined();

    const dir = await mkdtemp(path.join(os.tmpdir(), "imgsz-"));
    const pngFile = path.join(dir, "a.png");
    await writeFile(pngFile, head);
    expect(await imageSize(pngFile)).toEqual({ width: 1536, height: 2752 });
  });
});
