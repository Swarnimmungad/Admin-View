'use client'

import { useEffect, useRef, useState } from 'react'
import { Bot } from 'lucide-react'
import { AppShell } from '@/components/app-shell'
import { adminApi } from '@/lib/api'

interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
}

const SUGGESTED_PROMPTS = [
  'Show me employees with high risk scores',
  'Summarize recent threat alerts',
  'Which employees breached the ITS threshold today?',
  'Explain how the ITS scoring system works',
  'Show recent audit trail activity',
  'Are there any active workspace access requests?',
]

export default function AIAssistantPage() {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '0',
      role: 'assistant',
      content:
        "Hello! I'm your AI security assistant powered by Groq LLaMA-3.3-70b. I can help you analyze employee risk profiles, review alerts, understand ITS scores, and navigate the AdminView platform. What would you like to know?",
      timestamp: new Date(),
    },
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [temporarilyUnavailable, setTemporarilyUnavailable] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  async function sendMessage(text?: string) {
    const content = text || input.trim()
    if (!content || loading || temporarilyUnavailable) return
    setInput('')

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      content,
      timestamp: new Date(),
    }
    setMessages((prev) => [...prev, userMsg])
    setLoading(true)

    try {
      const data = await adminApi.aiAssistantChat({
        message: content,
        context: 'admin_dashboard',
      })
      if (data.rateLimited || data.cooldownActive) {
        setTemporarilyUnavailable(true)
      }
      const reply = data.reply || data.message || data.content || 'No response received.'

      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: reply,
          timestamp: new Date(),
        },
      ])
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content:
            'Sorry, I could not connect to the AI service. Please check that the admin backend is running.',
          timestamp: new Date(),
        },
      ])
    } finally {
      setLoading(false)
    }
  }

  const showSuggested = messages.length === 1

  return (
    <AppShell>
      <div className="flex h-[calc(100vh-7rem)] flex-col overflow-hidden rounded-2xl border border-white/8 bg-[#12121a]">
        <div className="border-b border-white/8 px-6 py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="flex items-center gap-2 text-xl font-bold text-white">
                <Bot className="h-5 w-5 text-purple-300" /> AI Assistant
              </h1>
              <p className="mt-0.5 text-xs text-white/40">
                Powered by Groq LLaMA-3.3-70b
              </p>
            </div>
            <button
              onClick={() => setMessages([messages[0]])}
              className="rounded-lg border border-white/8 px-3 py-1.5 text-xs text-white/30 transition-colors hover:border-white/15 hover:text-white/60"
            >
              Clear chat
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
          {messages.map((msg) => (
            <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {msg.role === 'assistant' ? (
                <div className="mr-3 mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border border-purple-500/30 bg-purple-500/20 text-sm text-purple-200">
                  ?
                </div>
              ) : null}

              <div
                className={`max-w-[75%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'rounded-br-sm bg-blue-600 text-white'
                    : 'rounded-bl-sm border border-white/8 bg-[#1a1a26] text-white/90'
                }`}
              >
                {msg.content}
                <div className={`mt-1.5 text-xs ${msg.role === 'user' ? 'text-blue-200/60' : 'text-white/30'}`}>
                  {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
            </div>
          ))}

          {loading ? (
            <div className="flex justify-start">
              <div className="mr-3 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border border-purple-500/30 bg-purple-500/20 text-sm text-purple-200">
                ?
              </div>
              <div className="rounded-2xl rounded-bl-sm border border-white/8 bg-[#1a1a26] px-4 py-3">
                <div className="flex gap-1">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-1.5 w-1.5 animate-bounce rounded-full bg-white/40"
                      style={{ animationDelay: `${i * 0.15}s` }}
                    />
                  ))}
                </div>
              </div>
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        {showSuggested ? (
          <div className="px-6 pb-3">
            <p className="mb-2 text-xs text-white/30">Suggested</p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => sendMessage(prompt)}
                  className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-white/50 transition-all hover:border-white/25 hover:text-white"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="px-6 pb-6 pt-2">
          {temporarilyUnavailable ? (
            <div className="mb-3 rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
              AI Assistant is temporarily unavailable right now. Please try again after a few hours.
            </div>
          ) : null}
          <div className="flex items-end gap-3 rounded-2xl border border-white/10 bg-[#1a1a26] px-4 py-3 transition-colors focus-within:border-white/20">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void sendMessage()
                }
              }}
              placeholder="Ask about employees, alerts, risk trends..."
              rows={1}
              disabled={temporarilyUnavailable}
              className="max-h-32 flex-1 resize-none overflow-y-auto bg-transparent text-sm text-white placeholder-white/25 outline-none"
              style={{ scrollbarWidth: 'none' }}
            />
            <button
              onClick={() => void sendMessage()}
              disabled={!input.trim() || loading || temporarilyUnavailable}
              className="rounded-xl bg-blue-600 px-4 py-1.5 text-sm text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-30"
            >
              Send
            </button>
          </div>
          <p className="mt-2 text-center text-xs text-white/20">
            Press Enter to send · Shift+Enter for new line
          </p>
        </div>
      </div>
    </AppShell>
  )
}
