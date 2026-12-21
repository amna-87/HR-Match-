// WhatsApp share link for a public job (feature pack §4): title, location and the public URL only.
// Never includes an apply contact.
export function whatsappShareHref(title: string, location: string | null | undefined, url: string): string {
  const where = location?.trim() ? ` · ${location.trim()}` : "";
  return `https://wa.me/?text=${encodeURIComponent(`${title}${where}\n${url}`)}`;
}
