
import { useWorkspaceDialogs } from '../components/WorkspaceDialogs'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import WorkspaceIcon from '../components/WorkspaceIcon'
import './Today.css'


const statusLabels = {
  REGISTERED: '접수', WAITING: '대기', IN_PROGRESS: '진료 중',
  COMPLETED: '완료', CANCELLED: '접수 취소', INTERRUPTED: '중단',
}
const statusTones = { WAITING: 'pending', IN_PROGRESS: 'positive', COMPLETED: 'positive', INTERRUPTED: 'neutral' }
const summaryFilters = [
  { status: 'all', label: '전체 접수' },
  { status: 'WAITING', label: '상담 대기' },
  { status: 'IN_PROGRESS', label: '진료 중' },
  { status: 'COMPLETED', label: '완료' },
]

export default function Today({ currentRole, onOpenChat }) {
  const { key } = useLocation()
  return <TodayWorkspace key={key} currentRole={currentRole} onOpenChat={onOpenChat} />
}

function TodayWorkspace({ currentRole, onOpenChat }) {
  const { notify, askReason } = useWorkspaceDialogs()
  const navigate = useNavigate()
  const [patients, setPatients] = useState([])
  const [summaryFilter, setSummaryFilter] = useState('all')
  const [startedVisit, setStartedVisit] = useState(null)
  useEffect(() => {
    if (!startedVisit) return
    const timer = setTimeout(() => setStartedVisit(null), 1000)
    return () => clearTimeout(timer)
  }, [startedVisit])
  const [visitsLoaded, setVisitsLoaded] = useState(false)
  const [visitsError, setVisitsError] = useState('')
  const [retryingVisits, setRetryingVisits] = useState(false)
  const [pendingCancellation, setPendingCancellation] = useState(null)
  const [cancelReason, setCancelReason] = useState('')
  const cancelDialog = useRef(null)
  const visitsController = useRef(null)
  const visitsRequest = useRef(0)
  const appliedVisitsRequest = useRef(0)

  const loadVisits = async () => {
    const signal = visitsController.current?.signal
    if (!signal || signal.aborted) return
    const request = ++visitsRequest.current
    try {
      const response = await fetch('/api/visits?scope=all&includePreviousActive=true', { credentials: 'include', signal })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error?.message || '접수 현황을 불러오지 못했습니다.')
      if (signal.aborted || request < appliedVisitsRequest.current) return
      appliedVisitsRequest.current = request
      setPatients(data.records || [])
      setVisitsLoaded(true)
      setVisitsError('')
    } catch (error) {
      if (signal.aborted || request < appliedVisitsRequest.current) return
      appliedVisitsRequest.current = request
      console.error('접수 현황 조회 오류:', error)
      setVisitsError('접수 현황을 불러오지 못했습니다.')
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    visitsController.current = controller
    loadVisits()
    const timer = setInterval(loadVisits, 5000)
    return () => {
      clearInterval(timer)
      controller.abort()
    }
  }, [])

  const retryVisits = async () => {
    setRetryingVisits(true)
    await loadVisits()
    setRetryingVisits(false)
  }

  const activePatients = patients.filter(patient => !['COMPLETED', 'CANCELLED'].includes(patient.status))
  const todayPatients = patients.filter(patient => patient.isToday !== false)
  const summary = summaryFilters.map(filter => ({
    ...filter,
    visits: filter.status === 'all' ? todayPatients : todayPatients.filter(visit => visit.status === filter.status),
  }))
  const selectedSummary = summary.find(filter => filter.status === summaryFilter)
  const displayedPatients = selectedSummary?.visits ?? activePatients

  const changeVisitStatus = async (visitId, action, reason = null) => {
    try {
      const response = await fetch(`/api/visits/${visitId}/status`, {
        method: 'PATCH', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason, consultation: null }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error?.message || '상태 변경에 실패했습니다.')
      if (action === 'START' && data.record?.status === 'IN_PROGRESS') {
        setPatients(previous => previous.map(visit => visit.id === visitId ? { ...visit, ...data.record } : visit))
        setStartedVisit({ id: visitId })
      }
      await loadVisits()
    } catch (error) {
      console.error('방문 상태 변경 오류:', error)
      notify(error.message)
    }
  }

  const startConsultation = id => changeVisitStatus(id, 'START')
  const cancelConsultation = async id => {
    const reason = await askReason('상담 시작 오처리 정정 사유를 입력하세요. 실제 상담 내용이 저장된 경우에는 정정할 수 없습니다.')
    if (reason?.trim()) changeVisitStatus(id, 'CORRECT_START', reason.trim())
  }
  const cancelReception = patient => {
    setPendingCancellation(patient)
    setCancelReason('')
    cancelDialog.current.showModal()
  }
  const confirmCancellation = event => {
    event.preventDefault()
    const reason = cancelReason.trim()
    if (!pendingCancellation || !reason) return
    changeVisitStatus(pendingCancellation.id, 'CANCEL', reason)
    cancelDialog.current.close()
  }
  const resumeConsultation = async id => {
    const reason = await askReason('진료 재개 사유를 입력해 주세요.')
    if (reason?.trim()) changeVisitStatus(id, 'RESUME', reason.trim())
  }


  return (
    <div className="today-page workspace-page">
      <div className="today-heading">
        <h2 className="workspace-title">오늘의 업무</h2>
        <span className="today-date"><WorkspaceIcon name="calendar" />{new Date().toLocaleDateString('ko-KR', {
          year: 'numeric', month: 'long', day: 'numeric', weekday: 'long',
        })}</span>
      </div>

      <div className="today-summary" role="group" aria-label="오늘 접수 상태별 환자 조회">
        {summary.map(({ status, label, visits }) => (
          <button key={status} type="button" className="summary-card"
            aria-pressed={summaryFilter === status} aria-controls="today-patient-list" disabled={!visitsLoaded}
            onClick={() => setSummaryFilter(current => current === status ? null : status)}>
            <span>{label}</span>
            <strong>{visitsLoaded ? `${visits.length}명` : '—'}</strong>
          </button>
        ))}
      </div>

      <div className="today-dashboard">
      <div className="today-primary">
      <section className="today-section" id="today-patient-list" aria-labelledby="today-patient-heading">
        <h3 className="workspace-section-title" id="today-patient-heading" aria-live="polite">
          <WorkspaceIcon name="person" />{selectedSummary ? `오늘의 ${selectedSummary.label} 환자 목록` : '상담 대기·진행 환자 목록'}
        </h3>
        {visitsError && (
          <div className="today-visit-error">
            <p role="status">{visitsError}{visitsLoaded && ' 마지막으로 조회한 현황을 표시하고 있습니다.'}</p>
            <button type="button" onClick={retryVisits} disabled={retryingVisits}>
              {retryingVisits ? '조회 중…' : '다시 조회'}
            </button>
          </div>
        )}

        <div className="workspace-table-scroll">
        <table className="patient-table workspace-record-table">
          <thead>
            <tr>
              <th>접수 시간</th>
              <th>환자명</th>
              <th>상태</th>
              <th>담당자</th>
              <th>작업</th>
            </tr>
          </thead>
          <tbody>
            {!visitsError && (!visitsLoaded || displayedPatients.length === 0) && (
              <tr>
                <td colSpan={5} className="today-visit-empty">
                  <span role="status">{!visitsLoaded ? '접수 현황을 불러오는 중입니다.'
                    : selectedSummary ? '해당 상태의 환자가 없습니다.' : '현재 대기·진행 중인 환자가 없습니다.'}</span>
                </td>
              </tr>
            )}
            {displayedPatients.map((patient) => (
              <tr key={patient.id} className={patient.status === 'IN_PROGRESS' ? 'visit-in-progress' : undefined}
                data-just-started={patient.status === 'IN_PROGRESS' && startedVisit?.id === patient.id ? 'true' : undefined}>
                <td>{patient.registeredAt ? new Date(patient.registeredAt).toLocaleString('ko-KR', {
                  timeZone: 'Asia/Seoul',
                  ...(patient.isToday === false ? { month: 'long', day: 'numeric' } : {}),
                  hour: '2-digit', minute: '2-digit',
                }) : '-'}</td>
                <td>{patient.patientName}</td>
                <td>
                  <span className="workspace-status" data-tone={statusTones[patient.status] || 'neutral'}>
                    {statusLabels[patient.status] || patient.status}
                  </span>
                </td>
                <td>{patient.doctorName || '-'}</td>
                <td>
                  <div className="patient-actions">
                    {patient.status === 'WAITING' && currentRole !== 'desk' && (
                      <button onClick={() => startConsultation(patient.id)}>
                        상담 시작
                      </button>
                    )}

                    {patient.status === 'REGISTERED' && currentRole === 'desk' && (
                      <button onClick={() => changeVisitStatus(patient.id, 'REGISTER_WAITING')}>대기 등록</button>
                    )}

                    {patient.status === 'INTERRUPTED' && currentRole !== 'desk' && (
                      <button onClick={() => resumeConsultation(patient.id)}>진료 재개</button>
                    )}

                    {['REGISTERED', 'WAITING'].includes(patient.status) && currentRole === 'desk' && (
                      <button
                        className="danger-button"
                        onClick={() => cancelReception(patient)}
                      >
                        접수 취소
                      </button>
                    )}

                    {patient.status === 'IN_PROGRESS' &&
                      currentRole !== 'desk' && (
                        <>

                          <button
                            onClick={() =>
                              navigate('/consultation', {
                                state: {
                                  patient: { ...patient, visitId: patient.id, id: patient.patientId, name: patient.patientName },
                                  source: 'today',
                                },
                              })
                            }
                          >
                            일지 작성
                          </button>

                          <button
                            className="danger-button"
                            onClick={() => cancelConsultation(patient.id)}
                          >
                            상담 취소
                          </button>
                        </>
                      )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>

      <section className="today-section">
        <h3 className="workspace-section-title"><WorkspaceIcon name="document" tone="amber" />이어서 처리할 업무</h3>
        <button onClick={() => navigate('/prescriptions')}>
          처방전 보기
        </button>
      </section>
      </div>

  <aside className="today-quick-menu" aria-label="빠른 메뉴">
    <div className="quick-menu-card">
      <h4 className="workspace-section-title"><WorkspaceIcon name="person" />내 프로필</h4>
      <p>내 계정 정보를 확인합니다.</p>
      <button onClick={() => navigate('/account')}>
        프로필 보기
      </button>
    </div>

    <div className="quick-menu-card">
      <h4 className="workspace-section-title"><WorkspaceIcon name="calendar" tone="blue" />조회 날짜</h4>
      <p>과거 상담 기록을 조회합니다.</p>
      <input
        type="date"
        onChange={(e) => {
          if (e.target.value) {
            navigate('/patients', {
              state: {
                view: 'history',
                date: e.target.value,
              },
            })
          }
        }}
      />
    </div>

    <div className="quick-menu-card">
      <h4 className="workspace-section-title"><WorkspaceIcon name="chat" />업무 채팅</h4>
      <p>직원 간 채팅방을 확인합니다.</p>
      <button onClick={onOpenChat}>
        채팅방 보기
      </button>
    </div>
  </aside>
      </div>
      <dialog ref={cancelDialog} className="workspace-dialog" aria-labelledby="cancel-visit-title"
        onClose={() => setPendingCancellation(null)}>
        <h3 id="cancel-visit-title">접수를 취소하시겠습니까?</h3>
        {pendingCancellation && <p>{pendingCancellation.patientName} 환자의 접수가 취소되며 대기 목록에서 제외됩니다.</p>}
        <form onSubmit={confirmCancellation}>
          <label className="workspace-dialog-field">
            접수 취소 사유
            <textarea required rows={3} value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} />
          </label>
          <div className="workspace-dialog-actions">
            <button type="button" onClick={() => cancelDialog.current.close()}>돌아가기</button>
            <button type="submit" className="workspace-danger" disabled={!cancelReason.trim()}>접수 취소</button>
          </div>
        </form>
      </dialog>
    </div>
  )
}
