import type {
	GraphQLObject,
	GraphQLVariables,
	QueryResult,
	SubscriptionArtifact,
} from 'houdini/runtime'
import type { DocumentStore } from 'houdini/runtime/client'
import { createSubscriber } from 'svelte/reactivity'

import { isBrowser } from '../adapter.js'
import { initClient } from '../client.js'
import { requestContext, stableStringify } from './context.js'

export type SubscriptionOptions = {
	metadata?: App.Metadata
}

// the arguments of a subscription: no variables, optional ones or required ones
export type SubscriptionArgs<_Input> = [_Input] extends [null | undefined]
	? [variables?: null, options?: SubscriptionOptions]
	: {} extends _Input
		? [variables?: _Input | null, options?: SubscriptionOptions]
		: [variables: _Input, options?: SubscriptionOptions]

/** A subscription document: call it with variables to get the live resource. */
export type SubscriptionDocument<
	_Data extends GraphQLObject,
	_Input extends GraphQLVariables | null | undefined,
> = ((...args: SubscriptionArgs<_Input>) => SubscriptionResource<_Data, _Input>) & {
	readonly artifact: SubscriptionArtifact
	readonly kind: 'HoudiniSubscription'
}

/**
 * Turns a subscription artifact into a callable document. Calling it with the same
 * variables gives back the same resource while it is in use, so several components
 * share one subscription.
 */
export function subscriptionDocument<
	_Data extends GraphQLObject,
	_Input extends GraphQLVariables | null | undefined,
>(artifact: SubscriptionArtifact): SubscriptionDocument<_Data, _Input> {
	const resources = new Map<string, SubscriptionResource<_Data, _Input>>()

	const document = (...[variables, options = {}]: SubscriptionArgs<_Input>) => {
		if (!isBrowser) {
			return new SubscriptionResource<_Data, _Input>(artifact, variables ?? null, options)
		}

		const key = stableStringify([variables, options.metadata])
		const existing = resources.get(key)
		if (existing) {
			return existing
		}

		const resource = new SubscriptionResource<_Data, _Input>(
			artifact,
			variables ?? null,
			options,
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
		kind: 'HoudiniSubscription' as const,
	})
}

/**
 * A live resource: it listens to the subscription while somebody reads it in a
 * reactive context, or iterates over it, and closes the connection when nobody does.
 *
 * `await` never waits for an event, which might never come: it resolves to the latest
 * event, or `null` before the first one, and runs again with every new event. Subscriptions
 * only listen in the browser, so the server always renders `null`.
 */
export class SubscriptionResource<
	_Data extends GraphQLObject,
	_Input extends GraphQLVariables | null | undefined,
> {
	readonly artifact: SubscriptionArtifact
	readonly variables: _Input

	#options: SubscriptionOptions
	#release: (() => void) | undefined

	#result: QueryResult<_Data, _Input> | null = null
	#listening = false
	#error: unknown = undefined

	// what `await` resolves to: the latest event, or null before the first one
	#promise: Promise<_Data | null> = Promise.resolve(null)

	#subscribe: () => void
	#notify = () => {}

	// everything that keeps the connection open: reactive readers and iterators
	#listeners = new Set<(data: _Data) => void>()
	#stop: (() => void) | null = null

	constructor(
		artifact: SubscriptionArtifact,
		variables: _Input | null,
		options: SubscriptionOptions,
		release?: () => void
	) {
		this.artifact = artifact
		this.variables = { ...artifact.input?.defaults, ...variables } as _Input
		this.#options = options
		this.#release = release

		this.#subscribe = createSubscriber((update) => {
			this.#notify = update
			const listener = () => {}
			this.#listen(listener)
			return () => {
				this.#notify = () => {}
				this.#unlisten(listener)
			}
		})
	}

	/** the data of the latest event, or `undefined` before the first one */
	get current(): _Data | undefined {
		this.#subscribe()
		return this.#result?.data ?? undefined
	}

	/** GraphQL errors of the latest event */
	get errors(): QueryResult<_Data, _Input>['errors'] {
		this.#subscribe()
		return this.#result?.errors ?? null
	}

	/** true while the connection is open */
	get listening(): boolean {
		this.#subscribe()
		return this.#listening
	}

	/** set when the subscription failed to start */
	get error(): unknown {
		this.#subscribe()
		return this.#error
	}

	// `await resource` resolves to the latest event. reading `then` listens, so an
	// `await` in a template runs again with every event
	// biome-ignore lint/suspicious/noThenProperty: thenable required for await support
	get then(): Promise<_Data | null>['then'] {
		this.#subscribe()
		const promise = this.#promise
		return promise.then.bind(promise) as Promise<_Data | null>['then']
	}

	/** listens to the subscription until the loop ends */
	async *[Symbol.asyncIterator](): AsyncGenerator<_Data, void, undefined> {
		const queue: _Data[] = []
		let wake: (() => void) | null = null
		const listener = (data: _Data) => {
			queue.push(data)
			wake?.()
		}

		this.#listen(listener)
		try {
			while (true) {
				while (queue.length > 0) {
					yield queue.shift()!
				}
				await new Promise<void>((resolve) => {
					wake = resolve
				})
				wake = null
			}
		} finally {
			this.#unlisten(listener)
		}
	}

	#listen(listener: (data: _Data) => void) {
		this.#listeners.add(listener)
		if (this.#listeners.size === 1 && isBrowser) {
			this.#start()
		}
	}

	#unlisten(listener: (data: _Data) => void) {
		this.#listeners.delete(listener)
		// wait a tick: a reader that goes away is often replaced right away
		queueMicrotask(() => {
			if (this.#listeners.size === 0) {
				this.#stop?.()
				this.#stop = null
				this.#release?.()
			}
		})
	}

	#start() {
		if (this.#stop) {
			return
		}

		let stopped = false
		let observer: DocumentStore<_Data, _Input> | null = null
		let unsubscribe: (() => void) | null = null

		this.#stop = () => {
			stopped = true
			// the last unsubscribe closes the subscription on the server
			unsubscribe?.()
			this.#listening = false
			this.#notify()
		}

		;(async () => {
			const client = await initClient()
			const context = await requestContext()
			if (stopped) {
				return
			}

			observer = client.observe<_Data, _Input>({ artifact: this.artifact })
			unsubscribe = observer.subscribe((result) => {
				if (result.data === null || result.data === this.#result?.data) {
					return
				}
				this.#set(result)
			})

			this.#listening = true
			this.#notify()
			await observer.send({
				...context,
				variables: this.variables,
				metadata: this.#options.metadata,
			})
		})().catch((error) => {
			this.#error = error
			this.#listening = false
			this.#notify()
		})
	}

	#set(result: QueryResult<_Data, _Input>) {
		this.#result = result
		const data = result.data as _Data
		this.#promise = Promise.resolve(data)
		for (const listener of this.#listeners) {
			listener(data)
		}
		this.#notify()
	}
}
