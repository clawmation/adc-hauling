import { getDeps } from '@/lib/server/deps'
import { handleStartQuote } from '@/lib/server/handlers/start-quote'

export async function POST(req: Request) {
  return handleStartQuote(req, getDeps())
}
