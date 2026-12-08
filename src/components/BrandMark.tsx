import { useId } from 'react'

export function BrandMark({ small = false }: { small?: boolean }) {
  const maskId = useId()
  return (
    <div className={small ? 'brand-mark brand-mark-small' : 'brand-mark'} aria-label="DayDayOS">
      <svg viewBox="0 0 32 32" width="100%" height="100%" fill="none" aria-hidden="true">
        <defs>
          <mask id={maskId}>
            <rect width="32" height="32" fill="#fff" />
            <path d="M8.5 9 H14 C19.2467 9 23.5 13.2533 23.5 18.5 C23.5 23.7467 19.2467 28 14 28 H8.5 C6.567 28 5 26.433 5 24.5 V12.5 C5 10.567 6.567 9 8.5 9 Z" fill="#000" />
          </mask>
        </defs>
        <path mask={`url(#${maskId})`} d="M12.5 6.5 H17.5 C21.9183 6.5 25.5 10.0817 25.5 14.5 C25.5 18.9183 21.9183 22.5 17.5 22.5 H12.5 C11.3954 22.5 10.5 21.6046 10.5 20.5 V8.5 C10.5 7.39543 11.3954 6.5 12.5 6.5 Z" fill="currentColor" fillOpacity="0.46" />
        <path fillRule="evenodd" clipRule="evenodd" d="M8.5 10.5 H14 C18.4183 10.5 22 14.0817 22 18.5 C22 22.9183 18.4183 26.5 14 26.5 H8.5 C7.39543 26.5 6.5 25.6046 6.5 24.5 V12.5 C6.5 11.3954 7.39543 10.5 8.5 10.5 Z M9.7 14.2 C9.7 13.5373 10.2373 13 10.9 13 C11.5627 13 12.1 13.5373 12.1 14.2 V22.8 C12.1 23.4627 11.5627 24 10.9 24 C10.2373 24 9.7 23.4627 9.7 22.8 V14.2 Z M16.4 20.7 C17.615 20.7 18.6 19.715 18.6 18.5 C18.6 17.285 17.615 16.3 16.4 16.3 C15.185 16.3 14.2 17.285 14.2 18.5 C14.2 19.715 15.185 20.7 16.4 20.7 Z" fill="currentColor" />
      </svg>
    </div>
  )
}

