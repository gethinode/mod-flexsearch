/*
  Asserts params.modules.flexsearch.exactFacet with the "hugo" engine, by running
  the backend the runtime bundle emits against the index the build publishes.

  The exampleSite gives the second page the id EX-02 and the first page the id
  EX-01-02, and the first page's text names EX-02 twice. Hugo's client splits the
  query "EX-02" into "ex" and "02", so ranking alone lists the first page and
  never the second, whose id is a facet but not an indexed field. The fifth page
  pins the keywords "Onboarding guide" and "EX-02" in search_pins, and the first
  page's text names the onboarding guide.

  - exactFacet = "id" (one name): "EX-02", whatever its case, lists the second
    page first, and a query that is no facet value ranks as before.
  - exactFacet = ["id", "search_pins"] (a list): "onboarding  GUIDE" lists the
    fifth page first; "EX-02" lists the second page, then the fifth, each once;
    "onboarding" alone pins nothing.

  Builds into temporary directories, so the default build that the other checks
  read stays untouched. Skips on Hugo older than v0.172.0, which has no native
  search. Run after `pnpm build`, which vendors the modules these builds read.
*/
import { execSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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

// Returns the backend's immediately invoked function from the bundle, matching
// braces from its opening declaration. Esbuild may convert `const` to `var`.
function backendSource (bundle) {
  const start = bundle.search(/(?:const|var) backend = \(\(\) => \{/)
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

const realFetch = globalThis.fetch

// Builds the exampleSite with native search and the given TOML merged over its
// configuration, and resolves to the backend the bundle emits, loaded against
// the published index.
async function build (dest, toml) {
  const config = join(dest, 'exact-facet.toml')
  await writeFile(config, `[search]\n  enable = true\n${toml}`)
  execSync(`hugo -e development --gc -s exampleSite --config hugo.toml,"${config}" -d "${join(dest, 'public')}" --logLevel warn 2>&1`, {
    env: { ...process.env, HUGO_PARAMS_MODULES_FLEXSEARCH_ENGINE: 'hugo' },
    encoding: 'utf8'
  })
  const site = join(dest, 'public')
  const bundle = await readFile(join(site, BUNDLE), 'utf8')
  const source = backendSource(bundle)
  const client = bundle.match(/const clientUrl = new URL\("([^"]+)"/)
  if (!source || !client) throw new Error(`${BUNDLE} carries no hugo backend`)

  // The backend imports the client by its site-relative URL, and the client
  // fetches its index the same way; resolve both against the build instead.
  globalThis.fetch = async (url) => new Response(await readFile(join(site, String(url))))
  const clientFile = pathToFileURL(join(site, client[1])).href
  const local = source.replace(JSON.stringify(client[1]), JSON.stringify(clientFile))
  const factory = new Function('maxResult', 'document', `${local}\nreturn backend`)
  const backend = factory(5, { baseURI: clientFile })
  await backend.load()
  return async (text) => (await backend.query(text)).map((doc) => doc.href)
}

// Fails unless the query lists the expected pages first, in order, each once.
function expect (label, text, result, first) {
  const where = `${label}: query ${JSON.stringify(text)} lists ${JSON.stringify(result)}`
  if (JSON.stringify(result.slice(0, first.length)) !== JSON.stringify(first)) fail(`${where}, not ${JSON.stringify(first)} first`)
  if (new Set(result).size !== result.length) fail(`${where}, a page twice`)
}

const cases = [
  ['one facet', 'facets = ["id"]\n[params.modules.flexsearch]\n  exactFacet = "id"\n', async (hrefs, label) => {
    for (const text of ['EX-02', ' ex-02 ']) expect(label, text, await hrefs(text), ['/second/'])
    expect(label, 'depends', await hrefs('depends'), ['/first/'])
  }],
  ['a list of facets', 'facets = ["id", "search_pins"]\n[params.modules.flexsearch]\n  exactFacet = ["id", "search_pins"]\n', async (hrefs, label) => {
    expect(label, 'onboarding  GUIDE', await hrefs('onboarding  GUIDE'), ['/fifth/', '/first/'])
    expect(label, 'EX-02', await hrefs('EX-02'), ['/second/', '/fifth/', '/first/'])
    const partial = await hrefs('onboarding')
    if (partial.includes('/fifth/')) fail(`${label}: query "onboarding" lists /fifth/, so a partial keyword pinned it`)
  }]
]

for (const [label, toml, check] of cases) {
  const dest = await mkdtemp(join(tmpdir(), 'flexsearch-exact-'))
  try {
    await check(await build(dest, toml), label)
  } catch (err) {
    fail(`${label}: ${err.message}`)
  } finally {
    globalThis.fetch = realFetch
    await rm(dest, { recursive: true, force: true })
  }
}

if (failures.length > 0) {
  console.error(`FAIL exact facet on Hugo ${version}:`)
  for (const msg of failures) console.error(`  - ${msg}`)
  process.exit(1)
}
console.log(`PASS exact facet on Hugo ${version}: a query equal to a value of one facet or a list of them lists its page first`)
