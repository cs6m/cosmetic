import { Component, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { installChunkRecovery } from './lib/recoverChunk.js'

installChunkRecovery()

class AppErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="grid min-h-dvh place-items-center bg-cream px-6 text-center">
        <section role="alert" className="max-w-sm rounded-3xl bg-white p-6 text-[#3a2923] shadow-sm">
          <h1 className="text-xl font-semibold">تعذر تحميل الصفحة · Page could not load</h1>
          <p className="mt-3 text-sm">تحقق من الاتصال وأعد تحميل الصفحة. Check your connection and reload.</p>
          <button type="button" className="mt-5 rounded-full bg-[#392b25] px-6 py-3 text-white" onClick={() => window.location.reload()}>
            إعادة التحميل · Reload
          </button>
        </section>
      </main>
    )
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AppErrorBoundary><App /></AppErrorBoundary>
  </StrictMode>,
)
