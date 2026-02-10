export const Skeleton = ({ height = 80 }: { height?: number }) => (
  <div
    className="su-card"
    style={{
      height,
      background: "linear-gradient(90deg,#f4f7fb 20%,#ecf1f8 40%,#f4f7fb 60%)",
      backgroundSize: "200% 100%",
      animation: "suPulse 1.2s linear infinite",
    }}
  />
);
