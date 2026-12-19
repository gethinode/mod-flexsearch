# Hinode Module - FlexSearch

<!-- Tagline -->
<p align="center">
    <b>A Hugo module to add full text search powered by FlexSearch to your Hinode site</b>
    <br />
</p>

<!-- Badges -->
<p align="center">
    <a href="https://gohugo.io" alt="Hugo website">
        <img src="https://img.shields.io/badge/generator-hugo-brightgreen">
    </a>
    <a href="https://gethinode.com" alt="Hinode theme">
        <img src="https://img.shields.io/badge/theme-hinode-blue">
    </a>
    <a href="https://github.com/gethinode/mod-flexsearch/commits/main" alt="Last commit">
        <img src="https://img.shields.io/github/last-commit/gethinode/mod-flexsearch.svg">
    </a>
    <a href="https://github.com/gethinode/mod-flexsearch/issues" alt="Issues">
        <img src="https://img.shields.io/github/issues/gethinode/mod-flexsearch.svg">
    </a>
    <a href="https://github.com/gethinode/mod-flexsearch/pulls" alt="Pulls">
        <img src="https://img.shields.io/github/issues-pr-raw/gethinode/mod-flexsearch.svg">
    </a>
    <a href="https://github.com/gethinode/mod-flexsearch/blob/main/LICENSE" alt="License">
        <img src="https://img.shields.io/github/license/gethinode/mod-flexsearch">
    </a>
</p>

## About

![Logo](https://raw.githubusercontent.com/gethinode/hinode/main/static/img/logo.png)

Hinode is a clean blog theme for [Hugo][hugo], an open-source static site generator. Hinode is available as a [template][repository_template], and a [main theme][repository]. This repository maintains a Hugo module to add [FlexSearch][flexsearch] to a Hinode site. Visit the Hinode documentation site for [installation instructions][hinode_docs].

## Contributing

This module uses [semantic-release][semantic-release] to automate the release of new versions. The package uses `husky` and `commitlint` to ensure commit messages adhere to the [Conventional Commits][conventionalcommits] specification. You can run `npx git-cz` from the terminal to help prepare the commit message.

## Configuration

This module supports the following parameters (see the section `params.modules` in `config.toml`):

| Setting                   | Default  | Description |
|---------------------------|----------|-------------|
| `flexsearch.canonifyURLs` | false    | If set, uses absolute URLs for the indexed pages instead of relative URLs. |
| `flexsearch.frontmatter`  | false    | If set, includes front matter in the page content. The search index function adds all parameters with the name `content`, `heading`, `title`, `preheading` recursively. |
| `flexsearch.filter`       | "params" | Restricts the scanned frontmatter variables to the named filter. By default, all front matter variables are scanned. Only applicable when `flexsearch.frontmatter` is set. |
| `flexsearch.summaryOnly`  | false    | If set, indexes each page's summary instead of its full content. Reduces the size of the generated search index considerably on large sites, at the cost of matching only summary text. |
| `flexsearch.lazyLoad`     | false    | If set, postpones fetching the search index until the visitor's first search interaction. By default the index is fetched as soon as the page's scripts run. See the note below on how the index is published. |
| `flexsearch.engine`       | "flexsearch" | Selects the search engine: `flexsearch`, or `hugo` for Hugo's native search (experimental, Hugo v0.172.0 or later). See [Native search engine](#native-search-engine-experimental) below. |
| `flexsearch.exactFacet`   | []       | With the `hugo` engine, names a facet of the site's `[search]` configuration, or a list of them, such as a page identifier or pinned keywords. A query that equals one of a facet's values lists the matching page first. See [Exact matches on a facet](#exact-matches-on-a-facet). |

> [!NOTE]
> The search index is published as a separate per-language JSON asset
> (`js/flexsearch-index.<lang>.json`) and fetched at runtime; it is not bundled
> into the core script loaded on every page. The asset is generated after all
> pages have rendered (via `templates.Defer`), which keeps the index build off
> the render critical path and speeds up site builds. A site that sets a strict
> Content Security Policy must allow `connect-src 'self'`. The module declares
> this directive in its `csp` block, so sites using the Hinode CSP module pick
> it up automatically. Sites that override the `search-input.html` partial or
> the `ModalSearch` shortcode must keep the include of
> `assets/search-index.html`, which publishes the index asset.

Until the index is ready, a search interaction shows a spinner in place of the
keyboard hint and a loading message as the input's placeholder, or an
unavailable message when the index failed to load; a failed load is retried on
the next interaction. The index is built in short slices that yield to the
browser, so the page keeps responding to input while a large index loads. Sites
that override the `search-input.html` partial or the `ModalSearch` shortcode
should include `assets/search-status.html` directly after the search input to
get the loading indicator; without it, search works as before but shows no
progress.

### Native search engine (experimental)

Hugo v0.172.0 introduced a native search engine: Hugo builds a chunked inverted
index of the site and publishes a small client script that queries it in the
browser, fetching only the index chunks a query needs. Set `engine = "hugo"` to
let the module's search input and modal query that index instead of FlexSearch.
The engine needs both of the following; when either is missing, the module falls
back to FlexSearch and logs a warning (id `warn-flexsearch-engine`):

- Hugo v0.172.0 or later;
- native search enabled in the site configuration, which the module does not do
  on the site's behalf:

  ```toml
  [search]
    enable = true

  [params.modules.flexsearch]
    engine = "hugo"
  ```

Hugo marks native search as experimental, so its configuration and index format
may change in a later Hugo release. With the `hugo` engine in effect:

- Hugo's `[search]` configuration controls what is indexed (`fields`,
  `fragments`, `includes`, `excludes`, `facets`); the FlexSearch settings
  `canonifyURLs`, `frontmatter`, `filter` and `summaryOnly` do not apply.
  `lazyLoad` still decides when the client loads.
- Hugo indexes pages, sections and the home page by default, and it does not
  read `searchExclude` or a page's robots directive. Exclude pages with
  `[[search.excludes]]` path matchers instead.
- The module publishes no `js/flexsearch-index.<lang>.json`, which skips the
  walk over every page's content during the build.
- The suggestions show one result per page. With `fragments = true`, a result
  links to the heading that best matches the query.
- The FlexSearch library is omitted from the script bundle too. Fallback builds
  retain both the library and its index.
- A strict Content Security Policy needs `script-src 'self'` and
  `connect-src 'self'`, since the client is imported from, and fetches the index
  from, the site's own origin.

#### Exact matches on a facet

Hugo's client splits a query into words and ranks the pages that contain them,
so a query for an identifier such as `CAP-03` becomes the words `cap` and `03`.
A page whose identifier is `CAP-02-03` holds both words too and can rank above
the page whose identifier is `CAP-03`. To list that page first, index the
identifier as a facet and name the facet in `exactFacet`:

```toml
[search]
  enable = true
  facets = ["id"]

[params.modules.flexsearch]
  engine = "hugo"
  exactFacet = "id"
```

A query that equals a value of the facet, ignoring letter case and extra space,
then lists the pages carrying that value first, linked to the page itself; the
ranked results follow. Any other query is ranked as before. The facet's values
are part of the search index, so name a facet that holds a short value per page.

`exactFacet` also takes a list of facets, which can pin a page to a keyword. Give
the page a list parameter, index it as a facet as well, and list it after the
identifier:

```toml
[search]
  facets = ["id", "search_pins"]

[params.modules.flexsearch]
  exactFacet = ["id", "search_pins"]
```

```yaml
---
title: Data Masking
id: CAP-10-05
search_pins: ["masking", "pii masking"]
---
```

A query of `masking` or `PII masking` then lists that page first, but `mask` or
`masking rules` do not: the whole query must equal the keyword. Pages matching
an earlier facet come first, and each page appears once. Pages that share a
value are listed in index order rather than by relevance, so keep a keyword on
one page.

In addition, the module recognizes the following site parameters (see the section `params.navigation` in `config.toml`):.

| Setting          | Default | Description |
|------------------|---------|-------------|
| `search.enabled` | false   | If set, enables search in the site's main navigation. |
| `search.modal`   | false   | If set, uses a modal form for search queries. Defaults to an embedded input field. |

The icon used by modal search is read from the central `[icons]` section in `params.toml`:

| Setting         | Default                | Description |
|-----------------|------------------------|-------------|
| `icons.search`  | `fas magnifying-glass` | Defines the icon used in the site's main navigation. Only applicable to `modal` search. |

> [!NOTE]
> The legacy `navigation.search.icon` parameter was deprecated in v3.3.0 in favour of `icons.search`. It still works but emits a deprecation warning; migrate any existing configuration to the `[icons]` section.

<!-- MARKDOWN LINKS -->
[conventionalcommits]: https://www.conventionalcommits.org
[flexsearch]: https://github.com/nextapps-de/flexsearch
[hugo]: https://gohugo.io
[hinode_docs]: https://gethinode.com
[repository]: https://github.com/gethinode/hinode.git
[repository_template]: https://github.com/gethinode/template.git
[semantic-release]: https://semantic-release.gitbook.io/
