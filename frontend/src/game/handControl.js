export function getHandLane(x) {
  if (x < 0.38) return 0;
  if (x > 0.62) return 2;
  return 1;
}
