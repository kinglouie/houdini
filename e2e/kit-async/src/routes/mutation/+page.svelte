<script lang="ts">
import { graphql } from '$houdini'

const AsyncMutationUser = graphql(`
	query AsyncMutationUser {
		user(id: "1", snapshot: "async-mutation") {
			id
			name
		}
	}
`)

const AsyncMutationRename = graphql(`
	mutation AsyncMutationRename($name: String!) {
		updateUser(id: "1", name: $name, snapshot: "async-mutation", delay: 300) {
			id
			name
		}
	}
`)

const user = AsyncMutationUser()
let returned = $state('')

async function rename() {
	const data = await AsyncMutationRename({ name: 'Seppe' })
	returned = data.updateUser.name
}
</script>

<div id="result">{(await user).user.name}</div>
<div id="current">{user.current?.user.name}</div>
<div id="pending">{AsyncMutationRename.pending}</div>
<div id="returned">{returned}</div>

<button id="mutate" onclick={rename}>rename</button>
