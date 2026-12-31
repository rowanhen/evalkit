/** Expand the Cartesian product of scenario dimensions in declaration order. */
export function matrix<const D extends Record<string, readonly unknown[]>>(
	dimensions: D,
): { [K in keyof D]: D[K][number] }[]
export function matrix(dimensions: Record<string, readonly unknown[]>) {
	return Object.entries(dimensions).reduce<Record<string, unknown>[]>(
		(rows, [key, values]) =>
			rows.flatMap((row) => values.map((value) => ({ ...row, [key]: value }))),
		[{}],
	)
}
