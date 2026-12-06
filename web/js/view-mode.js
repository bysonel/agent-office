export function isDemoMode(params = new URLSearchParams(location.search)) {
  return params.has('demo');
}
