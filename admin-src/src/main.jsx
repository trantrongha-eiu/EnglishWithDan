import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './admin.css'
import './styles/review-grading.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
