package generate_test

import (
	"context"
	"path/filepath"
	"testing"

	"code.houdinigraphql.com/packages/houdini-svelte/plugin"
	"code.houdinigraphql.com/packages/houdini-svelte/plugin/config"
	"code.houdinigraphql.com/packages/houdini-svelte/plugin/generate"
	"code.houdinigraphql.com/plugins/tests"
	"github.com/spf13/afero"
	"github.com/stretchr/testify/require"
)

func TestGenerateDocuments(t *testing.T) {
	tests.RunTable(t, tests.Table[config.PluginConfig, *plugin.HoudiniSvelte]{
		Plugin: tests.Plugin[config.PluginConfig]{
			Name:   "houdini-svelte",
			Config: config.PluginConfig{API: config.PluginAPIDocuments},
		},
		Schema: `
			type Query {
				user(id: ID!): User!
				node(id: ID!): Node
				users(first: Int, after: String, last: Int, before: String): UserConnection!
			}
			type Mutation { rename(name: String!): User! }
			type Subscription { renamed: User! }
			interface Node { id: ID! }
			type User implements Node {
				id: ID!
				name: String!
				friends(first: Int, after: String, last: Int, before: String): UserConnection!
			}
			type UserConnection { edges: [UserEdge!]!, pageInfo: PageInfo! }
			type UserEdge { node: User!, cursor: String! }
			type PageInfo {
				hasNextPage: Boolean!
				hasPreviousPage: Boolean!
				startCursor: String
				endCursor: String
			}
		`,
		Tests: []tests.Test[config.PluginConfig]{
			{
				Name: "one module per document",
				Pass: true,
				Input: []string{
					`query UserProfile($id: ID!) { user(id: $id) { id ...UserAvatar ...UserFriends } }`,
					`fragment UserAvatar on User { name }`,
					`mutation RenameUser($name: String!) { rename(name: $name) { id name } }`,
					`subscription UserRenamed { renamed { id name } }`,
					`query UserList { users(first: 2) @paginate { edges { node { id name } } } }`,
					`fragment UserFriends on User { friends(first: 2) @paginate { edges { node { name } } } }`,
				},
			},
		},
		PerformTest: func(t *testing.T, p *plugin.HoudiniSvelte, test tests.Test[config.PluginConfig]) {
			ctx := context.Background()
			projectConfig, err := p.DB.ProjectConfig(ctx)
			require.NoError(t, err)

			_, err = generate.GenerateDocuments(ctx, p.Database(), p.Fs)
			require.NoError(t, err)

			dir := filepath.Join(projectConfig.PluginDirectory("houdini-svelte"), "documents")
			read := func(name string) string {
				content, err := afero.ReadFile(p.Fs, filepath.Join(dir, name))
				require.NoError(t, err)
				return string(content)
			}

			require.Equal(t, `import artifact from '$houdini/artifacts/UserProfile.js'
import type { UserProfile as _Type, UserProfile$result, UserProfile$input } from '$houdini/artifacts/UserProfile.js'
import { queryDocument } from '$houdini/plugins/houdini-svelte/runtime/documents/index.js'

export const UserProfile = queryDocument<UserProfile$result, UserProfile$input>(artifact)

export type UserProfile = _Type

export declare namespace UserProfile {
	type Data = UserProfile$result
	type Variables = UserProfile$input
}
`, read("UserProfile.ts"))

			require.Equal(t, `import artifact from '$houdini/artifacts/UserAvatar.js'
import type { UserAvatar as _Type, UserAvatar$data, UserAvatar$input } from '$houdini/artifacts/UserAvatar.js'
import { fragmentDocument } from '$houdini/plugins/houdini-svelte/runtime/documents/index.js'

export const UserAvatar = fragmentDocument<UserAvatar$data, _Type>(artifact)

export type UserAvatar = _Type

export declare namespace UserAvatar {
	type Data = UserAvatar$data
	type Ref = _Type
	type Variables = UserAvatar$input
}
`, read("UserAvatar.ts"))

			require.Equal(t, `import artifact from '$houdini/artifacts/RenameUser.js'
import type { RenameUser as _Type, RenameUser$result, RenameUser$input, RenameUser$optimistic } from '$houdini/artifacts/RenameUser.js'
import { mutationDocument } from '$houdini/plugins/houdini-svelte/runtime/documents/index.js'

export const RenameUser = mutationDocument<RenameUser$result, RenameUser$input, RenameUser$optimistic>(artifact)

export type RenameUser = _Type

export declare namespace RenameUser {
	type Data = RenameUser$result
	type Variables = RenameUser$input
	type Optimistic = RenameUser$optimistic
}
`, read("RenameUser.ts"))

			require.Equal(t, `import artifact from '$houdini/artifacts/UserRenamed.js'
import type { UserRenamed as _Type, UserRenamed$result, UserRenamed$input } from '$houdini/artifacts/UserRenamed.js'
import { subscriptionDocument } from '$houdini/plugins/houdini-svelte/runtime/documents/index.js'

export const UserRenamed = subscriptionDocument<UserRenamed$result, UserRenamed$input>(artifact)

export type UserRenamed = _Type

export declare namespace UserRenamed {
	type Data = UserRenamed$result
	type Variables = UserRenamed$input
}
`, read("UserRenamed.ts"))

			// a query with @paginate gets resources with a page
			require.Equal(t, `import artifact from '$houdini/artifacts/UserList.js'
import type { UserList as _Type, UserList$result, UserList$input } from '$houdini/artifacts/UserList.js'
import { paginatedQueryDocument } from '$houdini/plugins/houdini-svelte/runtime/documents/index.js'

export const UserList = paginatedQueryDocument<UserList$result, UserList$input>(artifact)

export type UserList = _Type

export declare namespace UserList {
	type Data = UserList$result
	type Variables = UserList$input
}
`, read("UserList.ts"))

			// a fragment with @paginate loads its pages through the generated query
			require.Equal(t, `import artifact from '$houdini/artifacts/UserFriends.js'
import paginationArtifact from '$houdini/artifacts/UserFriends_Pagination_Query.js'
import type { UserFriends as _Type, UserFriends$data, UserFriends$input } from '$houdini/artifacts/UserFriends.js'
import { paginatedFragmentDocument } from '$houdini/plugins/houdini-svelte/runtime/documents/index.js'

export const UserFriends = paginatedFragmentDocument<UserFriends$data, _Type>(artifact, paginationArtifact)

export type UserFriends = _Type

export declare namespace UserFriends {
	type Data = UserFriends$data
	type Ref = _Type
	type Variables = UserFriends$input
}
`, read("UserFriends.ts"))

			// the generated pagination query is not a document of its own
			exists, err := afero.Exists(p.Fs, filepath.Join(dir, "UserFriends_Pagination_Query.ts"))
			require.NoError(t, err)
			require.False(t, exists)

			require.Equal(t, `export { RenameUser } from './RenameUser.js'
export { UserAvatar } from './UserAvatar.js'
export { UserFriends } from './UserFriends.js'
export { UserList } from './UserList.js'
export { UserProfile } from './UserProfile.js'
export { UserRenamed } from './UserRenamed.js'
`, read("index.ts"))
		},
	})
}
