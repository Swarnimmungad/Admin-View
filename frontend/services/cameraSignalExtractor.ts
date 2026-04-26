export interface CameraSignals {
  face_count: number
  phone_near_screen: boolean
  head_pose_away: boolean
  multiple_viewers: boolean
  timestamp: number
}

/**
 * Privacy contract:
 * - Do not transmit raw pixel/frame data.
 * - Do not perform identity inference or face recognition.
 * - Only emit non-biometric risk metadata.
 */
export function extractCameraSignals(
  videoElement: HTMLVideoElement,
  canvas: HTMLCanvasElement
): CameraSignals | null {
  const ctx = canvas.getContext('2d')
  if (!ctx || videoElement.readyState < 2) return null

  try {
    canvas.width = videoElement.videoWidth
    canvas.height = videoElement.videoHeight
    ctx.drawImage(videoElement, 0, 0)

    return {
      face_count: 0,
      phone_near_screen: false,
      head_pose_away: false,
      multiple_viewers: false,
      timestamp: Date.now(),
    }
  } catch {
    return null
  }
}
