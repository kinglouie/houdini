import { AsyncLoadUniversalUser } from '$houdini';
import type { PageLoad } from './$types';

export const load: PageLoad = async (event) => {
  const data = await AsyncLoadUniversalUser({ id: '1' }, { event });
  return { name: data.user.name };
};
