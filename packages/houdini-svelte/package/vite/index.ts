import { path } from 'houdini'
import { plugin_dir } from 'houdini/router/conventions'
import { side_effect_free, type VitePluginContext } from 'houdini/vite'
import type { Plugin, PluginOption } from 'vite'

import transform_file from './transform/index.js'

export default function (ctx: VitePluginContext): PluginOption {
	return [
		side_effect_free(path.join(plugin_dir(ctx.config, 'houdini-svelte'), 'stores')),
		transform_documents(ctx),
		request_event(),
	]
}

// the id the runtime imports to reach the request that is being rendered
export const request_event_id = 'virtual:houdini-svelte/request-event'
const resolved_server = '\0' + request_event_id + '/server'
const resolved_browser = '\0' + request_event_id + '/browser'

// Resources read the current request on the server through `getRequestEvent` from
// `$app/server`. SvelteKit refuses that import anywhere in the browser's module graph,
// even behind a dynamic import, so the browser gets a stub instead.
function request_event(): Plugin {
	return {
		name: 'houdini-svelte:request-event',
		resolveId(id, _importer, options) {
			if (id !== request_event_id) {
				return
			}

			// @ts-ignore: vite's environment api
			const consumer: string | undefined = this.environment?.config?.consumer
			const server = consumer ? consumer === 'server' : Boolean(options?.ssr)
			return server ? resolved_server : resolved_browser
		},
		load(id) {
			if (id === resolved_server) {
				return `export { getRequestEvent } from '$app/server'`
			}
			if (id === resolved_browser) {
				return `export function getRequestEvent() {
	throw new Error('getRequestEvent can only be called on the server')
}`
			}
		},
	}
}

function transform_documents(ctx: VitePluginContext): Plugin {
	return {
		name: 'houdini-svelte',
		enforce: 'pre',
		async transform(code: string, filepath: string) {
			// everything internal to houdini should assume posix paths
			filepath = path.posixify(filepath)

			if (filepath.startsWith('/src/')) {
				filepath = path.join(process.cwd(), filepath)
			}

			// if the file is not in our configured source path, we need to ignore it
			if (!ctx.config.includeFile(filepath)) {
				return
			}

			// everything internal to houdini should assume posix paths
			filepath = path.posixify(filepath)

			if (filepath.startsWith('/src/')) {
				filepath = path.join(process.cwd(), filepath)
			}

			// apply the transforms
			const result = await transform_file('kit', {
				config: ctx.config,
				content: code,
				filepath,
				watch_file: this.addWatchFile.bind(this),
				map: this.getCombinedSourcemap(),
			})

			return result
		},
	}
}
