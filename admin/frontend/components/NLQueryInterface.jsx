import React from 'react'
import { adminApi } from '@/lib/api'
import { Button } from '@/components/ui/button'

export default function NLQueryInterface() {
  const [open, setOpen] = React.useState(false)
  const [question, setQuestion] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [result, setResult] = React.useState(null)
  const [suggestions, setSuggestions] = React.useState([])
  const [history, setHistory] = React.useState([])

  React.useEffect(() => {
    if (!open || suggestions.length) return
    adminApi.nlQuerySuggestions().then((response) => setSuggestions(Array.isArray(response?.suggestions) ? response.suggestions : []))
  }, [open, suggestions.length])

  const submitQuestion = async (value = question) => {
    const next = String(value || '').trim()
    if (!next) return
    setLoading(true)
    try {
      const response = await adminApi.nlQuery(next)
      setResult(response)
      setHistory((current) => [next, ...current.filter((item) => item !== next)].slice(0, 5))
      setQuestion(next)
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="fixed bottom-6 right-6 z-40 rounded-full bg-[#1a9e6e] px-5 py-3 text-sm font-semibold text-white shadow-[0_20px_50px_rgba(26,158,110,0.35)]">?? Ask Anything</button>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4" onClick={() => setOpen(false)}>
          <div className="max-h-[85vh] w-full max-w-4xl overflow-hidden rounded-2xl border border-white/10 bg-[#12121f] shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
              <div>
                <h3 className="text-lg font-semibold text-white">Ask Your Security Data</h3>
                <p className="text-sm text-[#9ca3af]">Ask anything in plain English</p>
              </div>
              <Button variant="outline" className="border-white/10 bg-transparent" onClick={() => setOpen(false)}>Close</Button>
            </div>
            <div className="space-y-5 overflow-y-auto p-6">
              <div className="flex gap-3">
                <input value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void submitQuestion() }} placeholder="e.g. Who worked after midnight?" className="flex-1 rounded-xl border border-white/10 bg-[#1b1c2a] px-4 py-3 text-sm text-white outline-none" />
                <Button onClick={() => void submitQuestion()} disabled={loading}>{loading ? 'Querying...' : 'Ask ?'}</Button>
              </div>

              {!result ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {suggestions.map((item) => <button key={item} onClick={() => void submitQuestion(item)} className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-white/80">{item}</button>)}
                  </div>
                  {history.length ? <div className="flex flex-wrap gap-2">{history.map((item) => <button key={item} onClick={() => void submitQuestion(item)} className="rounded-full border border-[#1a9e6e]/30 bg-[#1a9e6e]/10 px-3 py-1.5 text-xs text-[#8cf0c4]">{item}</button>)}</div> : null}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-white/10 bg-[#1a1c29] p-5">
                    <p className="text-base leading-7 text-white">{result.answer}</p>
                    <p className="mt-3 text-xs text-[#8d92a1]">Query: {result.queryExplanation}</p>
                    <div className="mt-4 flex gap-2">
                      <Button variant="outline" className="border-white/10 bg-transparent" onClick={() => navigator.clipboard.writeText(result.answer || '')}>Copy</Button>
                      <Button variant="outline" className="border-white/10 bg-transparent" onClick={() => { setResult(null); setQuestion('') }}>Ask another question</Button>
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#151623] p-4">
                    <p className="mb-3 text-sm text-[#9ca3af]">Showing {result.resultCount} results</p>
                    {Array.isArray(result.rawResults) && result.rawResults.length ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead className="text-left text-[11px] uppercase tracking-[0.08em] text-white/45">
                            <tr>
                              {Object.keys(result.rawResults[0]).map((key) => <th key={key} className="px-3 py-2">{key}</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            {result.rawResults.map((row, index) => <tr key={index} className="border-t border-white/5">{Object.keys(result.rawResults[0]).map((key) => <td key={key} className="px-3 py-2 align-top text-[#d7dae3]">{typeof row[key] === 'object' ? JSON.stringify(row[key]).slice(0, 120) : String(row[key] ?? '')}</td>)}</tr>)}
                          </tbody>
                        </table>
                      </div>
                    ) : <p className="text-sm text-[#9ca3af]">No results found.</p>}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
