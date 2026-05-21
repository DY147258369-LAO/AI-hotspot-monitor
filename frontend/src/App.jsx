import { Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import Dashboard from './pages/Dashboard'
import HotspotList from './pages/HotspotList'
import HotspotDetail from './pages/HotspotDetail'
import SearchResults from './pages/SearchResults'
import Settings from './pages/Settings'

function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/hotspots" element={<HotspotList />} />
        <Route path="/hotspots/:id" element={<HotspotDetail />} />
        <Route path="/search-results" element={<SearchResults />} />
        <Route path="/settings" element={<Settings />} />
      </Routes>
    </Layout>
  )
}

export default App
