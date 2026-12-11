/**
 * True only for absolute http(s) URLs. The OSINT tree is third-party data and
 * contains non-web links (e.g. a `javascript:` bookmarklet); those must not be
 * rendered as clickable links or handed to the OS to open.
 */
export function isWebUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}
