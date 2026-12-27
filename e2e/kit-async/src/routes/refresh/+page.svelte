<script lang="ts">
import { graphql } from '$houdini'

const AsyncRefreshUser = graphql(`
	query AsyncRefreshUser {
		user(id: "1", snapshot: "async-refresh", delay: 300) {
			id
			name
		}
	}
`)

const user = AsyncRefreshUser()
</script>

<div id="result">{(await user).user.name}</div>
<div id="loading">{user.loading}</div>

<button id="refresh" onclick={() => user.refresh()}>refresh</button>
