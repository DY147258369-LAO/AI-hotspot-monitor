import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

const SCROLL_PREFIX = 'scroll_y:'

function useScrollMemory() {
  const location = useLocation()
  const scrollKey = `${SCROLL_PREFIX}${location.pathname}${location.search}`

  useEffect(() => {
    const saved = sessionStorage.getItem(scrollKey)
    if (saved) {
      const pos = parseInt(saved, 10)
      if (pos > 0) {
        requestAnimationFrame(() => {
          window.scrollTo({ top: pos, behavior: 'instant' })
        })
        return
      }
    }
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [scrollKey])

  useEffect(() => {
    let ticking = false
    const handleScroll = () => {
      if (!ticking) {
        requestAnimationFrame(() => {
          sessionStorage.setItem(scrollKey, String(window.scrollY))
          ticking = false
        })
        ticking = true
      }
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      sessionStorage.setItem(scrollKey, String(window.scrollY))
      window.removeEventListener('scroll', handleScroll)
    }
  }, [scrollKey])
}

export default useScrollMemory