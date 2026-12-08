import { handleArquivo } from '../server/vercel-handler';

export async function GET(request: Request): Promise<Response> {
  return handleArquivo(request);
}
