import {
  Alert,
  Badge,
  Button,
  CodeBlock,
  DescriptionList,
  Empty,
  Item,
  ItemGroup,
  Message,
  MessageContent,
  MessageGroup,
  MessageHeader,
  Separator,
  Trace,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceDescription,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  Typography,
} from '@leitware/composables'
import { ArrowLeft, ArrowUpRight, Layers, Terminal, Wrench, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Span, Result, Run } from '../src/types.js'
import { Outcome, ms, tokens, usd, Pages, UsageView, Json, Link, Tags } from './ui.js'

function Branch({ s, spans, full = false }: { s: Span; spans: Span[]; full?: boolean }) {
  const children = spans.filter((c) => c.parentId === s.id && (full || c.type !== 'model'))
  const Icon = s.type === 'tool' ? Wrench : s.type === 'agent' ? Layers : Terminal
  return (
    <TraceCollapsible id={full ? s.id : 'conversation-' + s.id}>
      <TraceCollapsibleTrigger>
        <TraceLine {...(s.status === 'error' ? { status: 'error' as const } : {})}>
          <TraceIcon>
            <Icon />
          </TraceIcon>
          <TraceTitle>{s.name}</TraceTitle>
          <TraceDescription>{s.id}</TraceDescription>
          {s.status !== 'ok' && <Outcome status={s.status} />}
          <TraceDescription>{s.observed ? 'Observed' : ms(s.durationMs)}</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <Json data={{ type: s.type, input: s.input, output: s.output, usage: s.usage }} />
      </TraceCollapsibleContent>
      {children.length > 0 && (
        <Trace className="children">
          {children.map((c) => (
            <Branch key={c.id} s={c} spans={spans} full={full} />
          ))}
        </Trace>
      )}
    </TraceCollapsible>
  )
}
export function Detail({
  r,
  source,
  close,
  version,
}: {
  r: Result
  source: Run
  close: () => void
  version: string
}) {
  const [tab, setTab] = useState('Conversation')
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState(false)
  const command =
    (source.sourceCheckout ? 'node dist/cli.js' : 'npx --no-install evalkit') +
    ' inspect ' +
    r.id +
    ' --run ' +
    source.id +
    ' --iteration ' +
    r.iteration +
    ' --json'
  const roots = r.spans.filter((s) => !s.parentId)
  const agents = roots.filter((s) => s.type === 'agent')
  const terminal = agents.at(-1)?.output
  const privateAction =
    terminal && typeof terminal === 'object' && 'action' in terminal && terminal.action !== 'reply'
      ? String(terminal.action)
      : null
  const turns = agents.length
  const calls = r.spans.filter((s) => s.type === 'tool').length
  const privateCalls = privateAction
    ? r.spans.filter((s) => s.parentId === agents.at(-1)?.id && s.type === 'tool')
    : []
  const grades = [...r.grades].sort((a, b) => Number(a.pass) - Number(b.pass))
  useEffect(() => {
    function listener(e: KeyboardEvent) {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [close])
  function locate(id: string) {
    setTab(id.startsWith('s') ? 'Trace' : 'Conversation')
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = document.getElementById(id)
        const button = el?.querySelector<HTMLButtonElement>('button')
        if (button?.getAttribute('aria-expanded') === 'false') button.click()
        el?.scrollIntoView({ block: 'center' })
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
          el?.animate(
            [{ background: 'var(--bg-surface-warning)' }, { background: 'transparent' }],
            { duration: 1250 },
          )
      }),
    )
  }
  function refs(ids: string[]) {
    return ids.map((id) => (
      <Link key={id} click={() => locate(id)} label={'Show evidence ' + id}>
        {id}
        <ArrowUpRight />
      </Link>
    ))
  }
  return (
    <>
      <div className="bar subbar">
        <Link click={close}>
          <ArrowLeft />
          Back to report
        </Link>
        <Badge variant="outline">
          {version} · {source.id.slice(-8)}
        </Badge>
        <Button
          className="right"
          size="sm"
          variant="ghost"
          title={command}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(command)
              setCopied(true)
            } catch {
              setManual(true)
            }
          }}
        >
          <Copy />
          {copied ? 'Copied' : 'Copy inspect command'}
        </Button>
      </div>
      {manual && <CodeBlock>{command}</CodeBlock>}
      <div className="detailTitle">
        <Typography as="h1" variant="heading-300">
          {r.name}
        </Typography>
        <Outcome status={r.status} />
      </div>
      <Typography variant="body-100">{r.description}</Typography>
      <Typography variant="caption-100">
        {turns} {turns === 1 ? 'turn' : 'turns'} · {calls}{' '}
        {calls === 1 ? 'tool call' : 'tool calls'}
        {!r.recordedAt && ' · ' + ms(r.durationMs)}
        {r.usage.incomplete
          ? ' · Token usage unavailable'
          : ' · ' + tokens(r.usage) + ' tokens · ' + usd(r.usage.usd)}
      </Typography>
      <div className="split">
        <Pages
          name="Evaluation details"
          tab={tab}
          set={setTab}
          pages={{
            Conversation: r.messages.length ? (
              <MessageGroup>
                {r.messages.map((m, i) => {
                  const calls =
                    m.role === 'assistant'
                      ? r.spans.filter(
                          (s) => s.parentId === agents[Math.floor(i / 2)]?.id && s.type === 'tool',
                        )
                      : []
                  return (
                    <Message align={m.role === 'user' ? 'end' : 'start'} id={m.id} key={m.id}>
                      <MessageContent>
                        <MessageHeader>
                          {m.role === 'user' ? (m.session ?? 'User') : 'Assistant'}
                        </MessageHeader>
                        {!!calls.length && (
                          <Trace>
                            {calls.map((s) => (
                              <Branch key={s.id} s={s} spans={r.spans} />
                            ))}
                          </Trace>
                        )}
                        <Typography variant="body-100" className="messageText">
                          {m.content}
                        </Typography>
                      </MessageContent>
                    </Message>
                  )
                })}
                {!!privateCalls.length && (
                  <Trace>
                    {privateCalls.map((s) => (
                      <Branch key={s.id} s={s} spans={r.spans} />
                    ))}
                  </Trace>
                )}
              </MessageGroup>
            ) : (
              <Empty title="No messages recorded" />
            ),
            Trace: (
              <Trace className="trace">
                {roots.map((s) => (
                  <Branch key={s.id} s={s} spans={r.spans} full />
                ))}
              </Trace>
            ),
            State: <Json data={r.state} />,
            ...(r.spans.some((s) => s.usage)
              ? { Usage: <UsageView results={[r]} fixturePricing={!!source.fixturePricing} /> }
              : {}),
            Raw: <Json data={r} />,
          }}
        />
        <aside>
          <Typography as="h2" variant="heading-100" className="checksTitle">
            Checks{' '}
            <Badge variant="secondary">
              {grades.filter((g) => g.pass).length} of {r.checks.length} passed
            </Badge>
          </Typography>
          {r.failures
            .filter((f) => f.kind !== 'assertion')
            .map((f, i) => (
              <Alert
                key={i}
                type="negative"
                title={f.code}
                message={f.message}
                action={refs(f.evidence)}
              />
            ))}
          {privateAction && (
            <Alert
              type="notice"
              title={'Private action · ' + privateAction.replaceAll('_', ' ')}
              message={
                'No customer message was sent for this turn.' +
                (terminal &&
                typeof terminal === 'object' &&
                'reason' in terminal &&
                typeof terminal.reason === 'string'
                  ? ' ' + terminal.reason
                  : '')
              }
            />
          )}
          <ItemGroup>
            {grades.map((g, i) => (
              <Item
                key={i}
                size="sm"
                title={g.name}
                description={g.reason}
                actions={<Outcome status={g.pass ? 'passed' : 'failed'} />}
                footer={g.evidence.length ? refs(g.evidence) : undefined}
              />
            ))}
            {r.checks
              .filter((c) => !grades.some((g) => g.name === c))
              .map((c) => (
                <Item key={c} size="sm" title={c} description="No verdict" />
              ))}
          </ItemGroup>
          <Separator />
          <DescriptionList
            layout="stacked"
            items={[
              { id: 'goal', term: 'User goal', value: r.goal },
              ...(r.mocks.length
                ? [{ id: 'tools', term: 'Configured stubs', value: <Tags values={r.mocks} /> }]
                : []),
              { id: 'tags', term: 'Tags', value: <Tags values={r.tags} /> },
            ]}
          />
        </aside>
      </div>
    </>
  )
}
