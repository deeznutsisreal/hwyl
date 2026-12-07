import { AlertTriangle, Coffee, Inbox, RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-block h-5 w-5 animate-spin rounded-full border-2 border-latte border-t-maroon ${className}`}
      role="status"
      aria-label="Loading"
    />
  )
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 p-6 text-sm text-sepia">
      <Spinner /> {label}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-alert/30 bg-alert/5 p-4 text-sm text-alert">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="flex-1">
        <p className="font-bold">Something went wrong</p>
        <p className="mt-1 text-espresso/80">{message}</p>
      </div>
      {onRetry && (
        <button className="btn-ghost !px-2 !py-1" onClick={onRetry}>
          <RefreshCw className="h-4 w-4" /> Retry
        </button>
      )}
    </div>
  )
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-latte p-8 text-center text-sm text-sepia">
      <Inbox className="h-6 w-6" />
      <p className="font-bold text-roast">{title}</p>
      {children}
    </div>
  )
}

export function FullScreenLoading({ label }: { label: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-roast text-cream">
      <Coffee className="h-10 w-10 animate-pulse text-amber" />
      <p className="font-display text-lg">{label}</p>
    </div>
  )
}

export function FullScreenError({ title, message, onRetry }: { title: string; message: string; onRetry?: () => void }) {
  return (
    <div className="flex h-full items-center justify-center bg-roast p-6">
      <div className="card max-w-lg p-6">
        <h1 className="font-display text-2xl text-maroon">{title}</h1>
        <p className="mt-3 text-sm text-espresso/80">{message}</p>
        {onRetry && (
          <button className="btn-primary mt-5" onClick={onRetry}>
            <RefreshCw className="h-4 w-4" /> Try again
          </button>
        )}
      </div>
    </div>
  )
}
