// A translation has exactly the shape of the English messages: the same keys, strings
// for strings, functions with the same parameters for functions (plurals, values).

// biome-ignore lint/suspicious/noExplicitAny: matches any message function's parameters
type AnyFunction = (...args: any[]) => unknown

export type Translation<T> = {
  [K in keyof T]: T[K] extends AnyFunction ? T[K] : T[K] extends string ? string : Translation<T[K]>
}
