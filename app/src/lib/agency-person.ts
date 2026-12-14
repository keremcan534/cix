// Ajans merkezi (owners, 14 Dec 2026): a streamer's row opens her profile, the same screen as everywhere else in the
// app (/kullanici/<id>; one's own is the Profil tab). A sample build's people have no profile, so their rows stay put.
export function personHref(id: string | null | undefined, me: string | null, demo: boolean): string | null {
  if (demo || !id) return null;
  return id === me ? '/(tabs)/profil' : `/kullanici/${id}`;
}
