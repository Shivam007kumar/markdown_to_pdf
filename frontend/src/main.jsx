import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <React.Suspense fallback={<p role="status" className="p-6 text-slate-600">Opening document…</p>}>
      <App />
    </React.Suspense>
  </React.StrictMode>,
)
