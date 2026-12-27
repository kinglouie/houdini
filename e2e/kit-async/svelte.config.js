import adapter from '@sveltejs/adapter-auto'
import preprocess from 'svelte-preprocess'

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: [preprocess()],

	compilerOptions: {
		experimental: {
			// await in components
			async: true,
		},
	},

	kit: {
		adapter: adapter(),

		alias: {
			$houdini: '.houdini/',
		},

		experimental: {
			// lets <svelte:boundary failed> catch errors during server rendering
			handleRenderingErrors: true,
		},
	},
}

export default config
