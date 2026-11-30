
import { useWorkspaceDialogs } from '../components/WorkspaceDialogs'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import IngredientDoseFields from '../components/IngredientDoseFields'
import WorkspaceIcon from '../components/WorkspaceIcon'
import EmptyTableRow from '../components/EmptyTableRow'
import ClearableSearch from '../components/ClearableSearch'
import './Prescriptions.css'
import { doseInputError, evaluationLabel, formatOriginalDose, formatPrescribedDose,
  prescriptionCandidates, selectedDiseaseForCatalog, serializeIngredient } from '../prescriptionUtils'

export default function Prescriptions({ currentRole }) {
  const { notify, askConfirmation } = useWorkspaceDialogs()
  const isDesk = currentRole === 'desk'
  const [printCount, setPrintCount] = useState(0)
  const [printHistoryLoading, setPrintHistoryLoading] = useState(false)
  const [isPrinting, setIsPrinting] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const [completionNotice, setCompletionNotice] = useState(null)

  useEffect(() => {
    if (!completionNotice) return
    const timeout = setTimeout(() => setCompletionNotice(null), 5000)
    return () => clearTimeout(timeout)
  }, [completionNotice])

  const completionFeedback = (
    <div className="prescription-feedback-region" role="status" aria-atomic="true">
      {completionNotice && (
        <div className="prescription-feedback">
          <span className="prescription-feedback-check" aria-hidden="true">✓</span>
          <span>{completionNotice.message}</span>
        </div>
      )}
    </div>
  )

  const patient = location.state?.patient
  const consultationId = location.state?.consultationId
  const isNewPrescription = location.pathname === '/prescription/new'
  const aiPrescription = isNewPrescription ? location.state?.aiPrescription : null
  const navigationResult = location.state?.prescriptionResult
  const [selectedAiPrescription, setSelectedAiPrescription] = useState(() => aiPrescription ? {
    id: aiPrescription.id,
    searchId: navigationResult?.searchId || location.state.prescriptionSearchId,
  } : null)
  const [savedRecommendation, setSavedRecommendation] = useState(null)
  const [showAllRecommendations, setShowAllRecommendations] = useState(false)

  const [selectedPrescription, setSelectedPrescription] = useState(aiPrescription?.name ?? null)
  const [prescriptionSource, setPrescriptionSource] = useState(aiPrescription ? 'ai' : 'manual')
  const [sourceHasIngredients, setSourceHasIngredients] = useState(Boolean(aiPrescription?.ingredients?.length))
  const [catalogPrescriptionId, setCatalogPrescriptionId] = useState(null)
  const [prescriptionText, setPrescriptionText] = useState('')
  const [consultationRecords, setConsultationRecords] = useState([])
  const [patientRecords, setPatientRecords] = useState([])
  const [selectedConsultationId, setSelectedConsultationId] = useState('')
  const activeConsultationId = consultationId || selectedConsultationId
  const passedRecommendation = navigationResult && String(navigationResult.caseId) === String(activeConsultationId)
    ? navigationResult : null
  const currentRecommendation = savedRecommendation?.caseId === activeConsultationId ? savedRecommendation : null
  const recommendation = passedRecommendation || currentRecommendation?.result
  const recommendedCandidates = prescriptionCandidates(recommendation)
  const [consultationLoadError, setConsultationLoadError] = useState('')
  const [customPrescription, setCustomPrescription] = useState('')
  const [showDirectInput, setShowDirectInput] = useState(false)
  const [showPrescriptionSearch, setShowPrescriptionSearch] = useState(false)
  const [prescriptionSearchQuery, setPrescriptionSearchQuery] = useState('')
  const [catalogResults, setCatalogResults] = useState([])
  const [catalogType, setCatalogType] = useState('prescription')
  const [catalogDetail, setCatalogDetail] = useState(null)
  const [catalogOriginal, setCatalogOriginal] = useState(null)
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const [herbs, setHerbs] = useState(aiPrescription?.ingredients ?? [
  { name: '', amount: '' },
 ])

  const addHerb = () => {
    setHerbs((prev) => [...prev, { name: '', amount: '' }])
  }

  const updateHerb = (index, field, value) => {
    setHerbs((prev) =>
      prev.map((herb, i) =>
        i === index ? { ...herb, [field]: value } : herb
      )
    )
  }

  const removeHerb = (index) => {
    setHerbs((prev) => prev.filter((_, i) => i !== index))
  }

  const [isSaving, setIsSaving] = useState(false)
  const [prescriptionRecords, setPrescriptionRecords] = useState([])
  const [historyKeyword, setHistoryKeyword] = useState('')
  const savedRowId = !isDesk && !isNewPrescription ? location.state?.savedRxId : null
  const savedRow = useRef(null)
  const scrolledLocation = useRef(null)

  useEffect(() => {
    if (savedRowId == null || !savedRow.current || scrolledLocation.current === location.key) return
    scrolledLocation.current = location.key
    savedRow.current.scrollIntoView({ block: 'nearest' })
  }, [savedRowId, location.key, prescriptionRecords])
  const [detailPrescription, setDetailPrescription] = useState(null)
  const printRxId = detailPrescription?.rxId
  const printVersionId = detailPrescription?.versionId
  const [editPrescription, setEditPrescription] = useState(null)
  const [listError, setListError] = useState('')
  const [listLoading, setListLoading] = useState(true)

  useEffect(() => {
      if (!isDesk || !printRxId || !printVersionId) {
        setPrintCount(0)
        setPrintHistoryLoading(false)
        return
      }

      let cancelled = false

      const fetchPrintHistory = async () => {
        setPrintHistoryLoading(true)
        setPrintCount(0)

        try {
          const response = await fetch(
            `/api/prescriptions/${printRxId}/print-history?versionId=${printVersionId}`,
            {
              credentials: 'include',
            }
          )

          if (!response.ok) {
            throw new Error('인쇄 이력을 불러오지 못했습니다.')
          }

          const data = await response.json()

          if (!cancelled) {
            setPrintCount(data.printCount)
          }
        } catch (error) {
          if (!cancelled) {
            console.error(error)
          }
        } finally {
          if (!cancelled) {
            setPrintHistoryLoading(false)
          }
        }
      }

      fetchPrintHistory()

      return () => {
        cancelled = true
      }
    }, [isDesk, printRxId, printVersionId])

  useEffect(() => {
    if (isNewPrescription) return

    let active = true
    const loadPrescriptions = async () => {
      setListLoading(true)
      try {
        setListError('')

        const response = await fetch(
    isDesk ? '/api/prescription-deliveries' : '/api/prescriptions',
      {
            credentials: 'include',
          }
        )

        if (!response.ok) {
          throw new Error('처방전 목록 조회에 실패했습니다.')
        }

        const data = await response.json()
        if (active) setPrescriptionRecords((data.records || []).map((record) => ({
          ...record,
          status: isDesk || record.lastDeliveredVersionId === record.currentVersionId ? '전송' : '미전송',
        })))
      } catch (error) {
        console.error('처방전 목록 조회 오류:', error)
        if (active) setListError('처방전 목록을 불러오지 못했습니다.')
      } finally {
        if (active) setListLoading(false)
      }
    }

    loadPrescriptions()
    return () => { active = false }
}, [isDesk, isNewPrescription])

    useEffect(() => {
  if (!isNewPrescription) return

  const loadConsultationData = async () => {
    try {
      setConsultationLoadError('')

      const [consultationResponse, patientResponse] = await Promise.all([
        fetch('/api/consultations?forPrescription=true', {
          credentials: 'include',
        }),
        fetch('/api/patients', {
          credentials: 'include',
        }),
      ])

      if (!consultationResponse.ok || !patientResponse.ok) {
        throw new Error('상담일지 또는 환자 목록 조회 실패')
      }

      const consultationData = await consultationResponse.json()
      const patientData = await patientResponse.json()

      setConsultationRecords(consultationData.records || [])
      setPatientRecords(patientData.patients || [])
    } catch (error) {
      console.error('상담일지 및 환자 조회 오류:', error)
      setConsultationLoadError(
        '상담일지와 환자 정보를 불러오지 못했습니다.'
      )
    }
  }

  loadConsultationData()
}, [isNewPrescription])

  const [savedPrescription, setSavedPrescription] = useState(null)

  useEffect(() => {
    if (!isNewPrescription || !activeConsultationId || passedRecommendation) return
    const controller = new AbortController()
    const read = async (path) => {
      const response = await fetch(path, { credentials: 'include', signal: controller.signal })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error?.message || '저장된 처방 후보를 불러오지 못했습니다.')
      return data
    }
    const path = `/api/consultations/${encodeURIComponent(activeConsultationId)}`
    const loadRecommendation = async () => {
      try {
        const { record } = await read(path)
        const diagnosis = record.diagnosis
        let result = null
        if (diagnosis?.diseaseSearchId && diagnosis.selectedDiseaseId != null) {
          const { records } = await read(`${path}/searches`)
          const linked = records.findLast((item) => item.kind === 'PRESCRIPTION' && item.status === 'COMPLETED'
            && item.diseaseSearchId === String(diagnosis.diseaseSearchId)
            && item.selectedDiseaseId === diagnosis.selectedDiseaseId)
          if (linked) result = await read(`/api/ai/searches/${encodeURIComponent(linked.searchId)}`)
        }
        if (!controller.signal.aborted) setSavedRecommendation({ caseId: activeConsultationId, result })
      } catch (error) {
        if (!controller.signal.aborted) setSavedRecommendation({ caseId: activeConsultationId, error: error.message })
      }
    }
    loadRecommendation()
    return () => controller.abort()
  }, [isNewPrescription, activeConsultationId, passedRecommendation])

  const chooseRecommendedPrescription = (candidate) => {
    setSelectedAiPrescription({ id: candidate.id, searchId: recommendation.searchId })
    setSelectedPrescription(candidate.name)
    setPrescriptionSource('ai')
    setCatalogPrescriptionId(null)
    setPrescriptionText('')
    setHerbs(candidate.ingredients ?? [])
    setSourceHasIngredients(Boolean(candidate.ingredients?.length))
  }

  const savePrescription = async () => {
    if (isSaving || savedPrescription) return
      const selectedConsultation = consultationRecords.find(
          (record) => String(record.id) === selectedConsultationId
        )

        const prescriptionPatient = patient || patientRecords.find(
          (record) =>
            String(record.id) === String(selectedConsultation?.patientId)
        )

        const prescriptionConsultationId =
          consultationId || selectedConsultationId

    if (!prescriptionPatient?.id || !prescriptionConsultationId) {
      notify('환자 또는 상담일지 정보가 없습니다.')
      return
    }

    if (!selectedPrescription?.trim()) {
      notify('처방을 먼저 선택해 주세요.')
      return
    }

    // v1.3: 직접 입력 약재의 원본 용량·단위는 임의로 생성하지 않는다.
    if (herbs.some((herb) => !herb.name.trim())) {
      notify('약재명을 입력해 주세요.')
      return
    }

    const doseError = doseInputError(herbs)
    if (doseError) { notify(doseError); return }

    if (prescriptionSource === 'ai' && !selectedAiPrescription?.searchId) {
      notify('선택한 처방의 검색 기록을 확인할 수 없습니다. 후보 목록에서 다시 선택해 주세요.')
      return
    }
    setIsSaving(true)

    try {
      const response = await fetch(
          '/api/prescriptions',
          {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
            },
          body: JSON.stringify({
            caseId: Number(prescriptionConsultationId),
            diagnosisText: null,
            prescriptionId: prescriptionSource === 'ai' ? selectedAiPrescription.id :
              prescriptionSource === 'catalog' ? catalogPrescriptionId : null,
            prescriptionSearchId: prescriptionSource === 'ai' ? selectedAiPrescription.searchId : null,
            prescriptionName: selectedPrescription.trim(),
            prescriptionText: prescriptionText.trim() || null,
            ingredients: herbs.map(serializeIngredient),
          }),
        }
      )

      const data = await response.json()

      if (!response.ok) {
        notify(data.error?.message || '처방전 저장에 실패했습니다.')
        return
      }

      setSavedPrescription({ rxId: data.record?.rxId })
      setCompletionNotice({
        message: data.visitCompleted
          ? '처방전을 저장했습니다. 진료가 완료되었습니다.'
          : '처방전을 저장했습니다.',
      })
    } catch (error) {
      console.error('처방전 저장 오류:', error)
      notify('서버 연결에 실패했습니다.')
    } finally {
      setIsSaving(false)
    }
  }

const [isUpdating, setIsUpdating] = useState(false)

const fetchPrescriptionVersion = async (record) => {
  const path = isDesk
    ? `/api/prescription-deliveries/${record.id}`
    : `/api/prescriptions/${record.id}/versions/${record.currentVersionId}`
  const response = await fetch(path, { credentials: 'include' })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error?.message || '저장본을 불러오지 못했습니다.')
  const version = isDesk ? data.record.version : data.record
  return { ...record, ...version, id: record.id, herbs: version.ingredients }
}

const openPrescriptionDetail = async (record) => {
  try {
    setDetailPrescription(await fetchPrescriptionVersion(record))
  } catch (error) {
    notify(error.message)
  }
}

const openPrescriptionCorrection = async (record) => {
  try {
    setEditPrescription({ ...await fetchPrescriptionVersion(record), reason: '' })
  } catch (error) {
    notify(error.message)
  }
}

const updatePrescription = async () => {
  if (!editPrescription || isUpdating) return

  if (!editPrescription.prescriptionName.trim()) {
    notify('처방명을 입력해 주세요.')
    return
  }

  if (
    editPrescription.herbs.some((herb) => !herb.name.trim()) ||
    !editPrescription.reason.trim()
  ) {
    notify('약재명과 정정 사유를 입력해 주세요.')
    return
  }

  const doseError = doseInputError(editPrescription.herbs)
  if (doseError) { notify(doseError); return }

  setIsUpdating(true)

  try {
    const response = await fetch(
      `/api/prescriptions/${editPrescription.id}`,
      {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          caseId: editPrescription.caseId,
          versionId: editPrescription.versionId,
          reason: editPrescription.reason.trim(),
          diagnosisText: editPrescription.diagnosisText,
          prescriptionId: editPrescription.prescriptionId,
          prescriptionSearchId: editPrescription.prescriptionSearchId,
          prescriptionText: editPrescription.prescriptionText,
          prescriptionName: editPrescription.prescriptionName.trim(),
          ingredients: editPrescription.herbs.map(serializeIngredient),
        }),
      }
    )

    const data = await response.json()

    if (!response.ok) {
      notify(
        data.error?.message || '처방전 수정에 실패했습니다.'
      )
      return
    }

    setPrescriptionRecords((prev) =>
      prev.map((record) =>
        record.id === data.record.rxId ? {
          ...record, prescriptionName: data.record.prescriptionName, updatedAt: data.record.savedAt,
          currentVersionId: data.record.versionId, currentVersionNo: data.record.versionNo, status: '미전송',
        } : record
      )
    )

    setDetailPrescription((prev) =>
      prev?.id === data.record.rxId ? { ...prev, ...data.record, herbs: data.record.ingredients } : prev
    )

    setEditPrescription(null)
    notify('처방전이 수정되었습니다.')
  } catch (error) {
    console.error('처방전 수정 오류:', error)
    notify('서버 연결에 실패했습니다.')
  } finally {
    setIsUpdating(false)
  }
}

const sendPrescription = async (record) => {
  if (record.status !== '미전송') return

  const confirmed = await askConfirmation(
    '아래 처방전을 안내데스크로 전송하시겠습니까?',
    {
      title: '처방전 전송',
      confirmLabel: '전송하기',
      details: [
        { label: '환자명', value: record.patientName },
        { label: '처방명', value: record.prescriptionName },
      ],
    }
  )

  if (!confirmed) return

  try {
    const response = await fetch(
  `/api/prescriptions/${record.id}/send`,
  {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ versionId: record.currentVersionId }),
  }
)

    const data = await response.json()

    if (!response.ok) {
      notify(
        typeof data.detail === 'string'
          ? data.detail
          : '처방전 전송에 실패했습니다.'
      )
      return
    }

    setPrescriptionRecords((prev) =>
      prev.map((item) =>
        item.id === data.record.rxId
          ? { ...item, status: '전송', lastDeliveredVersionId: data.record.versionId }
          : item
      )
    )

    setCompletionNotice({ message: '안내데스크에 전송했습니다.', sentId: data.record.rxId })
  } catch (error) {
    console.error('처방전 전송 오류:', error)
    notify('서버 연결에 실패했습니다.')
  }
}

    if (!isNewPrescription) {
      const keyword = historyKeyword.trim().toLowerCase()
      const visibleRecords = prescriptionRecords.filter(record =>
        [record.patientName, record.prescriptionName].some(value => value?.toLowerCase().includes(keyword))
      )
      const sentCount = prescriptionRecords.filter(record => record.status === '전송').length
      return (
        <div className="workspace-page">
          {completionFeedback}
          <div className="workspace-heading-row">
            <h2 className="workspace-title"><WorkspaceIcon name="document" />처방 관리</h2>

          {currentRole !== 'desk' && (
            <button
              type="button"
              className="workspace-primary prescription-create"
              onClick={() => navigate('/prescription/new')}
            >
              AI 신규 처방전 작성 및 저장
            </button>
          )}
          </div>
          <div className="workspace-stats" aria-label="처방전 현황">
            <div><WorkspaceIcon name="document" /><span>{isDesk ? '수신 처방전' : '전체 처방전'}</span><strong>{prescriptionRecords.length}건</strong></div>
            {!isDesk && <>
              <div><WorkspaceIcon name="clock" tone="amber" /><span>미전송</span><strong>{prescriptionRecords.length - sentCount}건</strong></div>
              <div><WorkspaceIcon name="check" tone="blue" /><span>전송</span><strong>{sentCount}건</strong></div>
            </>}
          </div>

          <section className="workspace-panel prescription-history">
          <div className="workspace-heading-row">
            <h3 className="workspace-section-title"><WorkspaceIcon name="document" />처방전 이력</h3>
            <ClearableSearch aria-label="처방전 이력 검색" placeholder="환자명 또는 처방명"
              value={historyKeyword} onChange={setHistoryKeyword} />
          </div>

          {listError && <p style={{ color: 'red' }}>{listError}</p>}

          <div className="workspace-table-scroll">
          <table className="workspace-record-table prescription-history-table">
            <thead>
              <tr>
                <th>작성 날짜</th>
                <th>환자명</th>
                <th>처방명</th>
                <th>상태</th>
                <th><span className={currentRole === 'desk' ? 'prescription-actions-label' : 'prescription-actions-label prescription-actions-label--pair'}>작업</span></th>
              </tr>
            </thead>

            <tbody>
              {visibleRecords.map((record) => (
                <tr key={record.id} className={completionNotice?.sentId === record.id ? 'prescription-sent-row' : undefined}
                  ref={record.id === savedRowId ? savedRow : null}
                  data-recently-saved={record.id === savedRowId ? 'true' : undefined}>
                  <td>{(record.createdAt ?? record.savedAt)?.slice(0, 10) || '—'}</td>
                  <td>{record.patientName}</td>
                  <td>{record.prescriptionName}</td>
                  <td><span className="workspace-status" data-tone={record.status === '미전송' ? 'pending' : 'positive'}>{record.status}</span></td>
                  <td>
                      <div className="prescription-row-actions">
                    <button
                      type="button"
                      onClick={() => openPrescriptionDetail(record)}
                    >
                      보기
                    </button>
                      {currentRole !== 'desk' && (
                          <button
                            type="button"
                            onClick={() => openPrescriptionCorrection(record)}
                          >
                            수정
                          </button>
                        )}
                      {currentRole !== 'desk' && record.status === '미전송' && (
                          <button
                            type="button"
                            onClick={() => sendPrescription(record)}
                          >
                            전송
                          </button>
                        )}
                      </div>
                  </td>
                </tr>
              ))}
              {!listLoading && !listError && visibleRecords.length === 0 && (
                <EmptyTableRow columns={5} icon={keyword ? 'search' : 'document'}>
                  {keyword ? '일치하는 처방전이 없습니다.' : '저장된 처방전이 없습니다.'}
                </EmptyTableRow>
              )}
            </tbody>
          </table>
          </div>
          </section>
            {detailPrescription && (
              <div className="workspace-modal-overlay"
                style={{
                  position: 'fixed',
                  inset: 0,
                  backgroundColor: 'rgba(0, 0, 0, 0.5)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  zIndex: 1000,
                }}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="처방전 상세보기"
                  style={{
                    backgroundColor: 'white',
                    padding: '24px',
                    borderRadius: '10px',
                    width: '500px',
                    maxWidth: '90%',
                    maxHeight: '85vh',
                    overflowY: 'auto',
                  }}
                >
                  <h3>처방전 상세보기</h3>

                  <p>환자명: {detailPrescription.patientName}</p>
                  <p>처방명: {detailPrescription.prescriptionName}</p>
                  <p>
                    작성 날짜: {(detailPrescription.savedAt ?? detailPrescription.createdAt)?.slice(0, 10) || '—'}
                  </p>
                  <p>상태: {detailPrescription.status}</p>

                  <h4>약재 구성</h4>

                  <table
                    style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      textAlign: 'center',
                    }}
                  >
                    <thead>
                      <tr>
                        <th>약재명</th>
                        <th>원본 참고량</th>
                        <th>실제 처방량</th>
                      </tr>
                    </thead>

                    <tbody>
                      {detailPrescription.herbs.map((herb, index) => (
                        <tr key={index}>
                          <td style={{ padding: '8px' }}>{herb.name}</td>
                          <td style={{ padding: '8px' }}>
                            {formatOriginalDose(herb)}
                            {herb.amount != null && herb.originalDoseInfo && <p>원문 메모: {herb.originalDoseInfo}</p>}
                          </td>
                          <td style={{ padding: '8px' }}>{formatPrescribedDose(herb)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div
                      className="prescription-modal-actions"
                      style={{ marginTop: '20px' }}
                    >
                      {isDesk && (
                        <button
                          type="button"
                          disabled={printHistoryLoading || isPrinting}
                          onClick={async () => {
                            if (printHistoryLoading || isPrinting) return
                            setIsPrinting(true)
                            try {
                              const response = await fetch(
                                `/api/prescriptions/${detailPrescription.rxId}/print?versionId=${detailPrescription.versionId}`,
                                {
                                  method: 'POST',
                                  credentials: 'include',
                                }
                              )

                              if (!response.ok) {
                                const error = await response.json()
                                throw new Error(
                                  error.error?.message || '인쇄 요청 기록에 실패했습니다.'
                                )
                              }

                              setPrintCount((count) => count + 1)
                              window.print()
                            } catch (error) {
                              notify(error.message)
                            } finally {
                              setIsPrinting(false)
                            }
                          }}
                          style={{ marginRight: '10px' }}
                        >
                          {printHistoryLoading
                            ? '인쇄 이력 확인 중...'
                            : printCount > 0
                              ? '재인쇄'
                              : '인쇄'}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={printHistoryLoading || isPrinting}
                        onClick={() => setDetailPrescription(null)}
                      >
                        닫기
                      </button>
                    </div>
                </div>
              </div>
            )}
            {editPrescription && (
              <div className="workspace-modal-overlay"
                style={{
                  position: 'fixed',
                  inset: 0,
                  backgroundColor: 'rgba(0, 0, 0, 0.5)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  zIndex: 1000,
                }}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="처방전 수정"
                  style={{
                    backgroundColor: 'white',
                    padding: '24px',
                    borderRadius: '10px',
                    width: '500px',
                    maxWidth: '90%',
                    maxHeight: '85vh',
                    overflowY: 'auto',
                  }}
                >
                  <h3>처방전 수정</h3>

                  <p>환자명: {editPrescription.patientName}</p>

                  <label>
                    처방명
                    <input
                      type="text"
                      value={editPrescription.prescriptionName}
                      onChange={(e) =>
                        setEditPrescription((prev) => ({
                          ...prev,
                          prescriptionName: e.target.value,
                        }))
                      }
                      style={{
                        display: 'block',
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '10px',
                        marginTop: '8px',
                      }}
                    />
                  </label>
                  <label>
                    정정 사유
                    <input type="text" value={editPrescription.reason}
                      onChange={(e) => setEditPrescription((prev) => ({ ...prev, reason: e.target.value }))} />
                  </label>

                  <h4>약재 구성</h4>

                  {editPrescription.herbs.map((herb, index) => (
                    <div className="workspace-reveal"
                      key={index}
                      style={{
                        display: 'flex',
                        gap: '8px',
                        marginBottom: '10px',
                      }}
                    >
                      <input
                        type="text"
                        placeholder="약재명"
                        value={herb.name}
                        readOnly={herb.id != null || herb.compositionId != null}
                        onChange={(e) =>
                          setEditPrescription((prev) => ({
                            ...prev,
                            herbs: prev.herbs.map((item, i) =>
                              i === index
                                ? { ...item, name: e.target.value }
                                : item
                            ),
                          }))
                        }
                        style={{ flex: 2, minWidth: 0, padding: '10px' }}
                      />

                      <IngredientDoseFields herb={herb} onChange={(field, value) =>
                        setEditPrescription((previous) => ({ ...previous,
                          herbs: previous.herbs.map((item, i) => i === index ? { ...item, [field]: value } : item),
                        }))} />

                      <button
                        type="button"
                        onClick={() =>
                          setEditPrescription((prev) => ({
                            ...prev,
                            herbs: prev.herbs.filter((_, i) => i !== index),
                          }))
                        }
                      >
                        삭제
                      </button>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() =>
                      setEditPrescription((prev) => ({
                        ...prev,
                        herbs: [...prev.herbs, { name: '', amount: '' }],
                      }))
                    }
                  >
                    + 약재 추가
                  </button>

                  <div style={{ marginTop: '24px', display: 'flex', gap: '10px' }}>
                    <button
                      type="button"
                      onClick={updatePrescription}
                      disabled={isUpdating}
                    >
                      {isUpdating ? '수정 중...' : '수정 저장'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setEditPrescription(null)}
                    >
                      취소
                    </button>
                  </div>
                </div>
              </div>
            )}
        </div>
      )
    }
    const searchCatalog = async () => {
      const keyword = prescriptionSearchQuery.trim()

      setCatalogResults([])
      setCatalogDetail(null)
      setCatalogOriginal(null)
      setCatalogError('')

      if (!keyword) {
        setCatalogError('검색어를 입력해 주세요.')
        return
      }

      setCatalogLoading(true)

      try {
        const response = await fetch(
          `/api/catalog/search?type=${catalogType}&query=${encodeURIComponent(keyword)}`,
          { credentials: 'include' }
        )

        const data = await response.json()
        if (!response.ok) throw new Error(data.error?.message || '기업 자료 검색에 실패했습니다.')
        setCatalogResults(data.items)
        if (!data.total) setCatalogError('검색 결과가 없습니다.')
      } catch (error) {
        setCatalogError(error.message)
      } finally {
        setCatalogLoading(false)
      }
    }

    const loadCatalogDetail = async (itemId) => {
      setCatalogLoading(true)
      setCatalogError('')
      setCatalogOriginal(null)

      try {
        const diseaseId = selectedDiseaseForCatalog(recommendation, location.state, activeConsultationId)
        const query = catalogType === 'prescription' && diseaseId != null
          ? `?selectedDiseaseId=${encodeURIComponent(diseaseId)}` : ''
        const response = await fetch(
          `/api/catalog/${catalogType}/${itemId}${query}`,
          { credentials: 'include' }
        )

        const data = await response.json()
        if (!response.ok) throw new Error(data.error?.message || '기업 자료 상세 조회에 실패했습니다.')
        setCatalogDetail(data.record)
      } catch (error) {
        setCatalogError(error.message)
      } finally {
        setCatalogLoading(false)
      }
    }

    const loadCatalogOriginal = async (sourceUrl) => {
      setCatalogLoading(true)
      setCatalogError('')
      try {
        const response = await fetch(sourceUrl, { credentials: 'include' })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error?.message || '원문 조회에 실패했습니다.')
        setCatalogOriginal(data.record)
      } catch (error) {
        setCatalogError(error.message)
      } finally {
        setCatalogLoading(false)
      }
    }

const applyCatalogPrescription = () => {
  if (!catalogDetail) {
    notify('선택할 처방 정보가 없습니다.')
    return
  }


  setSelectedPrescription(catalogDetail.name)
  setPrescriptionSource('catalog')
  setCatalogPrescriptionId(catalogDetail.id)
  setPrescriptionText('')
  setHerbs(catalogDetail.ingredients)
  setSourceHasIngredients(Boolean(catalogDetail.ingredients?.length))


  setSavedPrescription(null)
  setShowDirectInput(false)
  setShowPrescriptionSearch(false)
  setCatalogDetail(null)
  setCatalogResults([])
  setCatalogError('')
}

  return (
    <div className="workspace-page">
      {completionFeedback}
      <header className="workspace-title-banner">
        <h2 className="workspace-title"><WorkspaceIcon name="document" />AI 신규 처방전 작성 및 저장</h2>
      </header>

      <div className="workspace-editor">
      <aside className="workspace-panel workspace-editor-info">
      <h3>환자 정보</h3>
      {(() => {
          const selectedConsultation = consultationRecords.find(
            (record) => String(record.id) === selectedConsultationId
          )

          const selectedPatient = patient || patientRecords.find(
            (record) =>
              String(record.id) === String(selectedConsultation?.patientId)
          )

          return (
            <div>
              {!patient && (
                <div style={{ marginBottom: '20px' }}>
                  <h3>상담일지 선택</h3>

                  {consultationLoadError && (
                    <p style={{ color: 'red' }}>{consultationLoadError}</p>
                  )}

                  <select
                    value={selectedConsultationId}
                    onChange={(e) => {
                      const nextConsultationId = e.target.value

                      if (nextConsultationId !== selectedConsultationId) {
                        setSelectedConsultationId(nextConsultationId)
                        setSavedRecommendation(null)
                        setShowAllRecommendations(false)
                        setSelectedAiPrescription(null)
                        setSelectedPrescription(null)
                        setPrescriptionSource('manual')
                        setCatalogPrescriptionId(null)
                        setPrescriptionText('')
                        setHerbs([{ name: '', amount: '' }])
                        setCustomPrescription('')
                        setShowDirectInput(false)
                        setShowPrescriptionSearch(false)
                        setCatalogDetail(null)
                        setCatalogOriginal(null)
                        setCatalogResults([])
                        setCatalogError('')
                        setSavedPrescription(null)
                      }
                    }}

                    style={{
                      padding: '10px',
                      width: '100%',
                      maxWidth: '500px',
                    }}
                  >
                    <option value="">상담일지를 선택해 주세요.</option>

                    {consultationRecords.map((record) => (
                      <option key={record.id} value={String(record.id)}>
                        {record.patientName} - {(record.updatedAt || record.createdAt)?.slice(0, 10)}
                      </option>
                    ))}
                  </select>
                  {!consultationLoadError && consultationRecords.length === 0 && (
                    <p>처방전 작성이 필요한 상담일지가 없습니다.</p>
                  )}
                </div>
              )}

              {selectedPatient ? (
                <div>
                  <p>성명: {selectedPatient.name}</p>
                  <p>생년월일: {selectedPatient.birthDate}</p>
                  <p>연락처: {selectedPatient.phone}</p>
                </div>
              ) : (
                <p>연결된 환자 정보가 없습니다.</p>
              )}
            </div>
          )
        })()}
      </aside>

      <section className="workspace-panel workspace-editor-main">
      <h3>AI 추천 처방 목록</h3>
      <div
        style={{
          border: '1px solid #ddd',
          borderRadius: '8px',
          padding: '16px',
          maxWidth: '700px',
        }}
      >
        {recommendedCandidates.length ? (
          <>
            <ol>
              {(showAllRecommendations ? recommendedCandidates : recommendedCandidates.slice(0, 3)).map((candidate, index) => (
                <li key={candidate.id} className={index >= 3 ? 'workspace-reveal' : undefined}>
                  {candidate.name}{' '}
                  <span>{evaluationLabel(candidate)}</span>{' '}
                  <button
                    type="button"
                    disabled={isSaving || savedPrescription ||
                      (prescriptionSource === 'ai' && selectedAiPrescription?.id === candidate.id)}
                    onClick={() => chooseRecommendedPrescription(candidate)}
                  >
                    {prescriptionSource === 'ai' && selectedAiPrescription?.id === candidate.id ? '선택됨' : '선택'}
                  </button>
                </li>
              ))}
            </ol>
            {recommendedCandidates.length > 3 && (
              <button type="button" onClick={() => setShowAllRecommendations((shown) => !shown)}>
                {showAllRecommendations ? '접기' : '더보기'}
              </button>
            )}
          </>
        ) : activeConsultationId ? (
          currentRecommendation?.error ? <p role="alert">{currentRecommendation.error}</p>
            : <p>{recommendation?.message || (passedRecommendation || currentRecommendation
                ? '이 상담일지에 표시할 연결 처방 후보가 없습니다.'
                : '처방 후보를 불러오는 중입니다.')}</p>
        ) : <p>상담일지를 선택하면 저장된 처방 후보를 볼 수 있습니다.</p>}
      </div>

      <h3>선택된 처방 상세정보</h3>
      {selectedPrescription ? (
        <p>선택한 처방: {selectedPrescription}</p>
      ) : (
        <p>아직 선택한 처방이 없습니다.</p>
      )}
        <h3>처방 검색</h3>
        <button
          type="button"
          onClick={() => setShowPrescriptionSearch(true)}
        >
          기업 자료 검색
        </button>

        {showPrescriptionSearch && (
          <div className="workspace-modal-overlay"
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.5)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1000,
            }}
          >
            <div
              className="workspace-modal-surface"
              style={{
                backgroundColor: 'white',
                padding: '24px',
                borderRadius: '8px',
                width: '650px',
                maxWidth: '90%',
                maxHeight: '85vh',
                overflowY: 'auto',
              }}
            >
              <h3>기업 자료 검색</h3>

              <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                <select aria-label="검색 유형" value={catalogType} disabled={catalogLoading} onChange={(event) => {
                  setCatalogType(event.target.value)
                  setCatalogResults([])
                  setCatalogDetail(null)
                  setCatalogOriginal(null)
                  setCatalogError('')
                }}>
                  <option value="prescription">처방</option>
                  <option value="herb">약재</option>
                  <option value="efficacy">효능</option>
                </select>
                <input
                  type="text"
                  value={prescriptionSearchQuery}
                  onChange={(e) => setPrescriptionSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      searchCatalog()
                    }
                  }}
                  placeholder="검색어를 입력해 주세요."
                  style={{
                    flex: 1,
                    padding: '10px',
                    minWidth: 0,
                  }}
                />

                <button
                  type="button"
                  onClick={searchCatalog}
                  disabled={catalogLoading}
                >
                  검색
                </button>
              </div>

              {catalogError && (
                <p style={{ color: 'red' }}>{catalogError}</p>
              )}

              {catalogLoading && <p>불러오는 중...</p>}

              {!catalogLoading && catalogResults.length > 0 && (
                <div style={{ marginBottom: '20px' }}>
                  <h4>검색 결과 ({catalogResults.length}건)</h4>

                  <div
                    style={{
                      maxHeight: '230px',
                      overflowY: 'auto',
                      border: '1px solid #ddd',
                      borderRadius: '5px',
                    }}
                  >
                    {catalogResults.map((item) => (
                      <div
                        key={item.id}
                        style={{
                          padding: '10px',
                          borderBottom: '1px solid #eee',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '10px',
                        }}
                      >
                        <span>{item.name}</span>

                        <button
                          type="button"
                          disabled={catalogLoading}
                          onClick={() => loadCatalogDetail(item.id)}
                        >
                          상세보기
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {catalogDetail && (
                <div className="workspace-reveal"
                  style={{
                    padding: '16px',
                    backgroundColor: '#f5f7f6',
                    border: '1px solid #ddd',
                    borderRadius: '6px',
                    marginBottom: '16px',
                  }}
                >
                  <h4>{catalogDetail.name}</h4>
                  {typeof catalogDetail.connectedToSelectedDisease === 'boolean' && (
                    <p>{catalogDetail.connectedToSelectedDisease ? '선택한 병증과 기업 원본에 연결됨' : '선택한 병증과 등록된 연결 없음'}</p>
                  )}
                  {catalogDetail.description && <p style={{ whiteSpace: 'pre-wrap' }}>{catalogDetail.description}</p>}
                  {catalogDetail.usageText && <p style={{ whiteSpace: 'pre-wrap' }}>용법 · {catalogDetail.usageText}</p>}
                  {catalogDetail.registeredCautionTexts.map((value) => <p key={value}>주의사항 · {value}</p>)}
                  {catalogDetail.messages.map((message) => <p key={message}>{message}</p>)}
                  {catalogDetail.evidence.map((source) => (
                    <p key={source.sourceId}>
                      {source.sourceLocation}{' '}
                      <button type="button" disabled={catalogLoading} onClick={() => loadCatalogOriginal(source.sourceUrl)}>
                        원문 보기
                      </button>
                    </p>
                  ))}
                  {catalogOriginal && <p className="workspace-reveal" style={{ whiteSpace: 'pre-wrap' }}>{catalogOriginal.originalText}</p>}
                  {Object.entries({ diseases: '관련 병증', prescriptions: '연결 처방', herbs: '연결 약재', efficacies: '연결 효능' })
                    .filter(([key]) => catalogDetail.relations[key].length > 0)
                    .map(([key, label]) => (
                      <details key={key} className="workspace-disclosure">
                        <summary>{label} ({catalogDetail.relations[key].length}건)</summary>
                        <ul>{catalogDetail.relations[key].map((item) => <li key={item.id}>{item.name}</li>)}</ul>
                      </details>
                    ))}
                  {catalogDetail.type === 'prescription' && <>
                    <h4 style={{ marginTop: '20px' }}>약재 구성</h4>

                    {catalogDetail.ingredients.length > 0 ? (
                      <table
                        style={{
                          width: '100%',
                          borderCollapse: 'collapse',
                          textAlign: 'center',
                          marginTop: '10px',
                        }}
                      >
                        <thead>
                          <tr>
                            <th style={{ padding: '8px', borderBottom: '1px solid #ccc' }}>
                              약재명
                            </th>
                            <th style={{ padding: '8px', borderBottom: '1px solid #ccc' }}>
                              규격 및 설명
                            </th>
                            <th style={{ padding: '8px', borderBottom: '1px solid #ccc' }}>
                              용량
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {catalogDetail.ingredients.map((herb) => (
                            <tr key={herb.compositionId}>
                              <td style={{ padding: '8px', borderBottom: '1px solid #eee' }}>
                                {herb.name}
                              </td>
                              <td style={{ padding: '8px', borderBottom: '1px solid #eee' }}>
                                {herb.preparation || '-'}
                              </td>
                              <td style={{ padding: '8px', borderBottom: '1px solid #eee' }}>
                                {formatOriginalDose(herb)}
                                {herb.amount != null && herb.originalDoseInfo && <p>원문 메모: {herb.originalDoseInfo}</p>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p>등록된 약재 정보가 없습니다.</p>
                    )}

                    <button
                      type="button"
                      onClick={applyCatalogPrescription}
                      disabled={catalogLoading}
                      style={{
                        marginTop: '20px',
                        padding: '10px 18px',
                        backgroundColor: '#245c46',
                        color: 'white',
                        border: 'none',
                        borderRadius: '6px',
                        cursor: 'pointer',
                      }}
                    >
                      이 처방 선택
                    </button>
                  </>}
                  {catalogDetail.type === 'herb' && selectedPrescription && (
                    <button type="button" onClick={() => {
                      const { id, name } = catalogDetail
                      setHerbs((current) => [...current.filter((herb) => herb.name.trim()), { id, name, amount: null }])
                      setShowPrescriptionSearch(false)
                    }}>이 약재 추가</button>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowPrescriptionSearch(false)
                  setCatalogDetail(null)
                  setCatalogOriginal(null)
                  setCatalogResults([])
                  setCatalogError('')
                }}
              >
                닫기
              </button>
            </div>
          </div>
        )}



      <h3>처방 직접입력</h3>
      <button
        type="button"
        onClick={() => setShowDirectInput((prev) => !prev)}
      >
        {showDirectInput ? '직접입력 닫기' : '직접입력'}
      </button>

      {showDirectInput && (
        <div className="workspace-reveal" style={{ marginTop: '12px', maxWidth: '700px' }}>
          <input
            type="text"
            value={customPrescription}
            onChange={(e) => setCustomPrescription(e.target.value)}
            placeholder="처방명을 입력해 주세요."
            style={{ padding: '10px', width: '70%' }}
          />

          <button
            type="button"
            onClick={() => {
              if (!customPrescription.trim()) {
                notify('처방명을 입력해 주세요.')
                return
              }

              setSelectedPrescription(customPrescription.trim())
              if (prescriptionSource !== 'manual') {
                setHerbs([{ name: '', amount: '' }])
                setPrescriptionText('')
              }
              setPrescriptionSource('manual')
              setShowDirectInput(false)
            }}
          >
            선택
          </button>
        </div>
      )}
        {selectedPrescription !== null && (
          <section className="prescription-composer" aria-labelledby="prescription-compose-title">
            <h3 id="prescription-compose-title">처방 구성 입력</h3>

            <div className="prescription-metadata">
            <label>
              최종 처방명
              <input value={selectedPrescription} onChange={(event) => setSelectedPrescription(event.target.value)} />
            </label>
            <label>
              처방 내용 (선택)
              <textarea
                placeholder="저장할 처방 내용을 직접 입력"
                value={prescriptionText}
                onChange={(event) => setPrescriptionText(event.target.value)}
              />
            </label>
            </div>

            <div className="prescription-ingredients" key={`${prescriptionSource}:${selectedAiPrescription?.id ?? ''}:${catalogPrescriptionId ?? ''}`}>
            <div className="prescription-ingredients-heading">
              <h4>약재와 용량</h4>
              <button type="button" onClick={addHerb}>+ 약재 추가</button>
            </div>
            {herbs.length === 0 && (
              <p className="prescription-ingredients-empty">
                {prescriptionSource !== 'manual' && !sourceHasIngredients
                  ? '기업 자료에 등록된 약재 구성이 없습니다.'
                  : '입력된 약재가 없습니다.'}
              </p>
            )}
            {herbs.map((herb, index) => (
              <div key={index} className="prescription-ingredient workspace-reveal">
                <label className="prescription-ingredient-name">약재명
                <input
                  type="text"
                  placeholder="약재명"
                  value={herb.name}
                  readOnly={herb.id != null || herb.compositionId != null}
                  onChange={(e) =>
                    updateHerb(index, 'name', e.target.value)
                  }
                />
                </label>

                <IngredientDoseFields herb={herb} onChange={(field, value) => updateHerb(index, field, value)} />

                <button
                  type="button"
                  onClick={() => removeHerb(index)}
                >
                  삭제
                </button>
              </div>
            ))}
            </div>
          </section>
        )}

      <div className="prescription-composer-actions">
        <button type="button" onClick={() => navigate('/today')}>오늘의 업무로 돌아가기</button>
        {savedPrescription && (
          <button type="button" className="workspace-primary"
            onClick={() => navigate('/prescriptions', { state: { savedRxId: savedPrescription.rxId } })}>처방 이력 보기</button>
        )}
        <button
          type="button"
          className={savedPrescription ? undefined : 'workspace-primary'}
          onClick={savePrescription}
          disabled={isSaving || savedPrescription || !activeConsultationId}
        >
          {isSaving
            ? '저장 중...'
            : savedPrescription
              ? '처방전 저장 완료'
              : '처방전 저장'}
        </button>

      </div>
      </section>
      </div>
    </div>
  )
}

