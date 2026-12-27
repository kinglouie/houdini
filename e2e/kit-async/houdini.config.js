/// <references types="houdini-svelte">

/** @type {import('houdini').ConfigFile} */
const config = {
	schemaPath: '../_api/schema.graphql',
	url: 'http://localhost:4000/graphql',
	defaultPartial: true,
	runtimeDir: '.houdini',
	scalars: {
		DateTime: {
			type: 'Date',
			inputTypes: ['Int', 'String'],
			unmarshal(val) {
				return new Date(val)
			},
			marshal(val) {
				return val.getTime()
			},
		},
		File: {
			type: 'File',
		},
	},

	types: {
		RentedBook: {
			keys: ['userId', 'bookId'],
		},
		UnionAorB: {
			keys: [],
		},
	},

	plugins: {
		'houdini-svelte': {
			api: 'documents',
		},
	},
}

export default config
