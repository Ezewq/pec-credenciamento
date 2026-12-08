import { handleEstado } from '../server/vercel-handler';

export async function GET(): Promise<Response> {
  return handleEstado();
}
