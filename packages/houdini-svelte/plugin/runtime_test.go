package plugin_test

import (
	"context"
	"path/filepath"
	"testing"

	"code.houdinigraphql.com/packages/houdini-svelte/plugin"
	"code.houdinigraphql.com/packages/houdini-svelte/plugin/config"
	"code.houdinigraphql.com/plugins/tests"
	"github.com/spf13/afero"
	"github.com/stretchr/testify/require"
)

func TestRuntime_graphqlTag(t *testing.T) {
	tests.RunTable(t, tests.Table[config.PluginConfig, *plugin.HoudiniSvelte]{
		Schema: `type Query { hello: String }`,
		Plugin: tests.Plugin[config.PluginConfig]{
			Name:   "houdini-svelte",
			Config: config.PluginConfig{},
		},
		Tests: []tests.Test[config.PluginConfig]{
			{
				Name: "injects config updaters into runtime",
				Input: []string{
					`query MyQuery { hello }`,
					`query YourQuery { hello }`,
				},
			},
		},
		PerformTest: func(t *testing.T, plugin *plugin.HoudiniSvelte, test tests.Test[config.PluginConfig]) {
			config, err := plugin.DB.ProjectConfig(context.Background())
			require.Nil(t, err)

			// before we run the transform, we need to insert a plugin into the database
			conn, err := plugin.DB.Take(context.Background())
			require.Nil(t, err)
			defer plugin.DB.Put(conn)

			// prepare the .d.ts file that will be transformed
			targetPath := filepath.Join(
				config.ProjectRoot,
				config.RuntimeDir,
				"runtime",
				"index.ts",
			)
			oldContent := []byte(
				`export function graphql<_Payload, _Result = _Payload>(str: string): _Result;
`,
			)
			afero.WriteFile(plugin.Fs, targetPath, []byte(oldContent), 0644)

			// run the generator
			_, err = plugin.UpdateIndexFiles(context.Background())
			require.Nil(t, err)

			// read the transformed file
			found, err := afero.ReadFile(plugin.Fs, targetPath)
			require.NoError(t, err)

			// the injected imports land above the copied file's // @ts-nocheck pragma,
			// so UpdateIndexFiles hoists it back to the very top
			expected := `// @ts-nocheck

import type { MyQueryStore } from '$houdini/plugins/houdini-svelte/stores/MyQuery'
import type { YourQueryStore } from '$houdini/plugins/houdini-svelte/stores/YourQuery'

export function graphql(str: ` + "`" + `query MyQuery { hello }` + "`" + `): MyQueryStore;
export function graphql(str: ` + "`" + `query YourQuery { hello }` + "`" + `): YourQueryStore;
export function graphql<_Payload, _Result = _Payload>(str: string): _Result;
`
			require.Equal(t, expected, string(found))
		},
	})
}

func TestRuntime_graphqlTagDocuments(t *testing.T) {
	tests.RunTable(t, tests.Table[config.PluginConfig, *plugin.HoudiniSvelte]{
		Schema: `type Query { hello: String } type Subscription { tick: Int }`,
		Plugin: tests.Plugin[config.PluginConfig]{
			Name:   "houdini-svelte",
			Config: config.PluginConfig{API: config.PluginAPIDocuments},
		},
		Tests: []tests.Test[config.PluginConfig]{
			{
				Name: "graphql returns the callable document",
				Input: []string{
					`query MyQuery { hello }`,
					`subscription MySubscription { tick }`,
				},
			},
		},
		PerformTest: func(t *testing.T, plugin *plugin.HoudiniSvelte, test tests.Test[config.PluginConfig]) {
			config, err := plugin.DB.ProjectConfig(context.Background())
			require.Nil(t, err)

			targetPath := filepath.Join(config.ProjectRoot, config.RuntimeDir, "runtime", "index.ts")
			afero.WriteFile(plugin.Fs, targetPath, []byte(
				`export function graphql<_Payload, _Result = _Payload>(str: string): _Result;
`), 0644)

			_, err = plugin.UpdateIndexFiles(context.Background())
			require.Nil(t, err)

			found, err := afero.ReadFile(plugin.Fs, targetPath)
			require.NoError(t, err)

			expected := `// @ts-nocheck

import type { MyQuery } from '$houdini/plugins/houdini-svelte/documents/MyQuery'
import type { MySubscription } from '$houdini/plugins/houdini-svelte/documents/MySubscription'

export function graphql(str: ` + "`" + `query MyQuery { hello }` + "`" + `): typeof MyQuery;
export function graphql(str: ` + "`" + `subscription MySubscription { tick }` + "`" + `): typeof MySubscription;
export function graphql<_Payload, _Result = _Payload>(str: string): _Result;
`
			require.Equal(t, expected, string(found))

			// the index exports the documents by name
			index, err := plugin.IndexFile(context.Background(), filepath.Join(config.ProjectRoot, config.RuntimeDir, "index.ts"))
			require.NoError(t, err)
			require.Equal(t, `export * from './plugins/houdini-svelte/stores/index.js'
export { MyQuery, MySubscription } from './plugins/houdini-svelte/documents/index.js'`, index)
		},
	})
}
