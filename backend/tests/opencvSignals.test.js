import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import OpenCvSignalService from "../services/OpenCvSignalService.js";

test("OpenCvSignalService returns privacy-safe module outputs", async () => {
  const tmpDir = path.join(process.cwd(), "tmp-test-opencv");
  fs.mkdirSync(tmpDir, { recursive: true });
  const imagePath = path.join(tmpDir, "sample.jpg");

  await sharp({
    create: {
      width: 320,
      height: 180,
      channels: 3,
      background: { r: 70, g: 110, b: 150 },
    },
  })
    .jpeg()
    .toFile(imagePath);

  const service = new OpenCvSignalService();
  const result = await service.analyzeFrame(imagePath, {
    frameType: "webcam",
    keywordHits: [{ word: "password", count: 2, avgConfidence: 0.8 }],
    contextKey: "emp:test",
    textDensity: 0.4,
    redactionApplied: true,
  });

  assert.equal(typeof result?.screenIntelligence?.category, "string");
  assert.equal(typeof result?.shoulderSurfing?.personCount, "number");
  assert.equal(typeof result?.phoneSignal?.phoneDetected, "boolean");
  assert.equal(typeof result?.phoneSignal?.confidence, "number");
  assert.equal(typeof result?.phoneSignal?.candidateCount, "number");
  assert.equal(typeof result?.attentionProxy?.headDownScore, "number");
  assert.equal(result?.screenIntelligence?.redactionApplied, true);
  assert.equal(result?.faceEmbedding, undefined);
  assert.equal(result?.identity, undefined);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
