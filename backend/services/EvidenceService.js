import path from "path";
import fs from "fs";
import sharp from "sharp";

class EvidenceService {
  constructor() {
    this.baseDir = path.join(process.cwd(), "uploads", "redacted");
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true });
    }
  }

  async createRedactedThumbnail(inputPath, resolution = "640x360") {
    const [w, h] = resolution.split("x").map((n) => parseInt(n, 10));
    const fileName = `redacted_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 8)}.jpg`;
    const outPath = path.join(this.baseDir, fileName);

    await sharp(inputPath)
      .resize({ width: w || 640, height: h || 360, fit: "cover" })
      .blur(12)
      .jpeg({ quality: 70 })
      .toFile(outPath);

    return { outPath, fileName };
  }
}

export default EvidenceService;
