/** "1 move", "2 moves", "1,204 games": a count with its noun in the right number. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${noun(n, one, many)}`;
/** Just the noun, for a label under a number shown on its own: "puzzle" under 1, "puzzles" under 2. */
export const noun = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);
