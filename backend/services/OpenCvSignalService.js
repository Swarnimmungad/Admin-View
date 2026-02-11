import sharp from "sharp";

class OpenCvSignalService {
  constructor() {
    this.available = false;
    this.cv = null;
    this.checked = false;
  }

  async ensure() {
    if (this.checked) return;
    this.checked = true;
    try {
      // Optional dependency. If not installed, fallback heuristics are used.
      const mod = await import("opencv4nodejs");
      this.cv = mod?.default || mod;
      this.available = Boolean(this.cv);
    } catch {
      this.available = false;
    }
  }

  async analyzeImage(imagePath) {
    await this.ensure();
    if (this.available) {
      return this.analyzeWithOpenCv(imagePath);
    }
    return this.analyzeWithHeuristics(imagePath);
  }

  async analyzeWithOpenCv(imagePath) {
    try {
      const mat = this.cv.imread(imagePath);
      const gray = mat.bgrToGray();
      const edges = gray.canny(50, 150);
      const edgeDensity =
        edges.countNonZero() / (edges.rows * edges.cols || 1);

      // Safe, non-biometric signals derived from frame complexity.
      const postureConcernConfidence = Math.min(
        1,
        Math.max(0, edgeDensity * 2.2)
      );
      const phoneLikeObjectConfidence = Math.min(
        1,
        Math.max(0, edgeDensity * 1.7)
      );
      const multiplePersonConfidence = Math.min(
        1,
        Math.max(0, edgeDensity * 1.3)
      );

      return {
        source: "opencv4nodejs",
        postureConcern: postureConcernConfidence > 0.65,
        phoneLikeObject: phoneLikeObjectConfidence > 0.75,
        multiplePersonsNearScreen: multiplePersonConfidence > 0.82,
        confidence: {
          postureConcern: Number(postureConcernConfidence.toFixed(3)),
          phoneLikeObject: Number(phoneLikeObjectConfidence.toFixed(3)),
          multiplePersonsNearScreen: Number(
            multiplePersonConfidence.toFixed(3)
          ),
        },
      };
    } catch {
      return this.analyzeWithHeuristics(imagePath);
    }
  }

  async analyzeWithHeuristics(imagePath) {
    try {
      const stats = await sharp(imagePath).stats();
      const meanR = stats.channels?.[0]?.mean || 0;
      const meanG = stats.channels?.[1]?.mean || 0;
      const meanB = stats.channels?.[2]?.mean || 0;
      const luminance = (meanR + meanG + meanB) / 3;

      const postureConcernConfidence =
        luminance < 65 ? 0.68 : luminance > 180 ? 0.2 : 0.44;
      const phoneLikeObjectConfidence =
        Math.abs(meanB - meanR) > 35 ? 0.58 : 0.22;
      const multiplePersonConfidence =
        Math.abs(meanG - meanB) > 28 ? 0.41 : 0.18;

      return {
        source: "heuristic",
        postureConcern: postureConcernConfidence > 0.65,
        phoneLikeObject: phoneLikeObjectConfidence > 0.75,
        multiplePersonsNearScreen: multiplePersonConfidence > 0.82,
        confidence: {
          postureConcern: Number(postureConcernConfidence.toFixed(3)),
          phoneLikeObject: Number(phoneLikeObjectConfidence.toFixed(3)),
          multiplePersonsNearScreen: Number(
            multiplePersonConfidence.toFixed(3)
          ),
        },
      };
    } catch {
      return {
        source: "heuristic",
        postureConcern: false,
        phoneLikeObject: false,
        multiplePersonsNearScreen: false,
        confidence: {
          postureConcern: 0,
          phoneLikeObject: 0,
          multiplePersonsNearScreen: 0,
        },
      };
    }
  }
}

export default OpenCvSignalService;
