import type { Fault } from '../contracts.js'

export const fault = {
	error: (code: string, message: string, retryable = false): Fault => ({
		fault: true,
		code,
		message,
		retryable,
	}),
	timeout: (): Fault => fault.error('TIMEOUT', 'Request timed out', true),
	unavailable: (): Fault => fault.error('UNAVAILABLE', 'Service unavailable', true),
	denied: (): Fault => fault.error('DENIED', 'Permission denied'),
}

function response<T>(values: readonly [T, ...T[]], call: number): NonNullable<T>
function response<T>(values: readonly T[], call: number) {
	return values[Math.min(call - 1, values.length - 1)]
}

export const mock = {
	resolves:
		<T>(value: T) =>
		() =>
			structuredClone(value),
	sequence:
		<T>(...values: [T | Fault, ...(T | Fault)[]]) =>
		(_: unknown, _state: unknown, _ctx: unknown, call: number) =>
			structuredClone(response(values, call)),
}
