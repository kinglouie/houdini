<script lang="ts">
import { graphql, type AsyncUserCard } from '$houdini'

const { user }: { user: AsyncUserCard } = $props()

const UserCardFragment = graphql(`
	fragment AsyncUserCard on User {
		name
		birthDate
	}
`)

const card = $derived(UserCardFragment(user))
</script>

<li>{card.name} ({card.birthDate?.getUTCFullYear()})</li>
