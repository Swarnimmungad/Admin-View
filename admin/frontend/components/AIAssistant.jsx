import { useState, useRef, useEffect } from 'react'

export default function AIAssistant({ onClose }) {
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content:
        'Hello! I am your AI security assistant powered by Groq. Ask me about employees, alerts, risk trends, or anything about the platform.',
    },
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const getToken = () =>
    localStorage.getItem('adminToken') || localStorage.getItem('token') || ''

  const send = async () => {
    if (!input.trim() || loading) return
    const userMsg = { role: 'user', content: input.trim() }
    const history = [...messages, userMsg]
    setMessages(history)
    setInput('')
    setLoading(true)

    try {
      const res = await fetch('/api/ai-assistant/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({ messages: history }),
      })
      const data = await res.json()
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: data.message || data.content || data.reply || 'No response received',
        },
      ])
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content:
            '⚠️ AI service temporarily unavailable. Check GROQ_API_KEY in admin/backend/.env',
        },
      ])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div
        style={{
          background: '#1a1a2e',
          padding: '14px 16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <span style={{ color: '#ffffff', fontWeight: 700, fontSize: '0.95rem' }}>🤖 AI Assistant</span>
        <span style={{ color: '#888', fontSize: '0.75rem' }}>Groq llama-3.3-70b</span>
        <button
          onClick={onClose}
          style={{
            background: 'none',
            border: 'none',
            color: '#666',
            cursor: 'pointer',
            fontSize: '1rem',
          }}
        >
          ✕
        </button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '12px' }}>
        {messages.map((message, index) => (
          <div
            key={index}
            style={{
              marginBottom: 10,
              textAlign: message.role === 'user' ? 'right' : 'left',
            }}
          >
            <span
              style={{
                display: 'inline-block',
                padding: '8px 12px',
                borderRadius: 10,
                maxWidth: '85%',
                fontSize: 13,
                lineHeight: 1.5,
                background:
                  message.role === 'user' ? 'rgba(26, 158, 110, 0.2)' : '#1a1a2e',
                color: '#cccccc',
                textAlign: 'left',
              }}
            >
              {message.content}
            </span>
          </div>
        ))}
        {loading && (
          <p style={{ color: '#888', fontSize: 12, fontStyle: 'italic' }}>Thinking...</p>
        )}
        <div ref={bottomRef} />
      </div>

      <div
        style={{
          padding: '12px',
          borderTop: '1px solid rgba(255,255,255,0.06)',
          display: 'flex',
          gap: 8,
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
          placeholder="Ask about employees, alerts, risk trends..."
          style={{
            flex: 1,
            background: '#1e1e32',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 8,
            padding: '8px 12px',
            color: '#ffffff',
            fontSize: 13,
            outline: 'none',
          }}
        />
        <button
          onClick={send}
          disabled={loading}
          style={{
            background: 'linear-gradient(135deg, #1a9e6e, #0d7a54)',
            border: 'none',
            borderRadius: 8,
            color: '#ffffff',
            padding: '8px 14px',
            cursor: loading ? 'not-allowed' : 'pointer',
            fontWeight: 700,
            opacity: loading ? 0.6 : 1,
          }}
        >
          Send
        </button>
      </div>
    </div>
  )
}
