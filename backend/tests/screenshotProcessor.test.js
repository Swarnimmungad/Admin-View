import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import sharp from "sharp";
import ScreenshotProcessor from "../services/ScreenshotProcessor.js";
import ScreenshotProcessingRun from "../models/ScreenshotProcessingRun.js";
import EvidenceArtifact from "../models/EvidenceArtifact.js";
import Event from "../models/Event.js";

test("screenshot processor creates redacted file and deletes raw", async () => {
  const tmpDir = path.join(process.cwd(), "uploads", "tmp");
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
  const rawPath = path.join(tmpDir, `test_${Date.now()}.png`);

  await sharp({
    create: {
      width: 100,
      height: 100,
      channels: 3,
      background: { r: 255, g: 0, b: 0 },
    },
  })
    .png()
    .toFile(rawPath);

  const run = {
    _id: "run1",
    orgId: "org1",
    userId: "u1",
    deviceId: "d1",
    eventId: "evt1",
    rawUploadPath: rawPath,
    save: async function () {
      return this;
    },
  };

  const originalFind = ScreenshotProcessingRun.findById;
  const originalCreate = EvidenceArtifact.create;
  const originalUpdate = Event.updateOne;

  ScreenshotProcessingRun.findById = async () => run;
  EvidenceArtifact.create = async () => ({ _id: "art1" });
  Event.updateOne = async () => ({ ok: 1 });

  global.configStore = {
    get: () => ({
      evidence: { thumbnail_resolution: "64x36", ocr_triggers: [] },
      privacy: { retention_days_thumbnails: 1 },
    }),
  };

  const processor = new ScreenshotProcessor(global.configStore);
  await processor.process("run1");

  assert.equal(fs.existsSync(rawPath), false);

  ScreenshotProcessingRun.findById = originalFind;
  EvidenceArtifact.create = originalCreate;
  Event.updateOne = originalUpdate;
});
