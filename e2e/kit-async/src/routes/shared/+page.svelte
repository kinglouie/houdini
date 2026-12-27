<script lang="ts">
import SharedName from './SharedName.svelte'
</script>

<!-- both components import AsyncSharedUser (from a .gql file) from $houdini -->
<SharedName label="first" />
<SharedName label="second" />
