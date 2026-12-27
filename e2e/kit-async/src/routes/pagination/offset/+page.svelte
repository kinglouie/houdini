<script lang="ts">
import { graphql } from '$houdini'

const AsyncPaginationOffsetUsers = graphql(`
	query AsyncPaginationOffsetUsers {
		usersList(limit: 2, snapshot: "async-pagination-offset") @paginate {
			id
			name
		}
	}
`)

const users = AsyncPaginationOffsetUsers()
</script>

<div id="result">{(await users).usersList.map((user) => user.name).join(', ')}</div>
<div id="hasNext">{users.page.hasNext}</div>

<button id="next" onclick={() => users.page.next()}>next</button>
