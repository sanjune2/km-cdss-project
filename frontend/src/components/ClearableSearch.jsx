import { useRef } from 'react'

export default function ClearableSearch({ value, onChange, ...inputProps }) {
  const input = useRef(null)
  return (
    <div className="workspace-search-field">
      <input ref={input} type="text" {...inputProps} value={value} onChange={event => onChange(event.target.value)} />
      {value && (
        <button type="button" className="workspace-search-clear" aria-label="검색어 지우기"
          onClick={() => {
            input.current?.focus()
            onChange('')
          }}>×</button>
      )}
    </div>
  )
}
