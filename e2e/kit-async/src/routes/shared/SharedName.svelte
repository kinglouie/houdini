<script lang="ts">
import { AsyncSharedUser } from '$houdini'

const { label }: { label: string } = $props()
</script>

<div id={label}>{(await AsyncSharedUser()).user.name}</div>
