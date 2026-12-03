import { useEffect } from 'react';

// Marks the page as taken over (e2e waits for it before clicking)
export default function Hydrated({ children }) {
  useEffect(() => { document.documentElement.dataset.hydrated = '1'; }, []);
  return children;
}
