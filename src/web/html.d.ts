declare module "*.html" {
  const page: Bun.HTMLBundle
  export default page
}
declare module "*.svg" {
  const url: string
  export default url
}
