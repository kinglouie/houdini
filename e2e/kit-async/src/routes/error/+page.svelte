<script lang="ts">
import MissingUser from './MissingUser.svelte'

function message(error: unknown) {
	const value = error as { body?: { message?: string }; message?: string }
	return value.body?.message ?? value.message
}
</script>

<svelte:boundary>
	<MissingUser />

	{#snippet failed(error)}
		<div id="result">failed: {message(error)}</div>
	{/snippet}
</svelte:boundary>
