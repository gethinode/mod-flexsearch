/*
  Asserts params.modules.flexsearch.exactFacet with the "hugo" engine, by running
  the backend the runtime bundle emits against the index the build publishes.

  The exampleSite gives the second page the id EX-02 and the first page the id
  EX-01-02, and the first page's text names EX-02 twice. Hugo's client splits the
  query "EX-02" into "ex" and "02", so ranking alone lists the first page and
  never the second, whose id is a facet but not an indexed field. With
  exactFacet = "id", the query lists the second page first, whatever its case,
  and a query that is no facet value ranks as before.

  Builds into a temporary directory with Hugo's environment variables, so the
  default build that the other checks read stays untouched. Skips on Hugo older
  than v0.172.0, which has no native search. Run after `pnpm build`, which
  vendors the modules this build reads.
*/
import { execSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const BUNDLE = 'js/main.bundle.js'

const versionLine = execSync('hugo version', { encoding: 'utf8' })
const match = versionLine.match(/v(\d+)\.(\d+)\.(\d+)/)
if (!match) {
  console.error(`unable to read the Hugo version from: ${versionLine.trim()}`)
  process.exit(1)
}
const version = `v${match[1]}.${match[2]}.${match[3]}`
if (Number(match[1]) === 0 && Number(match[2]) < 172) {
  console.log(`SKIP exact facet on Hugo ${version}: native search needs Hugo v0.172.0 or later`)
  process.exit(0)
}

// Returns the source of `const backend = (() => { ... })();` from the bundle,
// matching braces from its opening line.
function backendSource (bundle) {
  const start = bundle.indexOf('const backend = (() => {')
  if (start < 0) return null
  let depth = 0
  for (let i = bundle.indexOf('{', start); i < bundle.length; i++) {
    if (bundle[i] === '{') depth++
    else if (bundle[i] === '}' && --depth === 0) {
      const end = bundle.indexOf(';', i)
      return bundle.slice(start, end + 1)
    }
  }
  return null
}

const failures = []
const fail = (msg) => failures.push(msg)

const dest = await mkdtemp(join(tmpdir(), 'flexsearch-exact-'))
const realFetch = globalThis.fetch
try {
  execSync(`hugo --gc -s exampleSite -d "${dest}" --logLevel warn 2>&1`, {
    env: {
      ...process.env,
      HUGO_PARAMS_MODULES_FLEXSEARCH_ENGINE: 'hugo',
      HUGO_PARAMS_MODULES_FLEXSEARCH_EXACTFACET: 'id',
      HUGO_SEARCH_ENABLE: 'true',
      HUGO_SEARCH_FACETS: 'id'
    },
    encoding: 'utf8'
  })
  const bundle = await readFile(join(dest, BUNDLE), 'utf8')
  const source = backendSource(bundle)
  const client = bundle.match(/const clientUrl = new URL\("([^"]+)"/)
  if (!source || !client) throw new Error(`${BUNDLE} carries no hugo backend`)

  // The backend imports the client by its site-relative URL, and the client
  // fetches its index the same way; resolve both against the build instead.
  globalThis.fetch = async (url) => new Response(await readFile(join(dest, String(url))))
  const clientFile = pathToFileURL(join(dest, client[1])).href
  const local = source.replace(JSON.stringify(client[1]), JSON.stringify(clientFile))
  const factory = new Function('maxResult', 'document', `${local}\nreturn backend`)
  const backend = factory(5, { baseURI: clientFile })
  await backend.load()

  const hrefs = async (text) => (await backend.query(text)).map((doc) => doc.href)
  for (const text of ['EX-02', ' ex-02 ']) {
    const result = await hrefs(text)
    if (result[0] !== '/second/') fail(`query ${JSON.stringify(text)} lists ${JSON.stringify(result)}, not /second/ first`)
    if (new Set(result).size !== result.length) fail(`query ${JSON.stringify(text)} lists a page twice: ${JSON.stringify(result)}`)
  }
  const ranked = await hrefs('depends')
  if (ranked[0] !== '/first/') fail(`query "depends" lists ${JSON.stringify(ranked)}, not /first/ first`)
} catch (err) {
  fail(err.message)
} finally {
  globalThis.fetch = realFetch
  await rm(dest, { recursive: true, force: true })
}

if (failures.length > 0) {
  console.error(`FAIL exact facet on Hugo ${version}:`)
  for (const msg of failures) console.error(`  - ${msg}`)
  process.exit(1)
}
console.log(`PASS exact facet on Hugo ${version}: a query equal to an id lists its page first`)
