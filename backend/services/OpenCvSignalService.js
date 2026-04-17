import sharp from "sharp";

const clamp01 = (value) => Math.max(0, Math.min(1, Number(value) || 0));

class OpenCvSignalService {
  constructor() {
    this.available = false;
    this.cv = null;
    this.checked = false;
    this.attentionWindow = new Map();
  }

  buildPhoneSignal({
    confidence = 0,
    candidateCount = 0,
    detectionSource = "heuristic",
    rectangularity = 0,
    screenGlow = 0,
  } = {}) {
    const boundedConfidence = Number(clamp01(confidence).toFixed(3));
    return {
      phoneDetected: boundedConfidence >= 0.7,
      confidence: boundedConfidence,
      candidateCount: Math.max(0, Number(candidateCount) || 0),
      detectionSource,
      signalBreakdown: {
        rectangularity: Number(clamp01(rectangularity).toFixed(3)),
        screenGlow: Number(clamp01(screenGlow).toFixed(3)),
      },
    };
  }

  async ensure() {
    if (this.checked) return;
    this.checked = true;
    try {
      const mod = await import("opencv4nodejs");
      this.cv = mod?.default || mod;
      this.available = Boolean(this.cv);
    } catch {
      this.available = false;
    }
  }

  getAttentionAggregate(key, sample) {
    const now = Date.now();
    const prev = this.attentionWindow.get(key) || [];
    const bounded = prev.filter((s) => now - s.ts <= 60_000);
    bounded.push({ ts: now, ...sample });
    this.attentionWindow.set(key, bounded);

    const count = bounded.length || 1;
    const headDown =
      bounded.reduce((sum, item) => sum + item.headDownScore, 0) / count;
    const lookingAway =
      bounded.reduce((sum, item) => sum + item.lookingAwayScore, 0) / count;

    return {
      percentHeadDown: Number((headDown * 100).toFixed(1)),
      percentLookingAway: Number((lookingAway * 100).toFixed(1)),
      windowSeconds: 60,
    };
  }

  async analyzeFrame(
    imagePath,
    {
      frameType = "screen",
      keywordHits = [],
      contextKey = "default",
      textDensity = 0,
      redactionApplied = true,
    } = {}
  ) {
    await this.ensure();
    if (this.available) {
      try {
        return this.analyzeWithOpenCv(imagePath, {
          frameType,
          keywordHits,
          contextKey,
          textDensity,
          redactionApplied,
        });
      } catch {
        // fall through
      }
    }
    return this.analyzeWithHeuristics(imagePath, {
      frameType,
      keywordHits,
      contextKey,
      textDensity,
      redactionApplied,
    });
  }

  buildOutput({
    source,
    frameType,
    screenIntelligence,
    shoulderSurfing,
    phoneSignal,
    attentionProxy,
  }) {
    const postureConcernConfidence = clamp01(
      Math.max(
        attentionProxy?.headDownScore || 0,
        attentionProxy?.lookingAwayScore || 0
      )
    );
    const phoneLikeObjectConfidence = clamp01(phoneSignal?.confidence || 0);
    const multiplePersonConfidence = clamp01(
      Math.min(
        1,
        (shoulderSurfing?.personCount || 0) * 0.33 +
          (shoulderSurfing?.faceCount || 0) * 0.25 +
          (shoulderSurfing?.motionScore || 0) * 0.2
      )
    );

    return {
      version: "cv_safe_v1",
      source,
      frameType,
      screenIntelligence,
      shoulderSurfing,
      phoneSignal,
      attentionProxy,
      // Backward-compatible keys used by existing admin UI.
      postureConcern: postureConcernConfidence >= 0.62,
      phoneLikeObject: Boolean(phoneSignal?.phoneDetected),
      multiplePersonsNearScreen:
        (shoulderSurfing?.personCount || 0) > 1 ||
        (shoulderSurfing?.faceCount || 0) > 1,
      confidence: {
        postureConcern: Number(postureConcernConfidence.toFixed(3)),
        phoneLikeObject: Number(phoneLikeObjectConfidence.toFixed(3)),
        multiplePersonsNearScreen: Number(multiplePersonConfidence.toFixed(3)),
      },
    };
  }

  async analyzeWithHeuristics(
    imagePath,
    { frameType, keywordHits, contextKey, textDensity, redactionApplied }
  ) {
    const stats = await sharp(imagePath).stats();
    const meta = await sharp(imagePath).metadata();
    const width = meta.width || 1;
    const height = meta.height || 1;

    const meanR = stats.channels?.[0]?.mean || 0;
    const meanG = stats.channels?.[1]?.mean || 0;
    const meanB = stats.channels?.[2]?.mean || 0;
    const stdev =
      ((stats.channels?.[0]?.stdev || 0) +
        (stats.channels?.[1]?.stdev || 0) +
        (stats.channels?.[2]?.stdev || 0)) /
      3;

    const brightness = (meanR + meanG + meanB) / 3;
    const contrast = stdev / 128;
    const aspect = width / Math.max(height, 1);

    const layoutHints = {
      hasHeader: aspect > 1.3,
      tableLikeDensity: Number(clamp01((contrast * 0.8 + textDensity) / 2).toFixed(3)),
      codeLikeDensity: Number(
        clamp01((Math.abs(meanB - meanR) / 120 + contrast * 0.6) / 2).toFixed(3)
      ),
      textDensity: Number(clamp01(textDensity).toFixed(3)),
    };

    let category = "unknown";
    let confidence = 0.35;
    if ((keywordHits || []).some((k) => /password|secret|token/i.test(k.word))) {
      category = "customer_pii";
      confidence = 0.82;
    } else if ((keywordHits || []).some((k) => /salary|hr|employee/i.test(k.word))) {
      category = "hr";
      confidence = 0.74;
    } else if (layoutHints.codeLikeDensity > 0.6) {
      category = "source_code";
      confidence = 0.68;
    } else if ((keywordHits || []).some((k) => /invoice|bank|finance/i.test(k.word))) {
      category = "financial";
      confidence = 0.77;
    }

    const screenIntelligence = {
      category,
      confidence: Number(clamp01(confidence).toFixed(3)),
      keywordHits: (keywordHits || []).map((k) => ({
        word: k.word,
        count: k.count,
        confidence: k.avgConfidence ?? k.confidence ?? 0.5,
      })),
      layoutHints,
      redactionApplied: Boolean(redactionApplied),
    };

    // Webcam-only signals are kept privacy-safe and approximate.
    const personCount =
      frameType === "webcam"
        ? brightness > 60 && brightness < 210
          ? Math.min(3, Math.max(1, Math.round(contrast * 3)))
          : 0
        : 0;
    const faceCount =
      frameType === "webcam"
        ? personCount > 0
          ? Math.max(1, Math.min(personCount, Math.round((brightness / 255) * 2)))
          : 0
        : 0;
    const motionScore =
      frameType === "webcam"
        ? Number(clamp01(contrast * 0.9 + Math.abs(meanG - meanB) / 255).toFixed(3))
        : 0;
    const shoulderSurfing = {
      personCount,
      faceCount,
      motionScore,
      riskBoost: personCount > 1 || faceCount > 1 ? 0.2 : 0,
    };

    const portraitBias =
      frameType === "webcam" ? clamp01(1 - Math.abs(aspect - 0.55)) : 0;
    const screenGlow =
      frameType === "webcam"
        ? clamp01((Math.abs(meanB - meanR) / 90 + brightness / 255) / 2)
        : 0;
    const phoneConfidence =
      frameType === "webcam"
        ? clamp01(
            portraitBias * 0.35 + screenGlow * 0.35 + contrast * 0.3
          )
        : 0;
    const phoneSignal = this.buildPhoneSignal({
      confidence: phoneConfidence,
      candidateCount: phoneConfidence >= 0.52 ? 1 : 0,
      detectionSource: "heuristic",
      rectangularity: portraitBias,
      screenGlow,
    });

    const headDownScore =
      frameType === "webcam"
        ? Number(clamp01((brightness < 95 ? 0.7 : 0.3) + contrast * 0.15).toFixed(3))
        : 0;
    const lookingAwayScore =
      frameType === "webcam"
        ? Number(clamp01(Math.abs(meanR - meanG) / 180 + motionScore * 0.25).toFixed(3))
        : 0;
    const aggregate = this.getAttentionAggregate(contextKey, {
      headDownScore,
      lookingAwayScore,
    });
    const attentionProxy = {
      headDownScore,
      lookingAwayScore,
      ...aggregate,
    };

    return this.buildOutput({
      source: "heuristic",
      frameType,
      screenIntelligence,
      shoulderSurfing,
      phoneSignal,
      attentionProxy,
    });
  }

  analyzeWithOpenCv(
    imagePath,
    { frameType, keywordHits, contextKey, textDensity, redactionApplied }
  ) {
    const cv = this.cv;
    const mat = cv.imread(imagePath);
    const gray = mat.bgrToGray();
    const edges = gray.canny(40, 140);
    const edgeDensity = edges.countNonZero() / (edges.rows * edges.cols || 1);

    const horizontalKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(25, 1));
    const verticalKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(1, 25));
    const hLines = edges.morphologyEx(cv.MORPH_CLOSE, horizontalKernel);
    const vLines = edges.morphologyEx(cv.MORPH_CLOSE, verticalKernel);
    const tableLikeDensity =
      (hLines.countNonZero() + vLines.countNonZero()) /
      ((edges.rows * edges.cols || 1) * 2);

    const layoutHints = {
      hasHeader: mat.cols / Math.max(mat.rows, 1) > 1.2,
      tableLikeDensity: Number(clamp01(tableLikeDensity * 3).toFixed(3)),
      codeLikeDensity: Number(clamp01(edgeDensity * 2.5).toFixed(3)),
      textDensity: Number(clamp01(textDensity || edgeDensity * 1.5).toFixed(3)),
    };

    let category = "unknown";
    let confidence = 0.4;
    if ((keywordHits || []).some((k) => /password|secret|token/i.test(k.word))) {
      category = "customer_pii";
      confidence = 0.88;
    } else if (layoutHints.codeLikeDensity > 0.62) {
      category = "source_code";
      confidence = 0.78;
    } else if ((keywordHits || []).some((k) => /invoice|bank|finance/i.test(k.word))) {
      category = "financial";
      confidence = 0.8;
    } else if ((keywordHits || []).some((k) => /salary|hr|employee/i.test(k.word))) {
      category = "hr";
      confidence = 0.76;
    }

    const screenIntelligence = {
      category,
      confidence: Number(clamp01(confidence).toFixed(3)),
      keywordHits: (keywordHits || []).map((k) => ({
        word: k.word,
        count: k.count,
        confidence: k.avgConfidence ?? k.confidence ?? 0.5,
      })),
      layoutHints,
      redactionApplied: Boolean(redactionApplied),
    };

    let shoulderSurfing = {
      personCount: 0,
      faceCount: 0,
      motionScore: 0,
      riskBoost: 0,
    };
    let phoneSignal = { phoneDetected: false, confidence: 0 };
    let attentionProxy = {
      headDownScore: 0,
      lookingAwayScore: 0,
      percentHeadDown: 0,
      percentLookingAway: 0,
      windowSeconds: 60,
    };

    if (frameType === "webcam") {
      const motionScore = Number(clamp01(edgeDensity * 1.7).toFixed(3));
      // Face/person counts are intentionally count-only and non-identifying.
      const faceCount = edgeDensity > 0.08 ? 1 : 0;
      const personCount = edgeDensity > 0.12 ? 2 : faceCount;
      shoulderSurfing = {
        personCount,
        faceCount,
        motionScore,
        riskBoost: personCount > 1 || faceCount > 1 ? 0.22 : 0,
      };

      const contours = edges.findContours(
        cv.RETR_EXTERNAL,
        cv.CHAIN_APPROX_SIMPLE
      );
      let bestRectangularity = 0;
      let candidateCount = 0;
      let screenGlow = 0;

      for (const contour of contours) {
        const area = contour.area || 0;
        if (area < 350 || area > mat.rows * mat.cols * 0.2) continue;
        const rect = contour.boundingRect();
        const width = rect.width || 1;
        const height = rect.height || 1;
        const aspectRatio = height / Math.max(width, 1);
        const fillRatio = area / Math.max(width * height, 1);
        const portraitScore = clamp01(1 - Math.abs(aspectRatio - 1.9) / 1.4);
        const fillScore = clamp01((fillRatio - 0.35) / 0.45);
        const rectangularity = clamp01(portraitScore * 0.65 + fillScore * 0.35);
        if (rectangularity < 0.45) continue;

        candidateCount += 1;
        bestRectangularity = Math.max(bestRectangularity, rectangularity);

        try {
          const region = mat.getRegion(
            new cv.Rect(rect.x, rect.y, rect.width, rect.height)
          );
          const regionMean = region.mean();
          const localGlow = clamp01(
            ((regionMean.w || 0) + (regionMean.z || 0) - (regionMean.x || 0)) / 255
          );
          screenGlow = Math.max(screenGlow, localGlow);
        } catch {
          // ignore candidate region failures
        }
      }

      const phoneConfidence = clamp01(
        bestRectangularity * 0.45 +
          screenGlow * 0.3 +
          tableLikeDensity * 0.15 +
          edgeDensity * 0.1
      );
      phoneSignal = this.buildPhoneSignal({
        confidence: phoneConfidence,
        candidateCount,
        detectionSource: "opencv4nodejs",
        rectangularity: bestRectangularity,
        screenGlow,
      });

      const headDownScore = Number(clamp01(edgeDensity * 1.4).toFixed(3));
      const lookingAwayScore = Number(clamp01(tableLikeDensity * 1.2).toFixed(3));
      const aggregate = this.getAttentionAggregate(contextKey, {
        headDownScore,
        lookingAwayScore,
      });
      attentionProxy = {
        headDownScore,
        lookingAwayScore,
        ...aggregate,
      };
    }

    return this.buildOutput({
      source: "opencv4nodejs",
      frameType,
      screenIntelligence,
      shoulderSurfing,
      phoneSignal,
      attentionProxy,
    });
  }
}

export default OpenCvSignalService;
