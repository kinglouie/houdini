import type {
	GraphQLObject,
	GraphQLVariables,
	PageInfo,
	QueryArtifact,
	QueryResult,
	SendParams,
} from 'houdini/runtime'
import { countPage, cursorHandlers, extractPageInfo, offsetHandlers } from 'houdini/runtime'
import { createSubscriber } from 'svelte/reactivity'

/**
 * Loads more pages of a list marked with `@paginate`. It lives next to the data, not on
 * it, so its fields can't collide with the fields of the document.
 */
export type Page = {
	/** loads the next page, or the next `count` items */
	next(count?: number): Promise<void>
	/** loads the previous page, or the previous `count` items. cursor lists only */
	previous(count?: number): Promise<void>
	/** true if there is a next page to load */
	readonly hasNext: boolean
	/** true if there is a previous page to load. always false for offset lists */
	readonly hasPrevious: boolean
	/** the page info of a cursor list */
	readonly pageInfo: PageInfo
	/** true while a page is loading */
	readonly loading: boolean
	/** the error of the last page that failed to load */
	readonly error: unknown
}

export type PageSource<_Data extends GraphQLObject, _Input> = {
	// the query that loads the pages: the document itself, or the pagination query of a fragment
	artifact: QueryArtifact
	// the current data and variables of the list's owner. reading them may be reactive
	getState: () => _Data | null
	getVariables: () => _Input
	// true while a fragment's parent renders its @loading state
	getLoading?: () => boolean
	// the list's data inside the result of the pagination query
	unwrap?: (data: GraphQLObject | null) => _Data | null
	// adds what the request needs (session, fetch) to the send parameters
	context: () => Promise<Pick<SendParams, 'session' | 'fetch'>>
	// sends a query that replaces the current data (single page mode, refresh)
	replace: (params: SendParams) => Promise<QueryResult<_Data, _Input>>
	// sends a query whose result the cache merges into the list (infinite mode)
	merge: (params: SendParams, updates: string[]) => Promise<QueryResult<_Data, _Input>>
}

/** The handlers of a page, for the owner of the list. */
export type PageController<_Data extends GraphQLObject, _Input> = {
	page: Page
	// sends the query again with as many items as are loaded now
	refresh: (params: SendParams) => Promise<QueryResult<_Data, _Input>>
}

export function createPage<
	_Data extends GraphQLObject,
	_Input extends GraphQLVariables | null | undefined,
>(source: PageSource<_Data, _Input>): PageController<_Data, _Input> {
	const { artifact } = source
	const refetch = artifact.refetch!
	const unwrap = source.unwrap ?? ((data) => data as _Data | null)

	let loading = false
	let error: unknown
	let notify = () => {}
	const subscribe = createSubscriber((update) => {
		notify = update
		return () => {
			notify = () => {}
		}
	})

	// offset lists have no page info. a page with fewer items than asked for is the last one
	let exhausted = false
	if (refetch.method === 'offset') {
		const count = countPage(refetch.path, source.getState())
		exhausted = refetch.pageSize > 0 && count < refetch.pageSize
	}

	const getSession = async () => (await source.context()).session ?? ({} as App.Session)

	// the handlers pass fetch and metadata even when they are undefined, which would
	// hide the request's own fetch
	const withContext = async (params: SendParams = {}): Promise<SendParams> => ({
		...(await source.context()),
		...Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined)),
	})

	// how many items the last page had. the cache answers a merged page with the whole
	// list, so count what it added
	let lastPageSize: number | null = null
	const merge = async (params: SendParams, updates: string[]) => {
		const before = countPage(refetch.path, source.getState())
		const result = await source.merge(await withContext(params), updates)
		const after = countPage(refetch.path, unwrap(result.data as GraphQLObject | null))
		lastPageSize = after - before
		return result
	}
	const replace = async (params?: SendParams) => {
		const result = await source.replace(await withContext(params))
		lastPageSize = countPage(refetch.path, unwrap(result.data as GraphQLObject | null))
		return result
	}

	const handlers =
		refetch.method === 'cursor'
			? cursorHandlers<_Data, _Input>({
					artifact,
					getState: source.getState,
					getVariables: source.getVariables as () => NonNullable<_Input>,
					getLoading: source.getLoading,
					getSession,
					fetch: replace,
					fetchUpdate: merge,
				})
			: offsetHandlers<_Data, _Input>({
					artifact,
					storeName: artifact.name,
					getState: source.getState,
					getVariables: source.getVariables,
					getLoading: source.getLoading,
					getSession,
					fetch: replace,
					fetchUpdate: (params) => merge(params, ['append']),
				})

	// runs one page request and tracks its state
	const load = async (run: () => Promise<unknown>, requested: number) => {
		loading = true
		error = undefined
		notify()
		lastPageSize = null
		try {
			await run()
			if (refetch.method === 'offset' && lastPageSize !== null) {
				exhausted = lastPageSize < requested
			}
		} catch (e) {
			// a newer request aborted this one
			if ((e as Error)?.name !== 'AbortError') {
				error = e
				throw e
			}
		} finally {
			loading = false
			notify()
		}
	}

	const page: Page = {
		next(count) {
			const requested = count ?? refetch.pageSize
			if (refetch.method === 'cursor') {
				return load(
					() =>
						(handlers as ReturnType<typeof cursorHandlers>).loadNextPage({
							first: count,
						}),
					requested
				)
			}
			return load(
				() =>
					(handlers as ReturnType<typeof offsetHandlers>).loadNextPage({ limit: count }),
				requested
			)
		},
		previous(count) {
			if (refetch.method !== 'cursor') {
				throw new Error(`${artifact.name} is an offset list and can't load previous pages.`)
			}
			return load(
				() =>
					(handlers as ReturnType<typeof cursorHandlers>).loadPreviousPage({
						last: count,
					}),
				count ?? refetch.pageSize
			)
		},
		get hasNext() {
			subscribe()
			if (refetch.method === 'offset') {
				// read the state so a reactive reader follows changes of the list
				source.getState()
				return !exhausted
			}
			return extractPageInfo(source.getState(), refetch.path).hasNextPage
		},
		get hasPrevious() {
			subscribe()
			if (refetch.method === 'offset') {
				return false
			}
			return extractPageInfo(source.getState(), refetch.path).hasPreviousPage
		},
		get pageInfo() {
			return extractPageInfo(source.getState(), refetch.path)
		},
		get loading() {
			subscribe()
			return loading
		},
		get error() {
			subscribe()
			return error
		},
	}

	return {
		page,
		refresh: (params) => handlers.fetch(params as Parameters<typeof handlers.fetch>[0]),
	}
}
