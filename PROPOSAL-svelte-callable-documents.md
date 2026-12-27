# houdini-svelte: callable documents for async Svelte

Status: working prototype on the branch `feat/async-svelte-resources`. It is opt-in and changes nothing for projects that keep the stores.

## Summary

With Svelte's async mode (`await` in components and markup) and SvelteKit's remote functions, data is loaded where it is used, not in a load function. Stores, `load_X` functions and the blocking logic no longer fit that model.

With the plugin option `api: 'documents'`, every query, fragment, mutation and subscription becomes a callable document under its operation name:

```svelte
<script lang="ts">
  import { graphql, UserProfile } from '$houdini'

  let { id } = $props()
  const profile = $derived(UserProfile({ id }))

  const RenameUser = graphql(`
    mutation RenameUser($id: ID!, $name: String!) {
      updateUser(id: $id, name: $name) { id name }
    }
  `)
</script>

<h1>{(await profile).user.name}</h1>
<button disabled={RenameUser.pending > 0} onclick={() => RenameUser({ id, name: 'Bruce' })}>
  rename
</button>
```

The design follows Kit's remote functions: a call returns an awaitable, reactive resource, the same arguments return the same instance, and a mutation is a command that runs at once. Houdini's normalized cache, fragment masking, `@list` and `@paginate` keep working underneath.

## Enabling it

```js
// houdini.config.js
export default {
  plugins: {
    'houdini-svelte': { api: 'documents' }, // default: 'stores'
  },
}
```

```js
// svelte.config.js
export default {
  compilerOptions: { experimental: { async: true } },
  kit: {
    // renders a boundary's `failed` snippet during SSR instead of the error page
    experimental: { handleRenderingErrors: true },
  },
}
```

It was built and tested with Svelte 5.56 and SvelteKit 2.63. The runtime needs `hydratable` and `createSubscriber` from Svelte and `getRequestEvent` from Kit.

## API

### Queries

```ts
const q = UserProfile({ id }, { policy, metadata, event })

await q          // the data; throws into the nearest boundary if there is no data
q.current        // the data, or undefined before the first result
q.errors         // GraphQL errors of the latest result (not thrown when there is data)
q.loading        // true until the first result and during a refresh
q.error          // the error, if the request failed
q.ready          // true once a first result arrived
q.refresh()      // sends the query again with NetworkOnly
```

- Variables are optional, required or absent according to the operation, and the types check them.
- In the browser, the same variables, policy and metadata return the same resource while something reads it. So `{(await UserProfile({ id })).user.name}` inside `{#each}` sends one request per id.
- The resource follows the cache while something reads it in a reactive context. Reading `then` subscribes too, so an `await` in markup re-runs when the cache changes.
- `await` returns the whole response (`(await q).user`), not the root field.

### Fragments

```svelte
<script lang="ts">
  import { UserAvatar } from '$houdini'
  let { user }: { user: UserAvatar.Ref } = $props()
  const avatar = $derived(UserAvatar(user))
</script>

<img src={avatar.url} alt={avatar.name} />
```

- A fragment reads from the cache and loads nothing, so the call is synchronous. It returns the masked data as a reactive object, with no `await`.
- A `null` reference returns `null`, and a list of references returns a list (needed for `@plural`).
- The object follows the record in the cache on its own, even if the parent does not render again.

### Mutations

```ts
const data = await RenameUser({ id, name }, { optimistic, metadata, event, signal })
RenameUser.pending   // number of running calls, reactive
```

The call sends the mutation at once and returns a promise of the data. It throws if there is no data and there are errors.

### Subscriptions

```svelte
<script lang="ts">
  const updates = $derived(UserUpdates({ id }))
</script>

<p>{(await updates)?.userUpdate.name ?? 'no event yet'}</p>
<p>{updates.listening}</p>
```

```ts
for await (const event of UserUpdates({ id })) { … }
```

- The connection stays open while something reads the resource or iterates over it, and closes when nothing does. The same variables share one connection.
- `await` resolves to the latest event or `null`; see the gotchas for why. `current`, `errors`, `error` and `listening` are available as well.

### Pagination

```svelte
<script lang="ts">
  const feed = Feed()                              // a query with @paginate
  const friends = $derived(UserFriends(user))      // a fragment with @paginate
  const page = $derived(UserFriends.page(friends)) // the data or the reference
</script>

{#each (await feed).posts.edges as { node } (node.id)}…{/each}
<button disabled={!feed.page.hasNext || feed.page.loading} onclick={() => feed.page.next()}>
  more
</button>
```

```ts
page.next(count?)      // loads the next page
page.previous(count?)  // cursor lists only
page.hasNext
page.hasPrevious
page.pageInfo          // cursor lists
page.loading
page.error
```

- Queries get `page` as a property of the resource. Fragments get it through `X.page(data)`, so that it cannot collide with a field name.
- Loading a page does not suspend: only `page.loading` changes.
- `refresh()` on a paginated query asks for everything that is loaded so far, as the stores' `fetch()` does.
- Queries support cursor and offset lists, in Infinite and SinglePage mode. Fragments support cursor and offset lists in Infinite mode.

### Types

The generated module exports a value, a type and a namespace under one name:

```ts
UserProfile              // the callable document (value)
UserProfile              // the artifact's type (type position)
UserProfile.Data         // the result
UserProfile.Variables    // the input
UserAvatar.Ref           // what a fragment's prop expects
RenameUser.Optimistic    // the optimistic response
```

Imports like `UserProfile$result` are no longer needed.

### Outside components

The same call works in load functions, remote functions, endpoints and hooks:

```ts
// +page.server.ts, a remote function, a hook: the request comes from getRequestEvent()
export const load = async () => ({ name: (await UserProfile({ id: '1' })).user.name })

// +page.ts (universal): pass the event so Kit replays the response during hydration
export const load = async (event) => ({
  name: (await UserProfile({ id: '1' }, { event })).user.name,
})
```

A call without `await` starts the request. A component that calls the same document with the same variables later finds the running request, which helps against waterfalls.

## How it works

### Codegen (Go)

- `plugin/config/config.go`: the option `api` (`stores` | `documents`) and `UsesDocuments()`.
- `plugin/generate/documents.go`: writes `plugins/houdini-svelte/documents/<Name>.ts` for each visible document.
  - Each module calls a runtime factory: `queryDocument`, `paginatedQueryDocument`, `fragmentDocument`, `paginatedFragmentDocument` (with `<Name>_Pagination_Query`), `mutationDocument` or `subscriptionDocument`.
  - A document counts as paginated when `discovered_lists` has a `paginate` entry for it.
- The documents' `index.ts` uses explicit `export { X } from './X.js'` lines. Two `export *` that both export a name (the artifact type and the document) fail with TS2308.
- `plugin/runtime.go`:
  - The `$houdini` index re-exports the documents.
  - The `graphql()` overloads return `typeof X` for every document. Stores are still generated, so `$houdini` keeps both APIs during the migration.

### Preprocessor (`package/vite/transform/tags.ts`)

In documents mode, `graphql(\`…\`)` is replaced with `_houdini_<Name>`, imported from the document's module under that alias. The alias lets `const UserProfile = graphql(...)` and a type import of `UserProfile` sit in the same file.

The import is added by hand, not through `ensure_imports`. `ensure_imports` skips an import as soon as any import with the same local name exists, whatever its module.

### Request context (`runtime/documents/context.ts`, `package/vite/index.ts`)

- On the server, a resource needs the request's session and `fetch`. Both come from `getRequestEvent()`, or from the `event` option when one is passed.
- Kit refuses `$app/server` anywhere in the client graph, even behind a dynamic import. A Vite plugin therefore resolves `virtual:houdini-svelte/request-event` per environment: on the server it re-exports `getRequestEvent`, in the browser it is a stub that throws.
- In the browser, the context is the client session and the global `fetch`.

### Queries (`runtime/documents/query.ts`)

- **Identity:** in the browser, a map per document keyed by the variables, policy and metadata (with sorted keys). A resource leaves the map once it has no readers (counted through `createSubscriber`) and its request has settled. On the server, and when an `event` is passed, every call creates a new resource, so nothing is shared between requests.
- **SSR while rendering:** `hydratable(key, fetch)` embeds the marshaled result (`marshalSelection`) in the page.
  - A failed request embeds `null`, because errors cannot be serialized.
  - The full result for the embedded promise is kept in a `WeakMap`, so a second call with the same key in one render reuses the request.
  - Outside a render (load function, remote function, hook), `hydratable` throws. The resource then sends a plain request.
- **Hydration:** the browser reads the embedded value and writes it into the cache (marshaled data and variables). It then reads the result back with `CacheOnly`, so masking, scalars and cache subscriptions behave as for a network result. An embedded `null` falls back to the network.
- **In-flight dedupe:** in the browser, a map of requests by key. It is filled synchronously, so resources created in the same tick find each other.
- On the server, the existing cache plugin writes into a fresh cache per request (`serverSideFallback`), so the global cache stays empty.

### Fragments (`runtime/documents/fragment.ts`)

- One view per reference (`WeakMap`); the view's proxy is registered too, so `X.page(data)` finds it.
- The view reads the initial data from the cache in the browser, or from the reference on the server.
- While it is read, it observes the fragment with `setup: true` and `parentID`, as the fragment store does.
- The proxy implements `get`, `has`, `ownKeys` and `getOwnPropertyDescriptor`, so spreading and `JSON.stringify` work.

### Mutations (`runtime/documents/mutation.ts`)

Every call gets its own observer. `optimistic` goes to the observer as `stuff.optimisticResponse`. `pending` is a getter backed by `createSubscriber`.

### Pagination (`runtime/documents/pagination.ts`)

- `createPage` wraps the existing `cursorHandlers` and `offsetHandlers` from `houdini/runtime`, so the paging logic is shared with the stores and React.
- **Infinite mode:** pages go through a separate observer with `applyUpdates` and `disableSubscriptions`. The cache merges each page into the list, and the resource's or view's own observer picks up the change.
- **SinglePage mode (queries):** the resource's observer is sent with the new variables.
- A fragment's pagination query gets the record's key variables from `entityRefetchVariables`. Its result is unwrapped from the root field (`node`, `user`, …).

### Subscriptions (`runtime/documents/subscription.ts`)

- Readers and iterators register as listeners. The first listener creates an observer, subscribes to it and sends.
- When the last listener goes away (after a microtask), the observer is unsubscribed. The document store's teardown then runs the plugins' `cleanup`, which completes the subscription on the socket.

## Gotchas

- **Inline names carry no types.** `const UserProfile = graphql(...)` is only a value, so `UserProfile.Data` or `UserProfile` as a type do not work on it. Import the types from `$houdini` (`import { type UserAvatar } from '$houdini'`) and give the constant another name. Alternatively, define the document in a `.gql` file and import it from `$houdini`.
- **Document names share a namespace with the runtime.** `$houdini` exports the documents by operation name, so an operation called `graphql`, `cache` or `CachePolicy` would collide. Nothing checks this yet.
- **Universal load functions need `{ event }`.** Without it, the server side of the load uses `getRequestEvent().fetch`, which Kit does not record for replay, and the browser sends the query a second time.
- **A query that fails during SSR is retried in the browser.** The server embeds `null` and renders the `failed` snippet, but only with `handleRenderingErrors`; without it, Kit renders its error page.
- **`await` throws only when there is no data.** Partial errors arrive in `errors`. How this should interact with the client's `throwOnError` is not settled.
- **`await` on a subscription does not wait for an event.** An event might never come, and a client-side navigation to the page would hang until it did. So `await` gives the latest event or `null`, and the server always renders `null` (subscriptions only listen in the browser).
- **A resource follows the cache only while something reads it in a reactive context.** In a load function or an event handler, it is a one-off request.
- **The identity key includes the policy and the metadata.** `X(vars)` and `X(vars, { policy: 'NetworkOnly' })` are separate resources with separate requests.
- **Offset lists have no page info.** `hasNext` stays true until a page comes back with fewer items than requested, so it takes one empty request to find the end.
- **The cache answers a merged page with the whole list.** The cache plugin reads the merged list back after writing a page. To find out how many items a page added, count before and after.
- **Fragments with SinglePage pagination are not supported.** `X.page()` throws a clear error for now; the module still loads.

## Tests

- **E2E:** a new app, `e2e/kit-async` (Svelte async mode, `api: 'documents'`), with 28 Playwright tests. They cover:
  - SSR with hydration and no second request, `await` in markup and in `{#each}`, reactive variables, shared resources
  - `refresh()`, error boundaries during SSR and on navigation, session isolation between parallel requests
  - mutations with `pending` and cache updates
  - fragments that update without the parent rendering again
  - load functions (universal and server)
  - cursor and offset pagination for queries and fragments
  - subscriptions (SSR, events, closing the connection, `for await`)
- **Negative controls:** each was checked by breaking the feature on purpose and seeing the test fail:
  - hydration reuse
  - in-flight dedupe
  - the fragment's own subscription
  - cache merging for fragment pages
  - closing the subscription
- **Go:** table tests for the generated modules (`plugin/generate/documents_test.go`) and for the `graphql()` overloads and the index (`plugin/runtime_test.go`).
- **Regression:** `e2e/kit` with stores still passes all 101 tests.

## TODO

- **Missing features:**
  - SinglePage pagination for fragments.
  - Refetch for `@refetchable` fragments.
  - `set` and `withOverride` on queries.
  - `withOverride` and Kit's `form` on mutations (progressive enhancement).
- **Validation:** a validator rule that rejects document names that collide with runtime exports.
- **Docs and changeset:** pages under `/docs` and a changeset.
- **Upstream fix:** `ensure_imports` should compare module and alias, not only the local name. That is a separate bug fix.
- **Unit tests:** for the runtime (identity, release, offset `hasNext`), next to the e2e tests.
- **Major version:**
  - Make `documents` the default.
  - Move the stores to a legacy entry point for one version.
  - Drop `load_X`, `+page.gql`, `_houdini_load` and the blocking options.

## Open questions

- **Packaging:** a new major version of houdini-svelte, or a separate package next to it?
- **Naming:** keep `PascalCase` exports (`UserProfile({ id })`) like the operation names, or switch to `camelCase` like Kit's remote functions?
- **Unwrapping:** should `await` unwrap a single root field? That would be more convenient, but inconsistent for operations with several root fields.
- **`throwOnError`:** throw on every error, or only when there is no data?
- **Session:** with `getRequestEvent`, the session could simply come from `event.locals`, and `setSession` and `App.Session` could get simpler.
