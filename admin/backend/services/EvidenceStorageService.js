import fs from "fs";
import path from "path";

class EvidenceStorageService {
  constructor() {
    this.baseDir = path.join(process.cwd(), "evidence");
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true });
    }
  }

  saveBase64(artifactId, base64Data) {
    const fileName = `${artifactId}.jpg`;
    const storagePath = path.join(this.baseDir, fileName);
    const buffer = Buffer.from(base64Data, "base64");
    fs.writeFileSync(storagePath, buffer);
    return { storagePath, sizeBytes: buffer.length };
  }
}

export default EvidenceStorageService;
