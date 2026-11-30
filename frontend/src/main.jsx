import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import WorkspaceDialogs from './components/WorkspaceDialogs.jsx'
import { installRequestGuards } from './requestGuards.js'

installRequestGuards()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <WorkspaceDialogs><App /></WorkspaceDialogs>
  </StrictMode>,
)
