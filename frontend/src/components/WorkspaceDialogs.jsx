import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import './WorkspaceDialogs.css'

const DialogContext = createContext(null)

export function useWorkspaceDialogs() {
  return useContext(DialogContext)
}

export default function WorkspaceDialogs({ children }) {
  const [requests, setRequests] = useState([])
  const dialog = useRef(null)
  const field = useRef(null)
  const request = requests[0]

  useEffect(() => {
    if (!request || dialog.current.open) return
    dialog.current.returnValue = ''
    if (request.kind === 'reason') field.current.value = ''
    dialog.current.showModal()
    if (request.kind === 'copy') field.current.select()
  }, [request])

  const finish = () => {
    if (!request) return
    const accepted = dialog.current.returnValue === 'accept'
    request.resolve(request.kind === 'reason' ? (accepted ? field.current.value.trim() : null) : accepted)
    setRequests(previous => previous.slice(1))
  }

  const api = useMemo(() => {
    const enqueue = (options) => new Promise(resolve => {
      setRequests(previous => [...previous, { ...options, message: String(options.message ?? ''), resolve }])
    })
    return {
      notify: message => enqueue({ kind: 'notice', title: '안내', message }),
      askConfirmation: (message, options) => enqueue({ kind: 'confirm', title: '확인', message, ...options }),
      askReason: (message, options) => enqueue({ kind: 'reason', title: '사유 입력', message, ...options }),
      showCopy: (message, value) => enqueue({ kind: 'copy', title: '초대 링크', message, value }),
    }
  }, [])
  const canCancel = request?.kind === 'confirm' || request?.kind === 'reason'

  return (
    <DialogContext.Provider value={api}>
      {children}
      <dialog ref={dialog} className="app-message-dialog" aria-labelledby="app-message-title"
        aria-describedby={request?.details?.length ? 'app-message-body app-message-details' : 'app-message-body'} onClose={finish}>
        {request && (
          <form method="dialog"
            onSubmit={event => {
              event.preventDefault()
              if (request.kind === 'reason' && !field.current.value.trim()) {
                field.current.focus()
                return
              }
              dialog.current.close('accept')
            }}>
            <h2 id="app-message-title">{request.title}</h2>
            <p id="app-message-body">{request.message}</p>
            {request.details?.length > 0 && (
              <dl id="app-message-details" className="app-message-details">
                {request.details.map(({ label, value }) => (
                  <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>
                ))}
              </dl>
            )}
            {request.kind === 'reason' && (
              <label>사유<textarea ref={field} required rows={3} /></label>
            )}
            {request.kind === 'copy' && (
              <label>초대 링크<input ref={field} type="text" value={request.value} readOnly /></label>
            )}
            <div className="app-message-actions">
              {canCancel && <button type="button" onClick={() => dialog.current.close('cancel')}>취소</button>}
              <button type="submit" className="app-message-primary" data-danger={request.danger || undefined}>
                {request.confirmLabel || '확인'}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </DialogContext.Provider>
  )
}
