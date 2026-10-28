// Camp-only edits are independent. Documentation does not broaden their checks.
// Every other path conservatively checks all consumers,
// including HTTP contracts that cannot be discovered from package dependencies.
export function selectScope(paths) {
  const all = { core: true, wafflecamp: true, brc: true, mobile: true };
  if (!Array.isArray(paths) || paths.length === 0) return all;
  const scope = { core: false, wafflecamp: false, brc: false, mobile: false };
  for (const path of paths) {
    if (typeof path !== "string" || !path || path.startsWith("/") || path.split("/").includes("..")) return all;
    if (/^docs\/|\.md$/.test(path)) continue;
    if (path.startsWith("apps/wafflecamp/")) scope.wafflecamp = true;
    else if (path.startsWith("apps/brc-pickleball-club/")) scope.brc = true;
    else if (path.startsWith("apps/wafflecamp-mobile/")) scope.mobile = true;
    else return all;
  }
  return scope;
}
