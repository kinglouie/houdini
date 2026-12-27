<script lang="ts">
import { graphql } from '$houdini'
import UserCard from './UserCard.svelte'

const AsyncFragmentUsers = graphql(`
	query AsyncFragmentUsers {
		usersList(limit: 2, snapshot: "async-fragment") {
			id
			...AsyncUserCard
		}
	}
`)

const AsyncFragmentRename = graphql(`
	mutation AsyncFragmentRename($name: String!) {
		updateUser(id: "1", name: $name, snapshot: "async-fragment") {
			id
			name
		}
	}
`)

// awaited once in the script: the reference stays the same when the cache changes,
// so only the fragment's own subscription can update the card
const first = (await AsyncFragmentUsers()).usersList[0]
</script>

<ul id="stable">
	<UserCard user={first} />
</ul>

<ul id="users">
	{#each (await AsyncFragmentUsers()).usersList as user (user.id)}
		<UserCard {user} />
	{/each}
</ul>

<button id="mutate" onclick={() => AsyncFragmentRename({ name: 'Seppe' })}>rename</button>
