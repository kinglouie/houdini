<script lang="ts">
import { graphql } from '$houdini'

const AsyncUserUpdates = graphql(`
	subscription AsyncUserUpdates {
		userUpdate(id: "1", snapshot: "async-subscription") {
			name
		}
	}
`)

const AsyncSubscriptionRename = graphql(`
	mutation AsyncSubscriptionRename($name: String!) {
		updateUser(id: "1", snapshot: "async-subscription", name: $name) {
			id
		}
	}
`)

const updates = AsyncUserUpdates()

// outside the template, the same document is an async iterable
let collected = $state<string[]>([])
async function collect() {
	for await (const event of AsyncUserUpdates()) {
		collected.push(event.userUpdate?.name ?? '')
		if (collected.length === 2) {
			break
		}
	}
}
</script>

<div id="result">{(await updates)?.userUpdate?.name ?? 'no event'}</div>
<div id="listening">{updates.listening}</div>
<div id="collected">{collected.join(',')}</div>

<button id="collect" onclick={collect}>collect</button>

<button id="mutate-foo" onclick={() => AsyncSubscriptionRename({ name: 'foo' })}>foo</button>
<button id="mutate-bar" onclick={() => AsyncSubscriptionRename({ name: 'bar' })}>bar</button>
