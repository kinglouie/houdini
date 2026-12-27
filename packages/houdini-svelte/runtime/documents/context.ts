import type { LoadEvent, RequestEvent } from '@sveltejs/kit'

import { isBrowser } from '../adapter.js'
import { extractSession, getClientSession, getSession } from '../session.js'

// an event from a load function, a form action or an endpoint. passing it lets SvelteKit
// replay the request during hydration and forward cookies on the server
export type DocumentEvent = RequestEvent | LoadEvent

export type RequestContext = {
	session: App.Session | {}
	fetch: typeof globalThis.fetch
}

// the session and fetch a document uses: the given event's, the request that is being
// rendered on the server, or the browser's
export async function requestContext(event?: DocumentEvent): Promise<RequestContext> {
	if (event) {
		return { session: await getSession(event), fetch: event.fetch }
	}

	if (isBrowser) {
		return { session: getClientSession(), fetch: globalThis.fetch.bind(globalThis) }
	}

	const current = await currentRequest()
	return {
		session: extractSession(current.locals as any) ?? {},
		fetch: current.fetch,
	}
}

async function currentRequest(): Promise<RequestEvent> {
	// resolved by the houdini-svelte vite plugin to getRequestEvent from $app/server.
	// SvelteKit refuses that import anywhere in the browser's module graph, so the
	// browser gets a stub
	// @ts-expect-error: virtual module
	const { getRequestEvent } = await import('virtual:houdini-svelte/request-event')
	return getRequestEvent()
}

// a stable key for a set of variables or options
export function stableStringify(value: unknown): string {
	return JSON.stringify(value ?? null, (_key, val) =>
		val && typeof val === 'object' && !Array.isArray(val)
			? Object.fromEntries(Object.entries(val).sort(([a], [b]) => a.localeCompare(b)))
			: val
	)
}
