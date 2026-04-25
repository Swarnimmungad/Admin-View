'use client'

import { useEffect, useRef, useState } from 'react'
import {
  Bot,
  BrainCircuit,
  ChevronDown,
  Database,
  Search,
  Shield,
  Sparkles,
  Wand2,
} from 'lucide-react'
import { AppShell } from '@/components/app-shell'
import { adminApi } from '@/lib/api'

type AssistantMode = 'assistant' | 'data'

type QueryResult = {
  answer: string
  queryExplanation?: string
  rawResults?: any[]
  resultCount?: number
}

interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
  mode?: AssistantMode
  queryExplanation?: string
  rawResults?: any[]
  resultCount?: number
}

const GENERAL_PROMPTS = [
  'Summarize recent threat alerts across the workspace',
  'Explain how the ITS scoring system works',
  'What does AI Guard Mode do for off-hours monitoring?',
  'How should I investigate a sudden DNA mismatch warning?',
]

const DATA_PROMPTS = [
  'Which employees worked after midnight this week?',
  'Who has the highest ITS Score today?',
  'Show employees with browser exfiltration risk',
  'List all collusion alerts from the last 7 days',
]

const DATA_QUERY_HINTS = [
  /\bwho\b/i,
  /\bwhich\b/i,
  /\bshow\b/i,
  /\blist\b/i,
  /\bfind\b/i,
  /\bhow many\b/i,
  /\bcount\b/i,
  /\btop\b/i,
  /\blast\b/i,
  /\btoday\b/i,
  /\bthis week\b/i,
  /\bthis month\b/i,
  /\bemployee\b/i,
  /\baudit\b/i,
  /\balert\b/i,
  /\bscore\b/i,
  /\bcollusion\b/i,
  /\bshutdown\b/i,
  /\bUSB\b/i,
  /\bbrowser\b/i,
]

function shouldUseDataQuery(prompt: string) {
  const trimmed = prompt.trim()
  if (!trimmed) return false
  return DATA_QUERY_HINTS.some((pattern) => pattern.test(trimmed))
}

function formatTime(value: Date) {
  return value.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function summariseResultCount(count?: number) {
  if (typeof count !== 'number') return ''
  if (count === 0) return 'No matching records returned'
  if (count === 1) return '1 record returned'
  return `${count} records returned`
}

export default function AIAssistantPage() {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'intro',
      role: 'assistant',
      mode: 'assistant',
      content:
        "Welcome in. I can handle two kinds of work here: explain the platform and investigate live security data. Ask naturally — if your question needs real database evidence, I'll switch into data-backed mode automatically and show the supporting results below the answer.",
      timestamp: new Date(),
    },
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [temporarilyUnavailable, setTemporarilyUnavailable] = useState(false)
  const [expandedMessageIds, setExpandedMessageIds] = useState<Record<string, boolean>>({})
  const [history, setHistory] = useState<string[]>([])
  const bottomRef = useRef<HTMLDivElement>(null)
  const isEmptyConversation = messages.length === 1 && messages[0]?.id === 'intro' && !loading
  const panelHeightClass = isEmptyConversation ? 'min-h-[760px]' : 'h-[calc(100vh-8rem)]'

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const cached = JSON.parse(window.localStorage.getItem('admin-ai-history') || '[]')
      if (Array.isArray(cached)) {
        setHistory(cached.filter((item) => typeof item === 'string').slice(0, 5))
      }
    } catch {
      // ignore corrupted local state
    }
  }, [])


  const persistHistory = (next: string[]) => {
    setHistory(next)
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('admin-ai-history', JSON.stringify(next))
    }
  }

  const appendAssistantMessage = (payload: QueryResult & { mode: AssistantMode }) => {
    setMessages((prev) => [
      ...prev,
      {
        id: `${Date.now()}-assistant`,
        role: 'assistant',
        mode: payload.mode,
        content: payload.answer,
        queryExplanation: payload.queryExplanation,
        rawResults: Array.isArray(payload.rawResults) ? payload.rawResults : [],
        resultCount: payload.resultCount,
        timestamp: new Date(),
      },
    ])
  }

  async function sendMessage(text?: string) {
    const content = String(text || input).trim()
    if (!content || loading || temporarilyUnavailable) return

    setInput('')
    const userMessage: Message = {
      id: `${Date.now()}-user`,
      role: 'user',
      content,
      timestamp: new Date(),
    }
    setMessages((prev) => [...prev, userMessage])
    setLoading(true)

    try {
      const useDataQuery = shouldUseDataQuery(content)

      if (useDataQuery) {
        try {
          const response = await adminApi.nlQuery(content)
          appendAssistantMessage({
            mode: 'data',
            answer: response.answer,
            queryExplanation: response.queryExplanation,
            rawResults: response.rawResults,
            resultCount: response.resultCount,
          })
        } catch {
          const response = await adminApi.aiAssistantChat({
            message: content,
            context: 'admin_dashboard',
          })
          if (response.rateLimited || response.cooldownActive) {
            setTemporarilyUnavailable(true)
          }
          appendAssistantMessage({
            mode: 'assistant',
            answer: response.reply || response.message || response.content || 'No response received.',
            queryExplanation: 'Assistant fallback from the live guidance path',
            rawResults: [],
            resultCount: 0,
          })
        }
      } else {
        const response = await adminApi.aiAssistantChat({
          message: content,
          context: 'admin_dashboard',
        })
        if (response.rateLimited || response.cooldownActive) {
          setTemporarilyUnavailable(true)
        }
        appendAssistantMessage({
          mode: 'assistant',
          answer: response.reply || response.message || response.content || 'No response received.',
          queryExplanation: 'Conversational guidance from the Admin View assistant',
          rawResults: [],
          resultCount: 0,
        })
      }

      const nextHistory = [content, ...history.filter((item) => item !== content)].slice(0, 5)
      persistHistory(nextHistory)
    } catch (error: any) {
      appendAssistantMessage({
        mode: 'assistant',
        answer:
          error?.message?.includes('not permitted')
            ? 'I blocked that request for safety. Try asking the same question in a narrower, audit-focused way.'
            : 'I could not complete that request just now. Please make sure the admin backend and AI services are available.',
        queryExplanation: 'Assistant fallback',
        rawResults: [],
        resultCount: 0,
      })
    } finally {
      setLoading(false)
    }
  }

  const clearConversation = () => {
    setMessages((prev) => [prev[0]])
    setExpandedMessageIds({})
  }

  const toggleExpanded = (messageId: string) => {
    setExpandedMessageIds((current) => ({ ...current, [messageId]: !current[messageId] }))
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <section className="relative overflow-hidden rounded-[28px] border border-white/10 bg-[radial-gradient(circle_at_top_left,_rgba(99,102,241,0.18),_transparent_32%),radial-gradient(circle_at_top_right,_rgba(16,185,129,0.12),_transparent_28%),linear-gradient(135deg,_#11121c_0%,_#181a28_55%,_#11131d_100%)] px-6 py-7 shadow-[0_30px_80px_rgba(6,10,24,0.55)] lg:px-8">
          <div className="absolute inset-y-0 right-0 w-64 bg-[radial-gradient(circle,_rgba(56,189,248,0.12),_transparent_60%)] blur-3xl" />
          <div className="relative grid gap-6 lg:grid-cols-[1.3fr_0.8fr] lg:items-end">
            <div>
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan-200">
                <Sparkles className="h-3.5 w-3.5" /> Unified AI Workspace
              </div>
              <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-[2.6rem]">
                AI Assistant
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-300 sm:text-base">
                One place for live investigation, evidence-backed querying, and fast security guidance. Ask naturally — we will automatically choose between conversational assistance and data-backed analysis.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4 backdrop-blur">
                <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-200">
                  <Bot className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium text-white">Conversation</p>
                <p className="mt-1 text-xs leading-6 text-slate-400">Platform guidance, risk explanations, and workflow help.</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4 backdrop-blur">
                <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-200">
                  <Database className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium text-white">Evidence-backed</p>
                <p className="mt-1 text-xs leading-6 text-slate-400">Structured queries against security collections when needed.</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4 backdrop-blur">
                <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-200">
                  <Shield className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium text-white">Safe by design</p>
                <p className="mt-1 text-xs leading-6 text-slate-400">Raw results stay expandable and risky query operators remain blocked.</p>
              </div>
            </div>
          </div>
        </section>

        <div className="grid gap-6 xl:grid-cols-[1.45fr_0.75fr]">
          <section className={`flex ${panelHeightClass} flex-col overflow-hidden rounded-[28px] border border-white/10 bg-[linear-gradient(180deg,_rgba(18,19,31,0.98)_0%,_rgba(14,15,25,0.98)_100%)] shadow-[0_30px_80px_rgba(0,0,0,0.35)]`}>
            <div className="border-b border-white/8 px-6 py-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="flex items-center gap-3 text-2xl font-semibold text-white">
                    <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-200 shadow-[0_0_30px_rgba(139,92,246,0.25)]">
                      <BrainCircuit className="h-5 w-5" />
                    </div>
                    Ask your security workspace
                  </h2>
                  <p className="mt-2 text-sm text-slate-400">
                    Natural language in, the right analysis path out.
                  </p>
                </div>
                <button
                  onClick={clearConversation}
                  className="rounded-full border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-slate-300 transition hover:border-white/20 hover:bg-white/[0.06] hover:text-white"
                >
                  Clear chat
                </button>
              </div>
            </div>

            <div className={`${isEmptyConversation ? 'min-h-[320px]' : 'flex-1'} space-y-5 overflow-y-auto px-6 py-6`}>
              {messages.map((message) => {
                const hasRawResults = Array.isArray(message.rawResults) && message.rawResults.length > 0
                const expanded = !!expandedMessageIds[message.id]
                return (
                  <div key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    {message.role === 'assistant' ? (
                      <div className="mr-3 mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-violet-400/25 bg-violet-500/10 text-violet-100 shadow-[0_0_24px_rgba(168,85,247,0.2)]">
                        {message.mode === 'data' ? <Database className="h-4.5 w-4.5" /> : <Bot className="h-4.5 w-4.5" />}
                      </div>
                    ) : null}

                    <div
                      className={`max-w-[82%] rounded-[24px] px-5 py-4 text-sm leading-7 ${
                        message.role === 'user'
                          ? 'rounded-br-md bg-[linear-gradient(135deg,_#2563eb_0%,_#4f46e5_100%)] text-white shadow-[0_18px_35px_rgba(37,99,235,0.28)]'
                          : 'flex min-h-[245px] flex-col justify-between rounded-bl-md border border-white/10 bg-[linear-gradient(180deg,_rgba(26,28,42,0.96)_0%,_rgba(19,21,31,0.98)_100%)] text-slate-100'
                      }`}
                    >
                      {message.role === 'assistant' ? (
                        <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-slate-400">
                          <span className={`rounded-full px-2.5 py-1 ${message.mode === 'data' ? 'bg-emerald-500/10 text-emerald-200' : 'bg-violet-500/10 text-violet-200'}`}>
                            {message.mode === 'data' ? 'Data-backed' : 'Assistant'}
                          </span>
                          {message.queryExplanation ? <span>{message.queryExplanation}</span> : null}
                        </div>
                      ) : null}

                      <div className="whitespace-pre-wrap">{message.content}</div>

                      {message.role === 'assistant' ? (
                        <>
                          {(message.resultCount || message.queryExplanation) && (
                            <div className="mt-4 rounded-2xl border border-white/8 bg-black/20 px-4 py-3 text-xs text-slate-300">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <p className="font-medium text-white/90">{message.mode === 'data' ? 'Evidence summary' : 'Response type'}</p>
                                  <p className="mt-1 text-slate-400">
                                    {message.mode === 'data'
                                      ? `${summariseResultCount(message.resultCount)}${message.queryExplanation ? ` · ${message.queryExplanation}` : ''}`
                                      : 'Guidance answer generated from live assistant context.'}
                                  </p>
                                </div>
                                {hasRawResults ? (
                                  <button
                                    onClick={() => toggleExpanded(message.id)}
                                    className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-white/20 hover:bg-white/[0.08]"
                                  >
                                    Raw results
                                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          )}

                          {hasRawResults && expanded ? (
                            <div className="mt-4 overflow-hidden rounded-2xl border border-white/8 bg-[#11131d]">
                              <div className="overflow-x-auto">
                                <table className="min-w-full text-left text-xs text-slate-200">
                                  <thead className="bg-white/[0.04] text-[10px] uppercase tracking-[0.18em] text-slate-400">
                                    <tr>
                                      {Object.keys(message.rawResults?.[0] || {}).map((key) => (
                                        <th key={key} className="px-4 py-3 font-medium">
                                          {key}
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {message.rawResults?.map((row, index) => (
                                      <tr key={`${message.id}-row-${index}`} className="border-t border-white/6">
                                        {Object.keys(message.rawResults?.[0] || {}).map((key) => (
                                          <td key={`${message.id}-${index}-${key}`} className="px-4 py-3 align-top text-slate-300">
                                            {typeof row[key] === 'object'
                                              ? JSON.stringify(row[key]).slice(0, 160)
                                              : String(row[key] ?? '')}
                                          </td>
                                        ))}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          ) : null}
                        </>
                      ) : null}

                      <div className={`mt-3 text-xs ${message.role === 'user' ? 'text-blue-100/70' : 'text-slate-500'}`}>
                        {formatTime(message.timestamp)}
                      </div>
                    </div>
                  </div>
                )
              })}

              {isEmptyConversation ? (
                <div className="flex min-h-[280px] items-center justify-center">
                  <div className="w-full max-w-2xl rounded-[28px] border border-white/10 bg-[linear-gradient(180deg,_rgba(20,22,34,0.96)_0%,_rgba(15,16,26,0.98)_100%)] p-6 text-center shadow-[0_20px_45px_rgba(0,0,0,0.28)]">
                    <div className="mx-auto mb-4 inline-flex h-14 w-14 items-center justify-center rounded-3xl bg-violet-500/12 text-violet-200 shadow-[0_0_30px_rgba(139,92,246,0.18)]">
                      <Sparkles className="h-6 w-6" />
                    </div>
                    <h3 className="text-xl font-semibold text-white">Start with a real investigation question</h3>
                    <p className="mx-auto mt-2 max-w-xl text-sm leading-7 text-slate-400">
                      This area should help you move immediately, not sit empty. Pick one of these common prompts and we will route it through the right assistant path.
                    </p>
                    <div className="mt-6 flex flex-wrap justify-center gap-2">
                      {[...GENERAL_PROMPTS.slice(0, 2), ...DATA_PROMPTS.slice(0, 3)].map((prompt) => (
                        <button
                          key={prompt}
                          onClick={() => void sendMessage(prompt)}
                          className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-slate-200 transition hover:border-white/20 hover:bg-white/[0.08]"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {loading ? (
                <div className="flex justify-start">
                  <div className="mr-3 mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-violet-400/25 bg-violet-500/10 text-violet-100">
                    <Wand2 className="h-4.5 w-4.5" />
                  </div>
                  <div className="rounded-[24px] rounded-bl-md border border-white/10 bg-[linear-gradient(180deg,_rgba(26,28,42,0.96)_0%,_rgba(19,21,31,0.98)_100%)] px-5 py-4">
                    <div className="mb-3 flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-slate-400">
                      <Search className="h-3.5 w-3.5" /> Querying your security data
                    </div>
                    <div className="flex gap-1.5">
                      {[0, 1, 2].map((index) => (
                        <div
                          key={index}
                          className="h-2 w-2 animate-bounce rounded-full bg-violet-200/60"
                          style={{ animationDelay: `${index * 0.16}s` }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              <div ref={bottomRef} />
            </div>

            <div className="border-t border-white/8 px-6 py-5">
              {temporarilyUnavailable ? (
                <div className="mb-4 rounded-2xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
                  AI Assistant is temporarily unavailable right now. Please try again after a few hours.
                </div>
              ) : null}

              <div className="rounded-[26px] border border-white/10 bg-[linear-gradient(180deg,_rgba(25,26,37,0.96)_0%,_rgba(17,18,27,0.98)_100%)] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
                <textarea
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      void sendMessage()
                    }
                  }}
                  placeholder="Ask naturally — for example: Who worked after midnight this week?"
                  rows={3}
                  disabled={temporarilyUnavailable}
                  className="w-full resize-none bg-transparent px-3 py-2 text-sm leading-7 text-white outline-none placeholder:text-slate-500"
                />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/8 px-2 pt-3">
                  <p className="text-xs text-slate-500">
                    We automatically choose conversational or data-backed mode.
                  </p>
                  <button
                    onClick={() => void sendMessage()}
                    disabled={!input.trim() || loading || temporarilyUnavailable}
                    className="inline-flex items-center gap-2 rounded-full bg-[linear-gradient(135deg,_#2563eb_0%,_#7c3aed_100%)] px-5 py-2.5 text-sm font-medium text-white shadow-[0_16px_30px_rgba(79,70,229,0.28)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    Ask Assistant
                    <Sparkles className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          </section>

          <aside className={`flex ${panelHeightClass} flex-col gap-6`}>
            <div className="rounded-[28px] border border-white/10 bg-[linear-gradient(180deg,_rgba(18,19,31,0.96)_0%,_rgba(14,15,24,0.96)_100%)] p-5 shadow-[0_20px_50px_rgba(0,0,0,0.28)]">
              <div className="mb-4 flex items-center gap-3">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-cyan-500/10 text-cyan-200">
                  <Search className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-white">Quick starts</h3>
                  <p className="text-sm text-slate-400">Use these to kick off either guidance or live data lookup.</p>
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-violet-300">Platform guidance</p>
                  <div className="flex flex-wrap gap-2">
                    {GENERAL_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        onClick={() => void sendMessage(prompt)}
                        className="rounded-full border border-violet-400/15 bg-violet-400/8 px-3 py-2 text-xs text-violet-100 transition hover:border-violet-300/30 hover:bg-violet-400/12"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-emerald-300">Security data queries</p>
                  <div className="flex flex-wrap gap-2">
                    {DATA_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        onClick={() => void sendMessage(prompt)}
                        className="rounded-full border border-emerald-400/15 bg-emerald-400/8 px-3 py-2 text-xs text-emerald-100 transition hover:border-emerald-300/30 hover:bg-emerald-400/12"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-[28px] border border-white/10 bg-[linear-gradient(180deg,_rgba(18,19,31,0.96)_0%,_rgba(14,15,24,0.96)_100%)] p-5 shadow-[0_20px_50px_rgba(0,0,0,0.28)]">
              <h3 className="text-lg font-semibold text-white">Recent questions</h3>
              <p className="mt-1 text-sm text-slate-400">Pick up where you left off.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {history.length ? (
                  history.map((item) => (
                    <button
                      key={item}
                      onClick={() => void sendMessage(item)}
                      className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-slate-200 transition hover:border-white/20 hover:bg-white/[0.08]"
                    >
                      {item}
                    </button>
                  ))
                ) : (
                  <p className="text-sm text-slate-500">No saved questions yet.</p>
                )}
              </div>
            </div>

            <div className="flex-1 rounded-[28px] border border-white/10 bg-[linear-gradient(180deg,_rgba(18,19,31,0.96)_0%,_rgba(14,15,24,0.96)_100%)] p-5 shadow-[0_20px_50px_rgba(0,0,0,0.28)]">
              <h3 className="text-lg font-semibold text-white">How it works</h3>
              <div className="mt-4 grid h-[calc(100%-2.75rem)] content-start gap-3 text-sm text-slate-300">
                <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-4">
                  <p className="font-medium text-white">1. We inspect the request type</p>
                  <p className="mt-1 text-slate-400">Fact-finding questions go through the query pipeline. Strategy questions stay conversational.</p>
                </div>
                <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-4">
                  <p className="font-medium text-white">2. Evidence stays transparent</p>
                  <p className="mt-1 text-slate-400">Whenever a data-backed answer is used, raw records are available on demand right below the reply.</p>
                </div>
                <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-4">
                  <p className="font-medium text-white">3. Unsafe queries stay blocked</p>
                  <p className="mt-1 text-slate-400">Collection allowlists and blocked Mongo operators keep the assistant query-safe.</p>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </AppShell>
  )
}
