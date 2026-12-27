<script lang="ts">
import { graphql } from '$houdini'

const AsyncSessionToken = graphql(`
	query AsyncSessionToken {
		session
	}
`)
</script>

<div id="result">{(await AsyncSessionToken()).session}</div>
