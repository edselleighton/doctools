import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { watchInstall } from './platform/install'
import { noteOpen } from './platform/lock'
import { changeAtStart, workOffline } from './platform/offline'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

watchInstall()
if (import.meta.env.PROD) {
  await changeAtStart()
  void workOffline()
}
noteOpen()

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
