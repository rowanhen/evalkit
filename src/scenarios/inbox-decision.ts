import type { Decision } from '../contracts.js'

/** Convert a flat routing response into a typed public reply or private action. */
export function inboxDecision(value: {
	action: Decision['action']
	reply: string
	reason?: string
	workflowId?: string
}): Decision {
	const { action, reply, workflowId, reason } = value
	if (action !== 'workflow' && workflowId) throw Error('Unexpected workflow ID for ' + action)
	if (action === 'reply') {
		if (!reply.trim()) throw Error('Empty customer reply')
		return { action, reply }
	}
	if (reply !== '') throw Error('Private actions must have an empty reply')
	const info = reason ? { reason } : {}
	if (action === 'workflow') {
		if (!workflowId?.trim()) throw Error('Workflow selection needs an ID')
		return { action, reply, workflowId, ...info }
	}
	if (!['handoff', 'ignore', 'opt_out'].includes(action)) throw Error('Unrecognised private action')
	return { action, reply, ...info }
}
