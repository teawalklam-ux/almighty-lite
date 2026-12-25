export function finiteValueAsNumber(valueAsNumber: number, fallback: number) {
  return Number.isFinite(valueAsNumber) ? valueAsNumber : fallback;
}
