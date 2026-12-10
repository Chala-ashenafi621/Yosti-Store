import type { en } from "./locales/en";

export type Messages = typeof en;
/** Every language must provide every English key (checked by TypeScript). */
export type Translation = { [N in keyof Messages]: { [K in keyof Messages[N]]: string } };
export type TKey = {
  [N in keyof Messages]: `${N & string}.${keyof Messages[N] & string}`;
}[keyof Messages];
export type TVars = Record<string, string | number>;
