<script lang="ts">
import { graphql } from '$houdini'

const AsyncVariablesUser = graphql(`
	query AsyncVariablesUser($id: ID!) {
		user(id: $id, snapshot: "async-variables") {
			id
			name
		}
	}
`)

let id = $state('1')
const user = $derived(AsyncVariablesUser({ id }))
</script>

<div id="result">{(await user).user.name}</div>

<button id="user-1" onclick={() => (id = '1')}>1</button>
<button id="user-2" onclick={() => (id = '2')}>2</button>
