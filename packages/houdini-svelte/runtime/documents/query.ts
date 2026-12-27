import type {
	CachePolicies,
	GraphQLObject,
	GraphQLVariables,
	QueryArtifact,
	QueryResult,
} from 'houdini/runtime'
import { CachePolicy, marshalInputs, marshalSelection } from 'houdini/runtime'
import type { DocumentStore } from 'houdini/runtime/client'
import { hydratable } from 'svelte'
import { createSubscriber } from 'svelte/reactivity'
import { getCache } from '$houdini/runtime'
import { getCurrentConfig } from '$houdini/runtime/config'

import { isBrowser } from '../adapter.js'
import { initClient } from '../client.js'
import { type DocumentEvent, requestContext, stableStringify } from './context.js'
import { createPage, type Page, type PageController } from './pagination.js'

export type QueryOptions = {
	policy?: CachePolicies
	metadata?: App.Metadata
	/**
	 * The event of a load function, form action or endpoint. In a universal load
	 * function it lets SvelteKit replay the request during hydration.
	 */
	event?: DocumentEvent
}

// the arguments of a query: no variables, optional ones or required ones
export type QueryArgs<_Input> = [_Input] extends [null | undefined]
	? [variables?: null, options?: QueryOptions]
	: {} extends _Input
		? [variables?: _Input | null, options?: QueryOptions]
		: [variables: _Input, options?: QueryOptions]

/** A query document: call it with variables to get the matching query resource. */
export type QueryDocument<
	_Data extends GraphQLObject,
	_Input extends GraphQLVariables | null | undefined,
	_Resource = QueryResource<_Data, _Input>,
> = ((...args: QueryArgs<_Input>) => _Resource) & {
	readonly artifact: QueryArtifact
	readonly kind: 'HoudiniQuery'
}

/** The resource of a query with a list marked with `@paginate`. */
export type PaginatedQueryResource<
	_Data extends GraphQLObject,
	_Input extends GraphQLVariables | null | undefined,
> = QueryResource<_Data, _Input> & {
	/** loads more pages of the list */
	readonly page: Page
}

/** A query document whose resources can load more pages. */
export type PaginatedQueryDocument<
	_Data extends GraphQLObject,
	_Input extends GraphQLVariables | null | undefined,
> = QueryDocument<_Data, _Input, PaginatedQueryResource<_Data, _Input>>

// what the server hands to the browser for each query it rendered. the data is
// marshaled so custom scalars survive serialization the same way they cross the network
type HydratedQuery = {
	data: GraphQLObject | null
	errors: QueryResult<any, any>['errors']
}

const notHydrated = Symbol('houdini.notHydrated')

// on the server, the full result of a request keyed by the promise that Svelte embeds
// in the page. a second query with the same key in one render gets the same promise
// back from `hydratable` and reuses the result instead of sending the query again
const serverResults = new WeakMap<Promise<HydratedQuery | null>, Promise<QueryResult<any, any>>>()

// in the browser, the requests that are in flight by key. a second resource for the same
// query waits for the first one and then reads the result from the cache
const inflight = new Map<string, Promise<unknown>>()

/**
 * Turns a query artifact into a callable document. Calling it with the same variables
 * gives back the same resource while it is in use, so it can be called wherever the
 * data is needed: in a component, in markup, in a load function.
 */
export function queryDocument<
	_Data extends GraphQLObject,
	_Input extends GraphQLVariables | null | undefined,
>(artifact: QueryArtifact): QueryDocument<_Data, _Input> {
	// the resources that are in use, by variables and options. browser only: on the
	// server every request renders with its own resources
	const resources = new Map<string, QueryResource<_Data, _Input>>()

	const document = (...[variables, options = {}]: QueryArgs<_Input>) => {
		// an explicit event belongs to a single load function, don't share the resource
		if (!isBrowser || options.event) {
			return new QueryResource<_Data, _Input>(artifact, variables ?? null, options)
		}

		const key = stableStringify([variables, options.policy, options.metadata])
		const existing = resources.get(key)
		if (existing) {
			return existing
		}

		const resource = new QueryResource<_Data, _Input>(
			artifact,
			variables ?? null,
			options,
			// forget the resource once nothing reads it and its request is done
			() => {
				if (resources.get(key) === resource) {
					resources.delete(key)
				}
			}
		)
		resources.set(key, resource)
		return resource
	}

	return Object.assign(document, {
		artifact,
		kind: 'HoudiniQuery' as const,
	})
}

/**
 * Turns the artifact of a query with `@paginate` into a callable document. Its
 * resources have a `page` to load more of the list.
 */
export function paginatedQueryDocument<
	_Data extends GraphQLObject,
	_Input extends GraphQLVariables | null | undefined,
>(artifact: QueryArtifact): PaginatedQueryDocument<_Data, _Input> {
	return queryDocument<_Data, _Input>(artifact) as PaginatedQueryDocument<_Data, _Input>
}

export class QueryResource<
	_Data extends GraphQLObject,
	_Input extends GraphQLVariables | null | undefined,
> {
	readonly artifact: QueryArtifact
	readonly variables: _Input

	#options: QueryOptions
	#observer: DocumentStore<_Data, _Input> | null = null

	// the variables of the latest request. they differ from `variables` once a
	// single page list has moved to another page
	#variables: _Input
	#page: PageController<_Data, _Input> | null = null

	// the latest values, read through the reactive getters below
	#result: QueryResult<_Data, _Input> | null = null
	#error: unknown = undefined
	#loading = true

	// what an `await` on the resource resolves to. it is replaced whenever a new value
	// arrives so that an `await` in a template picks up cache updates
	#promise: Promise<_Data>

	#subscribe: () => void
	#notify: () => void = () => {}

	// how many reactive readers the resource has, and what to do when it has none left
	#readers = 0
	#settled = false
	#release: (() => void) | undefined

	constructor(
		artifact: QueryArtifact,
		variables: _Input | null,
		options: QueryOptions,
		release?: () => void
	) {
		this.artifact = artifact
		this.#options = options
		this.#release = release
		this.variables = {
			...artifact.input?.defaults,
			...variables,
		} as _Input
		this.#variables = this.variables

		// listen to the cache while somebody reads the resource in a reactive context
		this.#subscribe = createSubscriber((update) => {
			this.#notify = update
			this.#readers++

			let unsubscribe: (() => void) | null = null
			let stopped = false
			this.#promise
				.catch(() => {})
				.then(() => {
					if (stopped || !this.#observer) {
						return
					}
					unsubscribe = this.#observer.subscribe((value) => this.#set(value))
				})

			return () => {
				stopped = true
				unsubscribe?.()
				this.#notify = () => {}
				this.#readers--
				this.#releaseIfUnused()
			}
		})

		this.#promise = this.#load()
		// an unawaited resource must not surface an unhandled rejection
		this.#promise
			.catch(() => {})
			.finally(() => {
				this.#settled = true
				this.#releaseIfUnused()
			})
	}

	/** the data of the latest result, or `undefined` before the first one */
	get current(): _Data | undefined {
		this.#subscribe()
		return this.#result?.data ?? undefined
	}

	/** GraphQL errors that came with the latest result */
	get errors(): QueryResult<_Data, _Input>['errors'] {
		this.#subscribe()
		return this.#result?.errors ?? null
	}

	/** true until the first result and while a refresh runs */
	get loading(): boolean {
		this.#subscribe()
		return this.#loading
	}

	/** set when the request failed */
	get error(): unknown {
		this.#subscribe()
		return this.#error
	}

	/** true once a first result has arrived */
	get ready(): boolean {
		this.#subscribe()
		return this.#result !== null
	}

	// `await resource` resolves to the data. reading `then` subscribes, so an `await`
	// in a template runs again when the cache changes the value
	// biome-ignore lint/suspicious/noThenProperty: thenable required for await support
	get then(): Promise<_Data>['then'] {
		this.#subscribe()
		const promise = this.#promise
		return promise.then.bind(promise) as Promise<_Data>['then']
	}

	get catch(): Promise<_Data>['catch'] {
		const promise = this.#promise
		return promise.catch.bind(promise) as Promise<_Data>['catch']
	}

	get finally(): Promise<_Data>['finally'] {
		const promise = this.#promise
		return promise.finally.bind(promise) as Promise<_Data>['finally']
	}

	/**
	 * loads more pages of a list marked with `@paginate`. undefined for queries without one
	 */
	get page(): Page | undefined {
		if (!this.artifact.refetch?.paginated) {
			return undefined
		}
		this.#page ??= this.#createPage()
		return this.#page.page
	}

	/** sends the query again, bypassing the cache */
	async refresh(): Promise<void> {
		this.#loading = true
		this.#notify()

		try {
			// a paginated list asks for everything that is loaded so far
			if (this.artifact.refetch?.paginated) {
				this.#page ??= this.#createPage()
				this.#set(await this.#page.refresh({ policy: CachePolicy.NetworkOnly }))
			} else {
				this.#set(await this.#send(CachePolicy.NetworkOnly))
			}
		} catch (error) {
			this.#fail(error)
		}
	}

	#createPage(): PageController<_Data, _Input> {
		// pages of an infinite list go through their own observer. the cache merges them
		// into the list, and the resource's observer picks up the change
		let pagination: Promise<DocumentStore<_Data, _Input>> | null = null

		return createPage<_Data, _Input>({
			artifact: this.artifact,
			getState: () => {
				this.#subscribe()
				return this.#result?.data ?? null
			},
			getVariables: () => this.#variables,
			context: () => requestContext(this.#options.event),
			replace: async (params) => {
				const observer = await this.#ensureObserver()
				this.#variables = { ...this.#variables, ...params.variables } as _Input
				const result = await observer.send({
					metadata: this.#options.metadata,
					...params,
					variables: this.#variables,
				})
				this.#set(result)
				return result
			},
			merge: async (params, updates) => {
				pagination ??= initClient().then((client) =>
					client.observe<_Data, _Input>({ artifact: this.artifact })
				)
				return (await pagination).send({
					metadata: this.#options.metadata,
					...params,
					cacheParams: {
						applyUpdates: updates,
						disableSubscriptions: true,
					},
				})
			},
		})
	}

	#releaseIfUnused() {
		// wait a tick: a reader that goes away is often replaced right away
		queueMicrotask(() => {
			if (this.#readers === 0 && this.#settled) {
				this.#release?.()
			}
		})
	}

	#policy(): CachePolicies {
		return this.#options.policy ?? this.artifact.policy ?? CachePolicy.CacheOrNetwork
	}

	async #load(): Promise<_Data> {
		// a load function, action or endpoint: SvelteKit takes care of hydration
		if (this.#options.event) {
			return this.#settle(await this.#send(this.#policy()))
		}

		// the key that ties the server's result to the matching query in the browser
		const key = `houdini:${this.artifact.name}:${stableStringify(this.variables)}`

		if (!isBrowser) {
			// while a component renders, the server sends the query and Svelte embeds the
			// result in the page. calls with the same key in one render share the request
			let embedded: Promise<HydratedQuery | null>
			try {
				embedded = hydratable(key, () => this.#fetchForHydration())
			} catch {
				// not rendering (a server load function, a remote function, a hook):
				// there is nothing to embed
				return this.#settle(await this.#send(this.#policy()))
			}
			return this.#settle(await serverResults.get(embedded)!)
		}

		// in the browser, a page that is hydrating already carries the server's result
		const hydrated = hydratable<
			HydratedQuery | null | typeof notHydrated | Promise<HydratedQuery | null>
		>(key, () => notHydrated)
		if (hydrated !== notHydrated) {
			const value = await hydrated
			// null means the query failed on the server, so the browser tries again
			if (value) {
				return this.#settle(await this.#hydrate(value))
			}
		}

		const policy = this.#policy()
		const usesCache = policy !== CachePolicy.NetworkOnly && policy !== CachePolicy.NoCache

		// another resource is already sending this query: wait for it, then read the cache.
		// everything up to here runs synchronously, so resources created in the same
		// tick find each other
		const pending = usesCache ? inflight.get(key) : undefined
		const request = pending
			? pending.catch(() => {}).then(() => this.#send(policy))
			: this.#send(policy)

		if (usesCache && !pending) {
			inflight.set(key, request)
			request
				.catch(() => {})
				.finally(() => {
					if (inflight.get(key) === request) {
						inflight.delete(key)
					}
				})
		}

		return this.#settle(await request)
	}

	async #send(policy: CachePolicies): Promise<QueryResult<_Data, _Input>> {
		const observer = await this.#ensureObserver()
		return observer.send({
			...(await requestContext(this.#options.event)),
			variables: this.#variables,
			metadata: this.#options.metadata,
			policy,
		})
	}

	// runs on the server: send the query for the current request and turn the
	// result into something that can be embedded in the page
	#fetchForHydration(): Promise<HydratedQuery | null> {
		const result = this.#send(CachePolicy.NetworkOnly)

		// a failed request embeds null: errors can't be serialized, and the browser
		// sends the query again instead
		const embedded = result.then(
			(result) => ({
				data:
					(marshalSelection({
						selection: this.artifact.selection,
						data: result.data,
					}) as GraphQLObject | null) ?? null,
				errors: result.errors,
			}),
			() => null
		)

		serverResults.set(embedded, result)
		return embedded
	}

	// writes the server's result into the cache and reads it back through the pipeline,
	// so masking, scalars and cache subscriptions behave as if it came from the network
	async #hydrate(hydrated: HydratedQuery): Promise<QueryResult<_Data, _Input>> {
		if (hydrated.data === null) {
			return {
				data: null,
				errors: hydrated.errors,
				fetching: false,
				partial: false,
				stale: false,
				source: null,
				variables: this.variables,
			}
		}

		getCache().write({
			selection: this.artifact.selection,
			data: hydrated.data,
			variables:
				(marshalInputs({
					artifact: this.artifact,
					input: this.variables,
					config: getCurrentConfig(),
				}) as {}) ?? {},
		})

		const result = await this.#send(CachePolicy.CacheOnly)
		return { ...result, errors: hydrated.errors }
	}

	#settle(result: QueryResult<_Data, _Input>): _Data {
		this.#set(result)

		if (result.data === null && result.errors?.length) {
			const error = new Error(result.errors.map((error) => error.message).join('. '))
			this.#fail(error)
			throw error
		}

		return result.data as _Data
	}

	#set(result: QueryResult<_Data, _Input>) {
		this.#result = result
		this.#error = undefined
		this.#loading = result.fetching
		if (result.data !== null) {
			this.#promise = Promise.resolve(result.data)
		}
		this.#notify()
	}

	#fail(error: unknown) {
		this.#error = error
		this.#loading = false
		this.#promise = Promise.reject(error)
		this.#promise.catch(() => {})
		this.#notify()
	}

	async #ensureObserver(): Promise<DocumentStore<_Data, _Input>> {
		if (!this.#observer) {
			const client = await initClient()
			this.#observer = client.observe<_Data, _Input>({
				artifact: this.artifact,
				initialVariables: this.variables,
			})
		}
		return this.#observer
	}
}
