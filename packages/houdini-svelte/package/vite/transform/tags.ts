import type { Config } from 'houdini'
import { find_graphql, extractDefinition, ensure_imports } from 'houdini'
import * as recast from 'recast'

import { plugin_config } from '../config.js'
import type { SvelteTransformPage } from '../types.js'

type Identifier = recast.types.namedTypes.Identifier
const AST = recast.types.builders

// with the documents api, every operation and fragment becomes a callable document
const document_kinds = [
	'OperationDefinition:query',
	'OperationDefinition:mutation',
	'OperationDefinition:subscription',
	'FragmentDefinition',
]

export default async function GraphQLTagProcessor(config: Config, page: SvelteTransformPage) {
	let replaced = false
	const documents = plugin_config(config).api === 'documents'
	// all graphql documents need to be turned into a reference to the appropriate store
	await find_graphql(config, page.script, {
		dependency: page.watch_file,
		tag(tag) {
			// pull out what we need
			const { node, parsedDocument } = tag
			const operation = extractDefinition(parsedDocument)
			const name = operation.name!.value

			const kind =
				operation.kind === 'OperationDefinition'
					? `${operation.kind}:${operation.operation}`
					: operation.kind
			if (documents && document_kinds.includes(kind)) {
				// the tag becomes a reference to the callable document
				node.replaceWith(document_import({ page, name }))
				replaced = true
				return
			}

			const { id } = store_import({ page, artifact: { name } })

			// we're going to turn the graphql tag into a reference to the document's
			// store
			node.replaceWith(AST.newExpression(id, []))
			replaced = true
		},
	})
}

function store_import({
	page,
	artifact,
}: {
	page: SvelteTransformPage
	artifact: { name: string }
}): { id: Identifier; added: number } {
	const { ids, added } = ensure_imports({
		script: page.script,
		sourceModule: `$houdini/plugins/houdini-svelte/stores/${artifact.name}`,
		import: [`${artifact.name}Store`],
	})

	return { id: ids[0], added }
}

function document_import({ page, name }: { page: SvelteTransformPage; name: string }): Identifier {
	// imported under an alias so `const UserProfile = graphql(...)` or an import of the
	// document's type under its own name doesn't clash
	const alias = `_houdini_${name}`
	const source = `$houdini/plugins/houdini-svelte/documents/${name}`

	const existing = page.script.body.some(
		(statement) =>
			statement.type === 'ImportDeclaration' &&
			statement.source.value === source &&
			statement.specifiers?.some((specifier) => specifier.local?.name === alias)
	)
	if (!existing) {
		page.script.body.unshift(
			AST.importDeclaration(
				[AST.importSpecifier(AST.identifier(name), AST.identifier(alias))],
				AST.stringLiteral(source)
			)
		)
	}

	return AST.identifier(alias)
}
