// The cities a profile picks from (owners, 4 Dec 2026: "şehri listeden seçilir yapalım"): Türkiye's 81 provinces and the
// main cities of the other countries the app offers, the same names the server reads distances by
// (server/api/city-coords.mjs; app/tests/cities.test.ts fails when the two drift). In Turkish alphabetical order.
// The server still takes any text (older apps type it), so a city typed before stays as it is.
export const CITIES_BY_COUNTRY: Record<string, readonly string[]> = {
  TR: ['Adana', 'Adıyaman', 'Afyonkarahisar', 'Ağrı', 'Aksaray', 'Amasya', 'Ankara', 'Antalya', 'Ardahan', 'Artvin', 'Aydın', 'Balıkesir', 'Bartın', 'Batman', 'Bayburt', 'Bilecik', 'Bingöl', 'Bitlis', 'Bolu', 'Burdur', 'Bursa', 'Çanakkale', 'Çankırı', 'Çorum', 'Denizli', 'Diyarbakır', 'Düzce', 'Edirne', 'Elazığ', 'Erzincan', 'Erzurum', 'Eskişehir', 'Gaziantep', 'Giresun', 'Gümüşhane', 'Hakkari', 'Hatay', 'Iğdır', 'Isparta', 'İstanbul', 'İzmir', 'Kahramanmaraş', 'Karabük', 'Karaman', 'Kars', 'Kastamonu', 'Kayseri', 'Kırıkkale', 'Kırklareli', 'Kırşehir', 'Kilis', 'Kocaeli', 'Konya', 'Kütahya', 'Malatya', 'Manisa', 'Mardin', 'Mersin', 'Muğla', 'Muş', 'Nevşehir', 'Niğde', 'Ordu', 'Osmaniye', 'Rize', 'Sakarya', 'Samsun', 'Siirt', 'Sinop', 'Sivas', 'Şanlıurfa', 'Şırnak', 'Tekirdağ', 'Tokat', 'Trabzon', 'Tunceli', 'Uşak', 'Van', 'Yalova', 'Yozgat', 'Zonguldak'],
  AZ: ['Bakü', 'Gence', 'Lenkeran', 'Mingeçevir', 'Nahçıvan', 'Sumgayıt', 'Şeki', 'Yevlah'],
  DE: ['Aachen', 'Augsburg', 'Berlin', 'Bielefeld', 'Bochum', 'Bonn', 'Bremen', 'Dortmund', 'Dresden', 'Duisburg', 'Düsseldorf', 'Essen', 'Frankfurt', 'Freiburg', 'Gelsenkirchen', 'Hamburg', 'Hannover', 'Heilbronn', 'Karlsruhe', 'Kassel', 'Kiel', 'Köln', 'Leipzig', 'Mainz', 'Mannheim', 'Mönchengladbach', 'Münih', 'Münster', 'Nürnberg', 'Offenbach', 'Stuttgart', 'Ulm', 'Wiesbaden', 'Wuppertal'],
  NL: ['Almere', 'Amersfoort', 'Amsterdam', 'Apeldoorn', 'Arnhem', 'Breda', 'Deventer', 'Dordrecht', 'Eindhoven', 'Enschede', 'Groningen', 'Haarlem', 'Lahey', 'Leiden', 'Maastricht', 'Nijmegen', 'Rotterdam', 'Tilburg', 'Utrecht', 'Zaandam', 'Zwolle'],
  CY: ['Baf', 'Gazimağusa', 'Girne', 'İskele', 'Larnaka', 'Lefke', 'Lefkoşa', 'Limasol'],
};

/** Every city, the country's own first (Türkiye when none is set), each once. */
export function cityChoices(country?: string | null): string[] {
  const first = (country && CITIES_BY_COUNTRY[country]) || CITIES_BY_COUNTRY.TR;
  const rest = Object.entries(CITIES_BY_COUNTRY)
    .filter(([, list]) => list !== first)
    .flatMap(([, list]) => list);
  return [...first, ...rest];
}
