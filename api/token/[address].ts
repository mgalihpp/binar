import { handle } from "../../src/web/vercel.ts"

export const GET = (request: Request): Promise<Response> =>
  handle((api) => api.token(new URL(request.url).pathname.split("/").at(-1) ?? "", request.url))
