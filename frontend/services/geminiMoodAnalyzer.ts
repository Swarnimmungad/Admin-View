const GEMINI_API_KEY = import.meta.env.VITE_GEMINI_API_KEY
const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent'

export interface MoodSignal {
  dominantEmotion: 'focused' | 'stressed' | 'distracted' | 'fatigued' | 'neutral' | 'anxious'
  stressIndicator: number
  engagementLevel: number
  anomalyFlag: boolean
  confidence: number
}

const SAFE_DEFAULT: MoodSignal = {
  dominantEmotion: 'neutral',
  stressIndicator: 0,
  engagementLevel: 0.5,
  anomalyFlag: false,
  confidence: 0,
}

export async function analyzeMoodFromFrame(
  frameBase64: string
): Promise<MoodSignal | null> {
  if (!GEMINI_API_KEY) {
    console.warn('[MoodAnalyzer] VITE_GEMINI_API_KEY not set - mood disabled')
    return null
  }

  try {
    const res = await fetch(`${GEMINI_ENDPOINT}?key=${GEMINI_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            {
              inline_data: {
                mime_type: 'image/jpeg',
                data: frameBase64,
              },
            },
            {
              text: `Analyze this webcam frame for non-biometric emotional indicators only.
Return ONLY valid JSON - no markdown, no explanation:
{
  "dominantEmotion": "<focused|stressed|distracted|fatigued|neutral|anxious>",
  "stressIndicator": <0.0 to 1.0>,
  "engagementLevel": <0.0 to 1.0>,
  "anomalyFlag": <true if unusually stressed or disengaged>,
  "confidence": <0.0 to 1.0>
}

STRICT RULES:
- Do NOT identify who this person is
- Do NOT infer demographics of any kind
- Do NOT describe facial features
- If face not visible return: ${JSON.stringify(SAFE_DEFAULT)}
- If confidence below 0.3 set anomalyFlag to false`,
            },
          ],
        }],
      }),
    })

    if (!res.ok) return null

    const data = await res.json()
    const text: string = data.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
    const clean = text
      .replace(/^```json\s*/im, '')
      .replace(/^```\s*/im, '')
      .replace(/```\s*$/im, '')
      .trim()

    return JSON.parse(clean) as MoodSignal
  } catch {
    return null
  }
}
