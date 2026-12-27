<script lang="ts">
import { routes } from '$lib/utils/routes.js'

let { children } = $props()
</script>

{@render children()}

<nav>
	{#each Object.entries(routes).filter(([key]) => key !== 'GraphQL') as [key, value]}
		<div>
			<a href={value}>{key}</a>
		</div>
	{/each}
</nav>
