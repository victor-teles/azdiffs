import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { takeLaunchKeyFromLocation } from './features/session/launch-key.ts'
import { createAppRouter } from './router.tsx'
// Inter (variable weight), bundled: fonts load from the page's own origin.
import '@fontsource-variable/inter/wght.css'
import './styles/app.css'

// Before the router reads the location: move #key=… into storage and out of the address bar.
takeLaunchKeyFromLocation()

const router = createAppRouter()
const container = document.getElementById('app')
if (container === null) throw new Error('Missing #app container')

createRoot(container).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
