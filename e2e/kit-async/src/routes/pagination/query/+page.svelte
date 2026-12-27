<script lang="ts">
import { graphql } from '$houdini'

const AsyncPaginationUsers = graphql(`
	query AsyncPaginationUsers {
		usersConnection(first: 2, snapshot: "async-pagination-query") @paginate {
			edges {
				node {
					id
					name
				}
			}
		}
	}
`)

const users = AsyncPaginationUsers()
</script>

<div id="result">
	{(await users).usersConnection.edges.map(({ node }) => node?.name).join(', ')}
</div>
<div id="hasNext">{users.page.hasNext}</div>

<button id="next" onclick={() => users.page.next()}>next</button>
<button id="refresh" onclick={() => users.refresh()}>refresh</button>
