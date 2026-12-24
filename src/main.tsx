import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import { App } from './app/App'
import { disableNativeContextMenu } from './app/disableNativeContextMenu'
import { disableNativeSaveShortcut } from './app/disableNativeSaveShortcut'
import { applyFontSizes, readFontSizes } from './features/appearance/font-size'

applyFontSizes(readFontSizes())
disableNativeContextMenu()
disableNativeSaveShortcut()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)

