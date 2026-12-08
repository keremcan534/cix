// Web mağazası pages (placeholder until the page module lands).
export const STORE_PAGES = '/store';
export async function sendStorePage(req, res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Bulunamadı');
}
