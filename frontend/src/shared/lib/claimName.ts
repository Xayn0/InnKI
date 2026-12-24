/** `base`, or "base 2", "base 3", ... if the name is taken. From then on, the result is taken as well. */
export function claimName(base: string, taken: Set<string>): string {
  let name = base;
  for (let number = 2; taken.has(name); number += 1) name = `${base} ${number}`;
  taken.add(name);
  return name;
}
