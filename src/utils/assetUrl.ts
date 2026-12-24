/**
 * Address of a file from public/ with a short hash of its content (listed by vite.config.ts), so that browsers may
 * keep it for a year (vercel.json) and still get a changed one at once. Map tiles have a version of their own.
 */
export function assetUrl(file: string): string {
  const hash = typeof __ASSET_HASHES__ === 'object' ? __ASSET_HASHES__[file] : undefined;
  return `${import.meta.env.BASE_URL}${file}${hash ? `?v=${hash}` : ''}`;
}
