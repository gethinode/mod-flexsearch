/*
  Asserts how params.modules.flexsearch.engine = "hugo" resolves, on whichever Hugo
  runs the test. Rebuilds the exampleSite with the engine set through Hugo's
  HUGO_PARAMS_MODULES_FLEXSEARCH_ENGINE environment variable into temporary
  directories, so the default build that the other checks read stays untouched.

  - On Hugo older than v0.172.0, native search does not exist: the build must fall
    back to FlexSearch, publish its index, publish no native index, and warn.
  - On Hugo v0.172.0 or later with `[search] enable = true` (HUGO_SEARCH_ENABLE),
    the build must publish Hugo's native index and client, skip the FlexSearch
    index and library, and point the runtime bundle at a client file that exists.
  - On Hugo v0.172.0 or later without native search enabled, the build must fall
    back to FlexSearch with its library and warn, as on older Hugo.

  Run after `pnpm build`, which vendors the modules these builds read.
*/
import { execSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const INDEX = 'js/flexsearch-index.en.json'
const BUNDLE = 'js/main.bundle.js'
const NATIVE_META = '_search/meta.json'
const WARNING = 'Falling back to the flexsearch engine'
const LIBRARY = 'IndexedDB'

const failures = []
const fail = (msg) => failures.push(msg)

// `hugo version` prints e.g. "hugo v0.172.1-<hash>+extended linux/amd64 ...".
const versionLine = execSync('hugo version', { encoding: 'utf8' })
const match = versionLine.match(/v(\d+)\.(\d+)\.(\d+)/)
if (!match) {
  console.error(`unable to read the Hugo version from: ${versionLine.trim()}`)
  process.exit(1)
}
const [major, minor] = [Number(match[1]), Number(match[2])]
const native = major > 0 || minor >= 172
const version = `v${match[1]}.${match[2]}.${match[3]}`

// Builds the exampleSite with the given environment and returns the output
// directory and the build log. One command string through the shell, as
// package.json runs hugo: on Windows the pnpm-installed hugo is a .cmd shim that
// only a shell resolves.
async function build (env) {
  const dest = await mkdtemp(join(tmpdir(), 'flexsearch-engine-'))
  const log = execSync(`hugo --gc -s exampleSite -d "${dest}" --logLevel warn 2>&1`, {
    env: { ...process.env, HUGO_PARAMS_MODULES_FLEXSEARCH_ENGINE: 'hugo', ...env },
    encoding: 'utf8'
  })
  return { dest, log }
}

// Expects a FlexSearch build: its index is published with documents, Hugo's
// native index is absent, and the fallback warning names the given reason.
async function expectFallback (label, { dest, log }, reason) {
  if (!existsSync(join(dest, INDEX))) {
    fail(`${label}: ${INDEX} is missing, so the fallback to FlexSearch did not publish its index`)
  } else {
    const docs = JSON.parse(await readFile(join(dest, INDEX), 'utf8'))
    if (!Array.isArray(docs) || docs.length === 0) fail(`${label}: ${INDEX} holds no documents`)
  }
  if (existsSync(join(dest, NATIVE_META))) fail(`${label}: ${NATIVE_META} is published although native search is not in effect`)
  const bundle = await readFile(join(dest, BUNDLE), 'utf8')
  if (!bundle.includes(LIBRARY)) fail(`${label}: ${BUNDLE} does not contain the FlexSearch library`)
  if (!log.includes(WARNING)) fail(`${label}: the build did not warn "${WARNING}"`)
  if (!log.includes(reason)) fail(`${label}: the fallback warning does not say "${reason}"`)
}

const dirs = []
try {
  if (!native) {
    const result = await build({ HUGO_SEARCH_ENABLE: 'true' })
    dirs.push(result.dest)
    await expectFallback(`Hugo ${version}`, result, 'requires Hugo v0.172.0 or later')
  } else {
    const disabled = await build({})
    dirs.push(disabled.dest)
    await expectFallback(`Hugo ${version} without [search] enable`, disabled, 'native search is disabled')

    const label = `Hugo ${version} with [search] enable`
    const { dest, log } = await build({ HUGO_SEARCH_ENABLE: 'true' })
    dirs.push(dest)
    if (log.includes(WARNING)) fail(`${label}: the build fell back to FlexSearch — ${log}`)
    if (existsSync(join(dest, INDEX))) fail(`${label}: ${INDEX} is published although the hugo engine is in effect`)
    if (!existsSync(join(dest, NATIVE_META))) {
      fail(`${label}: ${NATIVE_META} is missing, so Hugo did not publish its native index`)
    } else {
      const meta = JSON.parse(await readFile(join(dest, NATIVE_META), 'utf8'))
      if (!Array.isArray(meta.pages) || meta.pages.length === 0) fail(`${label}: ${NATIVE_META} lists no pages`)
    }
    // The runtime imports the client by URL; it must be published at that URL.
    const bundle = await readFile(join(dest, BUNDLE), 'utf8')
    const client = bundle.match(/new URL\("([^"]+)",\s*document\.baseURI\)/)
    if (!client) {
      fail(`${label}: ${BUNDLE} carries no search client URL, so the hugo backend was not emitted`)
    } else if (!existsSync(join(dest, client[1]))) {
      fail(`${label}: the bundle imports ${client[1]}, which is not published`)
    }
    if (bundle.includes('new FlexSearch.Document')) fail(`${label}: ${BUNDLE} still builds a FlexSearch index`)
    if (bundle.includes(LIBRARY)) fail(`${label}: ${BUNDLE} still contains the unused FlexSearch library`)
  }
} finally {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })))
}

if (failures.length > 0) {
  console.error(`FAIL search engine on Hugo ${version}:`)
  for (const msg of failures) console.error(`  - ${msg}`)
  process.exit(1)
}
console.log(native
  ? `PASS search engine on Hugo ${version}: "hugo" publishes the native index, and falls back to FlexSearch while native search is disabled`
  : `PASS search engine on Hugo ${version}: "hugo" falls back to FlexSearch before Hugo v0.172.0`)
