<script lang="ts">
import { graphql } from '$houdini'

const AsyncQueryUser = graphql(`
	query AsyncQueryUser {
		user(id: "1", snapshot: "async-query") {
			name
			birthDate
		}
	}
`)
</script>

<div id="result">{(await AsyncQueryUser()).user.name}</div>
<div id="birth-year">{(await AsyncQueryUser()).user.birthDate?.getUTCFullYear()}</div>
