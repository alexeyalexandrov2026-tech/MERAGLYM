/** Pricing values in the tree that cost nothing to start with. */
export function isFree(pricing: string | null | undefined): boolean {
  return pricing === "free" || pricing === "freemium" || pricing === "free/freemium";
}
