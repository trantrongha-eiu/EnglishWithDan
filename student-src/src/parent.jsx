import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import Parent from './pages/Parent.jsx'

// Phụ huynh (/parent.html): its own page, no student-app shell. auth.js has
// already sent visitors to the login page; anyone who isn't a parent goes
// to their own home.
function boot(AS) {
  const user = AS?.getUser()
  if (!user) return
  if (user.role !== 'parent') {
    window.location.replace(AS.isStaff(user) ? '/admin/' : '/app/')
    return
  }
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <Parent user={user} />
    </StrictMode>,
  )
}
boot(window.AuthService)
