import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import EntranceTest from './pages/EntranceTest.jsx'

// Test đầu vào (/test-dau-vao): its own page, no student-app shell. No
// student.css either: the page keeps the old static page's look
// (tokens/components + entrance-test.css).
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <EntranceTest />
  </StrictMode>,
)
