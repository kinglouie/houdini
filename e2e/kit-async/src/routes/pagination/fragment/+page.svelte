<script lang="ts">
import { graphql } from '$houdini'

const AsyncPaginationFriendsUser = graphql(`
	query AsyncPaginationFriendsUser {
		user(id: "1", snapshot: "async-pagination-fragment") {
			...AsyncFriends
		}
	}
`)

const Friends = graphql(`
	fragment AsyncFriends on User {
		friendsConnection(first: 2) @paginate {
			edges {
				node {
					name
				}
			}
		}
	}
`)

const user = (await AsyncPaginationFriendsUser()).user
const friends = $derived(Friends(user))
const page = $derived(Friends.page(friends))
</script>

<div id="result">
	{friends.friendsConnection.edges.map(({ node }) => node?.name).join(', ')}
</div>
<div id="hasNext">{page.hasNext}</div>

<button id="next" onclick={() => page.next()}>next</button>
