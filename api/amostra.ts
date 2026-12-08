import { handleAmostra } from '../server/vercel-handler';

export async function POST(request: Request): Promise<Response> {
  return handleAmostra(request);
}
