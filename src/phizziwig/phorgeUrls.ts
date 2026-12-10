// URLs of this Phorge, written as its references when they are pasted alone:
// a wiki page "https://phorge.example.com/w/a/b/" as "[[ a/b/ ]]", which
// Phorge shows with the page's title (and marks when the page does not
// exist); a task or revision "https://phorge.example.com/T12" as "{T12}",
// which shows its title too, and with a comment's anchor
// (".../T12#345") as "T12#345", which links to the comment.
//
// Only the page itself: a URL with a query ("?v=3", a version) or of another
// application (/phriction/history/...) stays a URL. A wiki page's anchor stays
// with the slug ("a/b/#setup"), as Phorge's wiki links take it.

/** The path, query and anchor of a URL of this Phorge, or null for another site's. */
function ownUrl(url: string, origin: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  // On another protocol it is still this Phorge (an old link with http:).
  return /^https?:$/.test(parsed.protocol) && parsed.host === new URL(origin).host && !parsed.username ? parsed : null;
}

/** The slug of a page of this Phorge's wiki, with its anchor, or null. */
export function wikiPageSlug(url: string, origin = location.origin): string | null {
  const parsed = ownUrl(url, origin);
  const match = parsed && !parsed.search ? /^\/w\/(.+)$/.exec(parsed.pathname) : null;
  if (!match) {
    return null;
  }
  const path = decoded(match[1]);
  const slug = path + decoded(parsed!.hash);
  // A slug of its own ("[[ a | b ]]" would be a name, "[[ ./x ]]" a relative link, "a%23b" an anchor).
  return /[\s|[\]]/.test(slug) || path.includes("#") || /^\.\.?\//.test(slug) ? null : slug;
}

/** The reference of a task or revision of this Phorge: "{T12}", or "T12#345" with an anchor; or null. */
export function objectReference(url: string, origin = location.origin): string | null {
  const parsed = ownUrl(url, origin);
  const monogram = parsed && !parsed.search ? /^\/([TD][1-9]\d*)$/.exec(parsed.pathname)?.[1] : null;
  if (!monogram) {
    return null;
  }
  const anchor = decoded(parsed!.hash.slice(1));
  if (!anchor) {
    return `{${monogram}}`;
  }
  // As Phorge's references take anchors (PhabricatorObjectRemarkupRule, inline.ts).
  return /^[-\p{L}\p{N}_]+$/u.test(anchor) ? `${monogram}#${anchor}` : null;
}

/** Percent-encoding decoded where it can be: slugs with umlauts read as they are typed. */
function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
