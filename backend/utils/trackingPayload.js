export function normalizeApplicationPatterns(input) {
  if (typeof input === "string") {
    const text = input.trim();
    if (!text) return [];
    return [
      {
        name: text,
        timeSpent: 0,
        windowTitle: text,
        category: "Other",
        productivityScore: 0,
      },
    ];
  }
  if (!Array.isArray(input)) return [];

  return input
    .map((entry) => {
      if (typeof entry === "string") {
        const text = entry.trim();
        if (!text) return null;
        return {
          name: text,
          timeSpent: 0,
          windowTitle: text,
          category: "Other",
          productivityScore: 0,
        };
      }

      if (!entry || typeof entry !== "object") return null;

      const name =
        typeof entry.name === "string" && entry.name.trim()
          ? entry.name.trim()
          : typeof entry.appName === "string" && entry.appName.trim()
            ? entry.appName.trim()
            : typeof entry.windowTitle === "string" && entry.windowTitle.trim()
              ? entry.windowTitle.trim()
              : "Unknown";

      const timeSpentRaw =
        entry.timeSpent ??
        entry.duration ??
        entry.time ??
        entry.minutesSpent ??
        0;
      const timeSpent = Number.isFinite(Number(timeSpentRaw))
        ? Number(timeSpentRaw)
        : 0;

      const productivityRaw = entry.productivityScore ?? entry.score ?? 0;
      const productivityScore = Number.isFinite(Number(productivityRaw))
        ? Number(productivityRaw)
        : 0;

      let category =
        typeof entry.category === "string" && entry.category.trim()
          ? entry.category.trim()
          : "Other";
      if (!["Office", "Browser", "Communication", "Development", "Other"].includes(category)) {
        category = "Other";
      }

      return {
        name,
        timeSpent,
        windowTitle:
          typeof entry.windowTitle === "string" && entry.windowTitle.trim()
            ? entry.windowTitle.trim()
            : name,
        category,
        productivityScore,
      };
    })
    .filter(Boolean);
}
