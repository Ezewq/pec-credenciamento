import { handleOperar } from '../server/vercel-handler';

export async function POST(request: Request): Promise<Response> {
  return handleOperar(request);
}
