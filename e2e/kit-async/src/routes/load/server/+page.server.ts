import { AsyncLoadServerUser } from '$houdini';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
  // no event needed on the server: the document reads the current request
  const data = await AsyncLoadServerUser({ id: '2' });
  return { name: data.user.name };
};
