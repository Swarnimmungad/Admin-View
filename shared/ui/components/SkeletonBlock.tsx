export function SkeletonBlock({ height = 120 }: { height?: number }) {
  return (
    <div
      className="glass"
      style={{
        height,
        background:
          "linear-gradient(90deg, rgba(255,255,255,0.05) 0%, rgba(255,255,255,0.11) 50%, rgba(255,255,255,0.05) 100%)",
        backgroundSize: "220% 100%",
        animation: "skeletonSlide 1.2s linear infinite",
      }}
    />
  );
}
