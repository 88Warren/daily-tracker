// Used by `npm run dev`: waits until the API answers before Vite starts, so the first page load
// does not hit the proxy before the server is up (the server compiles with tsc first).
const port = process.env.PORT || 3001
const url = `http://localhost:${port}/api/health`
const timeoutMs = 120_000
const started = Date.now()

console.log(`Waiting for the API on :${port} before starting the client...`)
for (;;) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) })
    if (res.ok) break
  } catch {
    // not listening yet
  }
  if (Date.now() - started > timeoutMs) {
    // Start the client anyway, so a server problem does not also block the UI
    console.warn(`The API did not answer on ${url} within ${timeoutMs / 1000}s. Starting the client anyway; check the server output.`)
    break
  }
  await new Promise((r) => setTimeout(r, 500))
}
