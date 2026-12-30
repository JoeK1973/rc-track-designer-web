import { dotPaint } from "@/lib/flatPaint";

/** A bot dot as the designer's lists and plan show it. size: pixels, or as wide as what it's in. */
export default function BotDot({ type, size }: { type: string; size?: number }) {
  const { fill, edge } = dotPaint(type);
  return (
    <span
      aria-hidden="true"
      style={{ display: "block", flex: "0 0 auto", width: size ?? "100%", aspectRatio: "1 / 1", borderRadius: "50%", background: fill, border: `1.5px solid ${edge}`, boxSizing: "border-box" }}
    />
  );
}
