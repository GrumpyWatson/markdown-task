/** All ids in the order the user gave them. One without a place follows the one it usually follows. */
export function arranged(usual: readonly string[], order: readonly string[]): string[] {
  const all = [...order];
  usual.forEach((id, i) => {
    if (all.includes(id)) return;
    all.splice(i ? all.indexOf(usual[i - 1]!) + 1 : 0, 0, id);
  });
  return all;
}

/** The order after `id` was put in front of or behind another. Ids that are out of sight keep their places. */
export function moved(all: readonly string[], id: string, target: string, behind: boolean): string[] {
  if (id === target) return [...all];
  const rest = all.filter((other) => other !== id);
  rest.splice(rest.indexOf(target) + (behind ? 1 : 0), 0, id);
  return rest;
}
