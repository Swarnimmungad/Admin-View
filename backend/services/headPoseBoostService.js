function clampBoost(value) {
  const numeric = Number(value || 0);
  return Number.isFinite(numeric) ? numeric : 0;
}

export function computeHeadPoseBoost(headPoseData = {}, behavioralMetrics = {}) {
  const postureLabel = String(headPoseData?.postureLabel || "NEUTRAL").toUpperCase();
  const eyesLookingDown = Boolean(headPoseData?.eyesLookingDown);
  const sustainedHeadDownSeconds = Number(headPoseData?.sustainedHeadDownSeconds || 0);
  const keystrokesPerMinute = Number(
    behavioralMetrics?.keystrokesPerMinute ??
      behavioralMetrics?.keystrokes_per_min ??
      0
  );

  let layer1Boost = 0.0;
  if (
    postureLabel === "HEAD_DOWN" &&
    eyesLookingDown &&
    sustainedHeadDownSeconds >= 30
  ) {
    layer1Boost = 0.12;
  } else if (
    postureLabel === "HEAD_DOWN" &&
    eyesLookingDown &&
    sustainedHeadDownSeconds >= 10
  ) {
    layer1Boost = 0.08;
  } else if (postureLabel === "HEAD_DOWN" && sustainedHeadDownSeconds >= 15) {
    layer1Boost = 0.06;
  } else if (postureLabel === "HEAD_DOWN") {
    layer1Boost = 0.03;
  }

  let layer2Boost = 0.0;
  if (postureLabel === "HEAD_DOWN") {
    if (keystrokesPerMinute >= 120 && eyesLookingDown) {
      layer2Boost = 0.28;
    } else if (keystrokesPerMinute >= 120) {
      layer2Boost = 0.22;
    } else if (keystrokesPerMinute >= 80 && eyesLookingDown) {
      layer2Boost = 0.18;
    } else if (keystrokesPerMinute >= 80) {
      layer2Boost = 0.13;
    } else if (keystrokesPerMinute >= 50 && eyesLookingDown) {
      layer2Boost = 0.08;
    } else if (keystrokesPerMinute >= 50) {
      layer2Boost = 0.04;
    }

    if (keystrokesPerMinute >= 80 && sustainedHeadDownSeconds >= 120) {
      layer2Boost = Math.max(layer2Boost, 0.22);
    }
  }

  let layer3Boost = 0.0;
  if (postureLabel === "HEAD_DOWN") {
    if (sustainedHeadDownSeconds >= 120) {
      layer3Boost = 0.28;
    } else if (sustainedHeadDownSeconds >= 90) {
      layer3Boost = 0.20;
    } else if (sustainedHeadDownSeconds >= 60) {
      layer3Boost = 0.14;
    } else if (sustainedHeadDownSeconds >= 30) {
      layer3Boost = 0.08;
    } else if (sustainedHeadDownSeconds >= 15) {
      layer3Boost = 0.04;
    }
  }

  const rawCombined = clampBoost(layer1Boost + layer2Boost + layer3Boost);
  const totalBoost = Math.min(0.55, rawCombined);
  const ceilingApplied = rawCombined > 0.55;

  return {
    totalBoost,
    breakdown: {
      layer1Boost: clampBoost(layer1Boost),
      layer2Boost: clampBoost(layer2Boost),
      layer3Boost: clampBoost(layer3Boost),
      rawCombined,
      ceilingApplied,
    },
  };
}
