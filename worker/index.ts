// Cloudflare Worker: phục vụ SPA (static assets) + endpoint health.
// Bản DEMO: dữ liệu nghiệp vụ chạy trong trình duyệt (tenant DEMO tách biệt mỗi máy),
// không có connector live, không có secret, không gọi API mạng xã hội.
interface Env { ASSETS: { fetch: (req: Request) => Promise<Response> } }

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/v1/health') {
      return Response.json({
        status: 'ok',
        app: 'QUI NHA THAT SMART MARKETING 1.0',
        mode: 'DEMO',
        live_connectors: 'disabled',
        time: new Date().toISOString(),
        traceId: crypto.randomUUID(),
      });
    }
    if (url.pathname.startsWith('/api/')) {
      return Response.json(
        { error: { code: 'NOT_IMPLEMENTED', message: 'Bản demo chưa có API backend dùng chung. Dữ liệu demo lưu trong trình duyệt.' }, traceId: crypto.randomUUID() },
        { status: 404 },
      );
    }
    return env.ASSETS.fetch(request);
  },
};
