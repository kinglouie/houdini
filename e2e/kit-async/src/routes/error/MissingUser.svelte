<script lang="ts">
import { graphql } from '$houdini'

const AsyncErrorUser = graphql(`
	query AsyncErrorUser {
		user(id: "999", snapshot: "async-error") {
			id
			name
		}
	}
`)
</script>

<div id="result">{(await AsyncErrorUser()).user.name}</div>
