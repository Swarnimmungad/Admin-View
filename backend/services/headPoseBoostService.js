export function computeHeadPoseBoost(headPoseData = {}) {
  const postureLabel = String(headPoseData?.postureLabel || "NEUTRAL").toUpperCase();
  const eyesLookingDown = Boolean(headPoseData?.eyesLookingDown);
  const sustainedHeadDownSeconds = Number(headPoseData?.sustainedHeadDownSeconds || 0);

  if (
    postureLabel === "HEAD_DOWN" &&
    eyesLookingDown &&
    sustainedHeadDownSeconds >= 30
  ) {
    return 0.12;
  }

  if (
    postureLabel === "HEAD_DOWN" &&
    eyesLookingDown &&
    sustainedHeadDownSeconds >= 10
  ) {
    return 0.08;
  }

  if (postureLabel === "HEAD_DOWN" && sustainedHeadDownSeconds >= 15) {
    return 0.06;
  }

  if (postureLabel === "HEAD_DOWN") {
    return 0.03;
  }

  return 0.0;
}
