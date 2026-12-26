import { handle } from "../src/web/vercel.ts"

export const GET = (request: Request): Promise<Response> => handle((api) => api.wallets(request.url))
