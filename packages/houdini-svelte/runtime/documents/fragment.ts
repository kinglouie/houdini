import type {
	FragmentArtifact,
	GraphQLObject,
	GraphQLVariables,
	QueryArtifact,
} from 'houdini/runtime'
import { entityRefetchVariables, fragmentKey } from 'houdini/runtime'
import type { DocumentStore } from 'houdini/runtime/client'
import { createSubscriber } from 'svelte/reactivity'
import cache from '$houdini/runtime/cache'
import { getCurrentConfig } from '$houdini/runtime/config'

import { isBrowser } from '../adapter.js'
import { initClient } from '../client.js'
import { requestContext } from './context.js'
import { createPage, type Page, type PageController } from './pagination.js'

/**
 * A fragment document: call it with a reference to get the fragment's data. The
 * data is a reactive object that follows the cache, so it needs no `await`.
 */
export type FragmentDocument<_Data extends GraphQLObject, _Ref> = {
	(ref: _Ref): _Data
	(ref: _Ref | null | undefined): _Data | null
	(refs: ReadonlyArray<_Ref>): _Data[]
	(refs: ReadonlyArray<_Ref> | null | undefined): _Data[] | null
	readonly artifact: FragmentArtifact
	readonly kind: 'HoudiniFragment'
}

/** A fragment document with a list marked with `@paginate`. */
export type PaginatedFragmentDocument<_Data extends GraphQLObject, _Ref> = FragmentDocument<
	_Data,
	_Ref
> & {
	/**
	 * loads more pages of the fragment's list. Pass the data the document returned,
	 * or the reference itself.
	 */
	page(data: _Data | _Ref): Page
}

export function fragmentDocument<_Data extends GraphQLObject, _Ref>(
	artifact: FragmentArtifact
): FragmentDocument<_Data, _Ref> {
	return createFragmentDocument<_Data, _Ref>(artifact, null)
}

/**
 * Turns the artifact of a fragment with `@paginate` into a callable document. Its
 * `page()` loads more of the list through the fragment's pagination query.
 */
export function paginatedFragmentDocument<
	_Data extends GraphQLObject,
	_Ref,
	_Input extends GraphQLVariables = GraphQLVariables,
>(
	artifact: FragmentArtifact,
	paginationArtifact: QueryArtifact
): PaginatedFragmentDocument<_Data, _Ref> {
	return createFragmentDocument<_Data, _Ref, _Input>(
		artifact,
		paginationArtifact
	) as PaginatedFragmentDocument<_Data, _Ref>
}

function createFragmentDocument<
	_Data extends GraphQLObject,
	_Ref,
	_Input extends GraphQLVariables = GraphQLVariables,
>(artifact: FragmentArtifact, paginationArtifact: QueryArtifact | null) {
	// one view per reference, so calling the document again with the same reference
	// (as `$derived` does) gives back the same object. a view is also found by its data
	const views = new WeakMap<object, FragmentView<_Data, _Input>>()

	const view = (ref: object): FragmentView<_Data, _Input> => {
		let existing = views.get(ref)
		if (!existing) {
			existing = new FragmentView<_Data, _Input>(artifact, ref, paginationArtifact)
			views.set(ref, existing)
			views.set(existing.proxy, existing)
		}
		return existing
	}
	const one = (ref: object): _Data => view(ref).proxy

	const document = (ref: object | ReadonlyArray<object> | null | undefined) => {
		if (ref === null || ref === undefined) {
			return null
		}
		if (Array.isArray(ref)) {
			return ref.map(one)
		}
		if (artifact.plural) {
			throw new Error(
				`fragment "${artifact.name}" is @plural and needs a list of references.`
			)
		}
		return one(ref as object)
	}

	const page = (data: object) => {
		if (!paginationArtifact) {
			throw new Error(`fragment "${artifact.name}" has no list marked with @paginate.`)
		}
		if (paginationArtifact.refetch?.mode === 'SinglePage') {
			throw new Error(
				`fragment "${artifact.name}" uses SinglePage pagination, which callable documents don't support yet.`
			)
		}
		return view(data).page
	}

	return Object.assign(document, {
		artifact,
		kind: 'HoudiniFragment' as const,
		...(paginationArtifact ? { page } : {}),
	}) as FragmentDocument<_Data, _Ref>
}

// the data of one fragment reference, kept in sync with the cache while it is read
class FragmentView<_Data extends GraphQLObject, _Input extends GraphQLVariables> {
	#data: _Data | null
	#subscribe: () => void
	#pagination: QueryArtifact | null
	#page: PageController<_Data, _Input> | null = null
	#variables: _Input
	#loading: boolean

	readonly proxy: _Data

	constructor(artifact: FragmentArtifact, ref: object, pagination: QueryArtifact | null) {
		const { variables, parent } =
			(ref as any)[fragmentKey]?.values?.[artifact.name] ?? ({} as Record<string, any>)
		const { loading } = (ref as any)[fragmentKey] ?? {}
		this.#pagination = pagination
		this.#variables = (variables ?? {}) as _Input
		this.#loading = Boolean(loading)

		if (!loading && fragmentKey in ref && (!variables || !parent) && isBrowser) {
			console.warn(
				`! Parent does not contain the information for this fragment. Something is wrong.
Please ensure that you have passed a record that has ${artifact.name} mixed into it.`
			)
		}

		// on the server the reference holds the data. in the browser, read it from the
		// cache so masking applies
		this.#data = ref as _Data
		if (loading || (parent && isBrowser)) {
			this.#data = cache.read({
				selection: artifact.selection,
				parent,
				variables,
				loading,
			}).data as _Data
		}

		// follow the record in the cache while somebody reads the data
		this.#subscribe = createSubscriber((update) => {
			let unsubscribe: (() => void) | null = null
			let stopped = false

			initClient().then((client) => {
				if (stopped) {
					return
				}
				const observer = client.observe<_Data, any>({
					artifact,
					initialValue: this.#data,
				})
				unsubscribe = observer.subscribe((value) => {
					if (value.data && value.data !== this.#data) {
						this.#data = value.data
						update()
					}
				})
				if (!loading && parent) {
					observer.send({ variables, setup: true, stuff: { parentID: parent } })
				}
			})

			return () => {
				stopped = true
				unsubscribe?.()
			}
		})

		const read = () => (this.#read() ?? {}) as Record<PropertyKey, unknown>

		// the proxy reads through to the latest data, so `view.field` in a template
		// updates when the record changes
		this.proxy = new Proxy({} as _Data, {
			get: (_, key) => read()[key],
			has: (_, key) => key in read(),
			ownKeys: () => Reflect.ownKeys(read()),
			getOwnPropertyDescriptor: (_, key) => {
				const descriptor = Reflect.getOwnPropertyDescriptor(read(), key)
				return descriptor && { ...descriptor, configurable: true }
			},
		})
	}

	#read(): _Data | null {
		this.#subscribe()
		return this.#data
	}

	get page(): Page {
		this.#page ??= this.#createPage(this.#pagination!)
		return this.#page.page
	}

	#createPage(artifact: QueryArtifact): PageController<_Data, _Input> {
		let observer: Promise<DocumentStore<_Data, _Input>> | null = null
		const send = async () =>
			(observer ??= initClient().then((client) =>
				client.observe<_Data, _Input>({ artifact })
			))

		// the pagination query asks for the record by its keys, next to the page arguments
		const entityVariables = () =>
			Object.fromEntries(
				Object.entries(
					entityRefetchVariables(
						getCurrentConfig(),
						artifact.refetch?.targetType,
						this.#data as Record<string, any> | null
					)
				).filter(([, value]) => value !== undefined)
			)

		// the pagination query wraps the record in a root field (node, user, …)
		const root = Object.keys(artifact.selection.fields ?? {})[0]

		return createPage<_Data, _Input>({
			artifact,
			getState: () => this.#read(),
			getVariables: () => this.#variables,
			getLoading: () => this.#loading,
			unwrap: (data) => ((data as any)?.[root] ?? null) as _Data | null,
			context: () => requestContext(),
			replace: async (params) =>
				(await send()).send({
					...params,
					variables: { ...params.variables, ...entityVariables() },
					cacheParams: { disableSubscriptions: true },
				}),
			merge: async (params, updates) =>
				(await send()).send({
					...params,
					variables: { ...params.variables, ...entityVariables() },
					cacheParams: { applyUpdates: updates, disableSubscriptions: true },
				}),
		})
	}
}
