let lastGroqSuccessAt = null;

export function markGroqSuccess(date = new Date()) {
  lastGroqSuccessAt = date instanceof Date ? date : new Date(date);
}

export function getGroqHealthSnapshot() {
  return {
    lastGroqSuccessAt,
    groqHealthy:
      Boolean(lastGroqSuccessAt) &&
      Date.now() - new Date(lastGroqSuccessAt).getTime() <= 5 * 60 * 1000,
  };
}

export default {
  markGroqSuccess,
  getGroqHealthSnapshot,
};
