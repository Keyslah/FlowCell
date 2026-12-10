// Only URLs supplied by the application's bundled key-material module are
// allowed in a generated Main skin. User-authored URLs remain disallowed.
const trusted = new Set<string>();

export function registerBundledKeySprite(url: string): void {
  trusted.add(url);
}

export function isBundledKeySprite(url: string): boolean {
  return trusted.has(url);
}
