export function formatLength(metres: number): string {
  if (metres < 1) {
    const centimetres = Math.round(metres * 1000) / 10;
    return `${Number(centimetres.toFixed(1))}cm`;
  }

  return `${Number(metres.toFixed(3))}m`;
}

export function normaliseLength(value: string): number | null {
  const parsed = Number(value.trim().replace(",", "."));

  if (!Number.isFinite(parsed) || parsed <= 0) return null;

  return Math.round(parsed * 1000) / 1000;
}
