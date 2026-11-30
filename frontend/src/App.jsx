import { useWorkspaceDialogs } from './components/WorkspaceDialogs'
import { useEffect, useRef, useState } from 'react'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import Today from './pages/Today'
import Patients from './pages/Patients'
import Consultation from './pages/Consultation'
import Prescriptions from './pages/Prescriptions'
import Account from './pages/Account'
import Staff from './pages/Staff'
import './App.css'
import StaffRegister from './pages/StaffRegister'
import ChatPopup from './pages/ChatPopup'

const menus = [
  { name: '오늘의 업무', path: '/today' },
  { name: '환자 관리', path: '/patients' },
  { name: '진료·상담', path: '/consultation' },
  { name: '처방 관리', path: '/prescriptions' },
  { name: '소통·계정', path: '/account' },
]
const roleMenus = {
  director: ['/today', '/patients', '/consultation', '/prescriptions', '/account'],
  doctor: ['/today', '/patients', '/consultation', '/prescriptions', '/account'],
  desk: ['/today', '/patients', '/prescriptions', '/account'],
}
const getRole = (account) =>
  account?.isOwner ? 'director' :
  account?.role === 'DOCTOR' ? 'doctor' :
  account?.role === 'DESK' ? 'desk' : null

function MainNavigation({ account, currentRole, logout, onOpenChat, serverStatus }) {
  const [hovered, setHovered] = useState(null)
  const [pinned, setPinned] = useState(null)
  const [allOpen, setAllOpen] = useState(false)
  const nav = useRef(null)
  const header = useRef(null)
  const allToggle = useRef(null)
  const location = useLocation()
  const isDesk = currentRole === 'desk'
  const visibleMenus = menus.filter(menu => roleMenus[currentRole].includes(menu.path))
  const submenus = {
    '/today': [{ name: '접수·대기·진행 환자', to: '/today' }],
    '/patients': [
      { name: '환자 검색 및 정보 조회·수정', to: '/patients', view: 'search' },
      { name: '신규 환자 등록', to: '/patients', view: 'register' },
      { name: isDesk ? '과거 처방전 기록확인' : '과거상담 기록확인', to: '/patients', view: 'history' },
    ],
    '/consultation': [{ name: '진료 상담 일지', to: '/consultation' }],
    '/prescriptions': [
      ...(!isDesk ? [{ name: 'AI 신규 처방전 작성 및 저장', to: '/prescription/new' }] : []),
      { name: '처방전 이력', to: '/prescriptions' },
    ],
    '/account': [
      { name: '내 프로필', to: '/account' },
      { name: '업무 채팅방', action: onOpenChat },
      ...(currentRole === 'director' ? [{ name: '직원 관리', to: '/staff' }] : []),
    ],
  }

  useEffect(() => {
    const closeOutside = (event) => {
      if (!nav.current?.contains(event.target)) {
        setPinned(null)
        setHovered(null)
      }
      if (!header.current?.contains(event.target)) setAllOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [])

  const closeSubmenus = () => { setPinned(null); setHovered(null) }
  const close = () => { closeSubmenus(); setAllOpen(false) }
  const renderItems = path => submenus[path].map(item => item.action
    ? <button key={item.name} type="button" onClick={() => { close(); item.action() }}>{item.name}</button>
    : <Link key={item.name} to={item.to} state={item.view ? { view: item.view } : undefined}
        onClick={close}>{item.name}</Link>)
  return (
    <header ref={header} className="workspace-header"
      onKeyDown={(event) => {
        if (allOpen && event.key === 'Escape') {
          event.preventDefault()
          close()
          allToggle.current?.focus()
        }
      }}>
      <NavLink to="/today" className="workspace-brand" onClick={close}>
        <span className="workspace-brand-mark" aria-hidden="true">한</span>
        <span>한의결</span>
      </NavLink>
      <nav ref={nav} className="workspace-nav" aria-label="주 메뉴"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            nav.current.querySelector('[aria-expanded="true"]')?.focus()
            close()
          }
        }}>
        {visibleMenus.map(({ name, path }) => {
          const isOpen = !allOpen && (pinned ?? hovered) === path
          const active = location.pathname === path ||
            (path === '/prescriptions' && location.pathname === '/prescription/new') ||
            (path === '/account' && location.pathname === '/staff')
          const submenuId = `submenu-${path.slice(1)}`
          return (
            <div key={path} className={`workspace-nav-item${active ? ' active' : ''}`}
              onMouseEnter={() => setHovered(path)} onMouseLeave={() => setHovered(null)}>
              <NavLink to={path} onClick={close}>{name}</NavLink>
              <button type="button" className="workspace-nav-toggle" aria-label={`${name} 하위 메뉴`}
                aria-expanded={isOpen} aria-controls={submenuId}
                onClick={() => { setAllOpen(false); setPinned(pinned === path ? null : path); setHovered(null) }}>
                <span aria-hidden="true" className="workspace-chevron" />
              </button>
              <div className="workspace-submenu" id={submenuId} hidden={!isOpen} inert={!isOpen}>
                {renderItems(path)}
              </div>
            </div>
          )
        })}
        <button ref={allToggle} type="button" className="workspace-all-toggle"
          aria-label={allOpen ? '전체 메뉴 닫기' : '전체 메뉴 열기'}
          aria-expanded={allOpen} aria-controls="workspace-all-menu"
          onClick={() => { closeSubmenus(); setAllOpen(open => !open) }}>
          <span className="workspace-hamburger" aria-hidden="true">
            <span /><span /><span />
          </span>
        </button>
      </nav>
      <div className="workspace-session">
        <span className="server-status" data-state={serverStatus}>서버 {serverStatus}</span>
        {account?.name && <span className="workspace-user">{account.name}</span>}
        <button type="button" onClick={logout}>로그아웃</button>
      </div>
      <nav id="workspace-all-menu" className="workspace-all-menu" aria-label="전체 메뉴" hidden={!allOpen}>
        <div className="workspace-all-grid">
          {visibleMenus.map(({ name, path }) => (
            <section key={path} className="workspace-all-group">
              <h2><NavLink to={path} onClick={close}>{name}</NavLink></h2>
              {renderItems(path)}
            </section>
          ))}
        </div>
      </nav>
    </header>
  )
}

function Login({ onLogin }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || '로그인에 실패했습니다.')
      onLogin(data.account)
    } catch (err) {
      setError(err.message || '서버 연결에 실패했습니다.')
    } finally {
      setSubmitting(false)
    }
  }
  return (
    <section className="login-shell" aria-labelledby="login-title">
      <div className="login-intro">
        <span className="workspace-brand-mark" aria-hidden="true">한</span>
        <p className="login-wordmark">한의결</p>
        <p>환자 접수부터 처방전 전달까지</p>
      </div>
      <form className="login-form" onSubmit={submit}>
        <h1 id="login-title">직원 로그인</h1>
        <label>이메일<input type="email" autoComplete="username" placeholder="이메일을 입력하세요." required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label>비밀번호<input type="password" autoComplete="current-password" placeholder="비밀번호를 입력하세요." required value={password} onChange={e => setPassword(e.target.value)} /></label>
        {error && <p className="login-error" role="alert">{error}</p>}
        <button type="submit" disabled={submitting}>{submitting ? '로그인 중...' : '로그인'}</button>
      </form>
    </section>
  )
}

export default function App() {
  const { notify } = useWorkspaceDialogs()
  const [serverStatus, setServerStatus] = useState('확인 중')
  const [account, setAccount] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const currentRole = getRole(account)
  const openChatWindow = () => {
  const width = 420
  const height = 600

  const left = Math.max(0, window.screenX + window.outerWidth - width - 40)
  const top = Math.max(0, window.screenY + 80)

  const chatWindow = window.open(
    '/chat',
    'hanui_staff_chat',
    `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
  )

  if (chatWindow) {
    chatWindow.focus()
  } else {
    notify('채팅창이 차단되었습니다. 브라우저의 팝업 허용 설정을 확인해 주세요.')
  }
}

  useEffect(() => {
    let active = true
    fetch('/api/health')
      .then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(data => { if (active) setServerStatus(data.status === 'ok' ? '연결됨' : '오류') })
      .catch(() => { if (active) setServerStatus('연결 실패') })
    fetch('/api/auth/me', { credentials: 'include' })
      .then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(data => { if (active) setAccount(data.account) })
      .catch(() => { if (active) setAccount(null) })
      .finally(() => { if (active) setAuthLoading(false) })
    return () => { active = false }
  }, [])

  const logout = async () => {
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' })
      if (!response.ok) throw new Error('로그아웃 실패')
      setAccount(null)
    } catch (err) {
      notify(err.message)
    }
  }
  return (
  <BrowserRouter>
    {window.location.pathname === '/chat' ? (
      <ChatPopup />
    ) : (
      <div className="app-layout">
        <div className="main-layout">
          {currentRole ? <MainNavigation account={account} currentRole={currentRole} logout={logout}
            onOpenChat={openChatWindow} serverStatus={serverStatus} /> : <header className="topbar">
            <span className="workspace-brand">한의결</span>
            <span className="server-status" data-state={serverStatus}>서버 {serverStatus}</span>
          </header>}

          <main className="main-content">
            {authLoading ? (
              <p>로그인 상태 확인 중...</p>
            ) : window.location.pathname === '/staff/register' ? (
              <StaffRegister />
            ) : !currentRole ? (
              <Login onLogin={setAccount} />
            ) : (
              <Routes>
                <Route path="/" element={<Navigate to="/today" replace />} />
                <Route
                  path="/today"
                  element={
                    <Today
                      currentRole={currentRole}
                      onOpenChat={openChatWindow}
                    />
                  }
                />
                <Route path="/patients" element={<Patients currentRole={currentRole} />} />

                <Route
                  path="/consultation"
                  element={
                    currentRole !== 'desk'
                      ? <Consultation />
                      : <Navigate to="/today" replace />
                  }
                />

                <Route path="/prescriptions" element={<Prescriptions currentRole={currentRole} />} />
                <Route
                  path="/prescription/new"
                  element={
                    currentRole !== 'desk'
                      ? <Prescriptions currentRole={currentRole} />
                      : <Navigate to="/today" replace />
                  }
                />
                <Route
                  path="/account"
                  element={
                    <Account
                      currentRole={currentRole}
                      onOpenChat={openChatWindow}
                    />
                  }
                />
                <Route
                  path="/staff"
                  element={
                    currentRole === 'director'
                      ? <Staff />
                      : <Navigate to="/today" replace />
                  }
                />
                <Route path="*" element={<Navigate to="/today" replace />} />
              </Routes>
            )}
          </main>
        </div>
      </div>
      )}
    </BrowserRouter>
  )
  }
