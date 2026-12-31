### API CORS no longer trusts `*-<team>.vercel.app` (playa-d338v)

`services/api/src/cors-origin.ts` reflected any origin ending in the team suffix with credentials on every route. Anyone can create a Vercel project with a URL ending that way, so a page there could call the API with a signed-in user's cookies. The suffix rule is gone (API/portal/platform Vercel previews are disabled anyway), and `*.playaos.app` origins must now be `https`. The embed-widget docs no longer list preview deploys as first-party.
