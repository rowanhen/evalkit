import { readFile, writeFile } from 'node:fs/promises'
import type { Run } from './contracts.js'

/** A single inert JSON payload. All dynamic text is rendered as text nodes. */
export async function writeReport(run: Run, path: string, baseline?: Run) {
	const [script, style, licenses] = await Promise.all(
		['viewer.js', 'viewer.css', 'notices.txt'].map((name) =>
			readFile(new URL(name, import.meta.url), 'utf8'),
		),
	)
	if (!script || !style || !licenses) throw Error('Incomplete report bundle')
	const payload = JSON.stringify({ run, baseline }).replaceAll('<', '\\u003c')
	await writeFile(
		path,
		`<!doctype html>
<!-- ${licenses} -->
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>Evalkit • Evaluation report</title><style>${style}</style></head>
<body><div id="app"></div><script id="data" type="application/json">${payload}</script>
<script>${script.replace(/<\/script/gi, '<\\/script')}</script></body></html>`,
		{ mode: 0o600 },
	)
}
