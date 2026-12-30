// The sites the owner allowed. X is not among them: public/x-*.js own x.com and twitter.com.
const OWN = /^(www\.)?(x|twitter)\.com$/

export function isOwnSite(host: string): boolean {
  return OWN.test(host.toLowerCase())
}

// Chrome's host permission for one site, as the popup asks for it and the background checks it.
export function sitePattern(host: string): string {
  return `*://${host.toLowerCase()}/*`
}

export function siteHosts(allowed: unknown): string[] {
  const list = Array.isArray(allowed) ? allowed : []
  return Array.from(new Set(list
    .filter((d): d is string => typeof d === 'string')
    .map((d) => d.trim().toLowerCase())
    .filter((d) => /^[a-z0-9.-]+$/.test(d) && d.includes('.') && !isOwnSite(d))))
}
