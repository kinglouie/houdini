import type { GraphQLObject, GraphQLVariables, MutationArtifact } from 'houdini/runtime'
import { createSubscriber } from 'svelte/reactivity'

import { initClient } from '../client.js'
import { type DocumentEvent, requestContext } from './context.js'

export type MutationOptions<_Optimistic> = {
	/** the expected response, applied to the cache until the real one arrives */
	optimistic?: _Optimistic
	metadata?: App.Metadata
	/** the event of a form action or endpoint, when there is one at hand */
	event?: DocumentEvent
	signal?: AbortSignal
}

export type MutationArgs<_Input, _Optimistic> = [_Input] extends [null | undefined]
	? [variables?: null, options?: MutationOptions<_Optimistic>]
	: [variables: _Input, options?: MutationOptions<_Optimistic>]

/**
 * A mutation document: calling it sends the mutation right away and resolves to its
 * data. `pending` counts the calls that haven't finished yet.
 */
export type MutationDocument<
	_Data extends GraphQLObject,
	_Input extends GraphQLVariables | null | undefined,
	_Optimistic,
> = ((...args: MutationArgs<_Input, _Optimistic>) => Promise<_Data>) & {
	readonly pending: number
	readonly artifact: MutationArtifact
	readonly kind: 'HoudiniMutation'
}

export function mutationDocument<
	_Data extends GraphQLObject,
	_Input extends GraphQLVariables | null | undefined,
	_Optimistic = never,
>(artifact: MutationArtifact): MutationDocument<_Data, _Input, _Optimistic> {
	let pending = 0
	let notify = () => {}
	const subscribe = createSubscriber((update) => {
		notify = update
		return () => {
			notify = () => {}
		}
	})

	const document = async (...[variables, options = {}]: MutationArgs<_Input, _Optimistic>) => {
		pending++
		notify()

		try {
			const client = await initClient()
			const observer = client.observe<_Data, _Input>({ artifact })

			const abortController = new AbortController()
			options.signal?.addEventListener('abort', () => abortController.abort())

			const result = await observer.send({
				...(await requestContext(options.event)),
				variables: variables as _Input,
				metadata: options.metadata,
				abortController,
				stuff: { optimisticResponse: options.optimistic as GraphQLObject | undefined },
			})

			if (result.data === null && result.errors?.length) {
				throw new Error(result.errors.map((error) => error.message).join('. '))
			}
			return result.data as _Data
		} finally {
			pending--
			notify()
		}
	}

	Object.defineProperty(document, 'pending', {
		get() {
			subscribe()
			return pending
		},
	})

	return Object.assign(document, {
		artifact,
		kind: 'HoudiniMutation' as const,
	}) as MutationDocument<_Data, _Input, _Optimistic>
}
