import { handle } from "../src/web/vercel.ts"

export const GET = (): Promise<Response> => handle((api) => api.labels())
