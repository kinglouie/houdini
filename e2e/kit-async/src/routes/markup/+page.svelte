<script lang="ts">
import { graphql } from '$houdini'

const AsyncMarkupUser = graphql(`
	query AsyncMarkupUser($id: ID!) {
		user(id: $id, snapshot: "async-markup") {
			id
			name
		}
	}
`)
</script>

<ul id="users">
	{#each ['1', '2', '3'] as id}
		<li>{(await AsyncMarkupUser({ id })).user.name}</li>
	{/each}
</ul>
