// @ts-expect-error The runtime must also catch invalid results from untyped callers.
export const invalidRead: () => number = () => 'wrong'
