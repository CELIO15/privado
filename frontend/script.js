/* ==========================================================================
   VARIÁVEIS E CONFIGURAÇÕES GLOBAIS
   ========================================================================== */
:root {
  --bg-top: #020510;
  --bg-mid: #040b1f;
  --bg-bottom: #071533;
  --surface: #091836;
  --surface-elevated: #0e224b;
  --border: rgba(110, 168, 255, 0.24);
  --text-primary: #f5f9ff;
  --text-secondary: #b7cef5;
  --text-muted: #7c9ed4;
  --accent: #2563eb;
  --accent-hover: #3b82f6;
  --income: #10b981;
  --expense: #ef4444;
  --investment: #38bdf8;
  --radius-sm: 8px;
  --radius-md: 12px;
  --radius-lg: 16px;
}

* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

html,
body {
  min-height: 100%;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
  color: var(--text-primary);
  background: linear-gradient(180deg, var(--bg-top) 0%, var(--bg-mid) 52%, var(--bg-bottom) 100%);
  background-attachment: fixed;
  overflow-x: hidden;
  position: relative;
}

/* Camada 0: Céu estrelado e múltiplas estrelas cadentes no fundo */
body::before,
body::after {
  content: "";
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 0;
}

body::before {
  background-image:
    radial-gradient(1.5px 1.5px at 6% 10%, rgba(255, 255, 255, 0.9), transparent),
    radial-gradient(1px 1px at 14% 28%, rgba(255, 255, 255, 0.7), transparent),
    radial-gradient(2px 2px at 22% 15%, rgba(215, 238, 255, 0.95), transparent),
    radial-gradient(1.2px 1.2px at 29% 46%, rgba(255, 255, 255, 0.65), transparent),
    radial-gradient(1.5px 1.5px at 37% 20%, rgba(255, 255, 255, 0.85), transparent),
    radial-gradient(1px 1px at 44% 64%, rgba(255, 255, 255, 0.6), transparent),
    radial-gradient(2px 2px at 52% 12%, rgba(225, 244, 255, 0.9), transparent),
    radial-gradient(1.2px 1.2px at 60% 34%, rgba(255, 255, 255, 0.75), transparent),
    radial-gradient(1.5px 1.5px at 68% 18%, rgba(255, 255, 255, 0.85), transparent),
    radial-gradient(1px 1px at 75% 52%, rgba(255, 255, 255, 0.65), transparent),
    radial-gradient(2px 2px at 83% 24%, rgba(220, 240, 255, 0.92), transparent),
    radial-gradient(1.2px 1.2px at 90% 40%, rgba(255, 255, 255, 0.7), transparent),
    radial-gradient(1.5px 1.5px at 95% 68%, rgba(255, 255, 255, 0.8), transparent),
    radial-gradient(1px 1px at 11% 76%, rgba(255, 255, 255, 0.6), transparent),
    radial-gradient(1.5px 1.5px at 26% 84%, rgba(255, 255, 255, 0.75), transparent),
    radial-gradient(1px 1px at 41% 88%, rgba(255, 255, 255, 0.55), transparent),
    radial-gradient(1.5px 1.5px at 59% 79%, rgba(255, 255, 255, 0.75), transparent),
    radial-gradient(1px 1px at 77% 86%, rgba(255, 255, 255, 0.6), transparent),
    radial-gradient(1.5px 1.5px at 89% 90%, rgba(255, 255, 255, 0.7), transparent);
  animation: starTwinkle 4.5s ease-in-out infinite alternate;
}

body::after {
  width: 160px;
  height: 2px;
  inset: auto;
  top: 12%;
  left: -180px;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0), rgba(186, 230, 253, 0.95), #ffffff);
  box-shadow: 0 0 12px rgba(147, 197, 253, 0.95);
  transform: rotate(22deg);
  animation: shootingStarMain 6.5s linear infinite;
}

@keyframes starTwinkle {
  0% { opacity: 0.6; }
  100% { opacity: 1; }
}

@keyframes shootingStarMain {
  0% {
    transform: translate3d(0, 0, 0) rotate(22deg);
    opacity: 0;
  }
  5% { opacity: 1; }
  20% {
    transform: translate3d(115vw, 38vh, 0) rotate(22deg);
    opacity: 0;
  }
  100% {
    transform: translate3d(115vw, 38vh, 0) rotate(22deg);
    opacity: 0;
  }
}

/* Camada 1: Elevação dos contêineres acima do fundo */
.auth-container,
.app-container,
.sidebar,
.main-content,
.app-section,
.card,
.summary-card,
.dashboard-quick-voice,
.voice-result-box,
.plan-card,
.alert-banner {
  position: relative;
  z-index: 1;
}

/* ==========================================================================
   TELA DE AUTENTICAÇÃO
   ========================================================================== */
.auth-container {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.auth-card {
  width: 100%;
  max-width: 410px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: 28px;
  box-shadow: 0 20px 45px rgba(0, 0, 0, 0.6);
  position: relative;
  z-index: 1;
}

.auth-card h1 {
  font-size: 1.5rem;
  margin-bottom: 8px;
}

.auth-card p {
  color: var(--text-secondary);
  font-size: 0.92rem;
  margin-bottom: 20px;
}

/* ==========================================================================
   LAYOUT PRINCIPAL E BARRA LATERAL (ESTRUTURA CORRIGIDA)
   ========================================================================== */
.app-container {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 245px minmax(0, 1fr);
  width: 100%;
  align-items: start;
}

.sidebar {
  position: sticky;
  top: 0;
  z-index: 20;
  height: 100vh;
  min-height: 100vh;
  overflow-y: auto;
  width: 245px;
  min-width: 245px;
  background: #040c1f;
  border-right: 1px solid var(--border);
  padding: 22px 16px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 24px;
  visibility: visible;
  opacity: 1;
}

.sidebar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 24px;
}

.sidebar-header h2 {
  font-size: 1rem;
  letter-spacing: 0.04em;
}

.plan-badge {
  font-size: 0.72rem;
  padding: 3px 8px;
  border-radius: 999px;
  background: rgba(37, 99, 235, 0.28);
  border: 1px solid rgba(110, 168, 255, 0.38);
  color: var(--text-primary);
}

.sidebar-nav {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.nav-item {
  width: 100%;
  text-align: left;
  padding: 11px 14px;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.92rem;
  cursor: pointer;
  transition: all 0.2s ease;
}

.nav-item:hover,
.nav-item.active {
  background: rgba(37, 99, 235, 0.24);
  border-color: rgba(110, 168, 255, 0.35);
  color: var(--text-primary);
}

.sidebar-footer {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.main-content {
  min-width: 0;
  width: 100%;
  padding: 24px 28px;
  display: flex;
  flex-direction: column;
  gap: 20px;
  background: transparent;
  overflow-x: clip;
}

.topbar h1 {
  font-size: 1.65rem;
  font-weight: 700;
}

.app-section {
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
  max-width: 100%;
}

/* ==========================================================================
   BARRA DE VOZ
   ========================================================================== */
.dashboard-quick-voice {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 14px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.voice-compact-bar {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}

.voice-inline-trigger {
  width: 44px;
  height: 44px;
  min-width: 44px;
  border-radius: 50%;
  border: 1px solid rgba(147, 197, 253, 0.45);
  background: linear-gradient(135deg, #2563eb, #1d4ed8);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(29, 78, 216, 0.45);
  transition: transform 0.18s ease, box-shadow 0.18s ease;
}

.voice-inline-trigger:hover {
  transform: scale(1.05);
  box-shadow: 0 8px 22px rgba(37, 99, 235, 0.6);
}

.voice-inline-trigger svg {
  width: 20px;
  height: 20px;
}

.voice-waves {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 18px;
}

.voice-waves span {
  width: 3px;
  height: 6px;
  border-radius: 999px;
  background: var(--text-muted);
  transition: height 0.2s ease, background 0.2s ease;
}

.voice-waves.active span {
  background: #60a5fa;
  animation: wavePulse 0.8s ease-in-out infinite;
}

.voice-waves.active span:nth-child(2) { animation-delay: 0.12s; }
.voice-waves.active span:nth-child(3) { animation-delay: 0.24s; }
.voice-waves.active span:nth-child(4) { animation-delay: 0.36s; }
.voice-waves.active span:nth-child(5) { animation-delay: 0.48s; }

@keyframes wavePulse {
  0%, 100% { height: 5px; }
  50% { height: 18px; }
}

.voice-status-inline {
  font-size: 0.9rem;
  color: var(--text-secondary);
}

.voice-result-box {
  background: var(--surface-elevated);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 12px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.voice-actions {
  display: flex;
  gap: 8px;
}

/* ==========================================================================
   CARTÕES DE RESUMO E SEÇÕES
   ========================================================================== */
.summary-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}

.summary-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.summary-card span {
  font-size: 0.75rem;
  letter-spacing: 0.06em;
  color: var(--text-secondary);
  font-weight: 600;
}

.summary-card strong {
  font-size: 1.35rem;
  color: var(--text-primary);
}

.summary-card.income strong { color: var(--income); }
.summary-card.expense strong { color: var(--expense); }
.summary-card.investment strong { color: var(--investment); }

.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 20px;
  min-width: 0;
  max-width: 100%;
}

.card h2 {
  font-size: 1.15rem;
  margin-bottom: 16px;
}

.card h3 {
  font-size: 1rem;
  margin-bottom: 12px;
}

.chart-wrapper {
  position: relative;
  min-height: 240px;
}

/* ==========================================================================
   FORMULÁRIOS, BOTÕES E TABELAS
   ========================================================================== */
.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
  gap: 14px;
  margin-bottom: 16px;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.form-group label {
  font-size: 0.85rem;
  color: var(--text-secondary);
}

input,
select {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: #051026;
  color: var(--text-primary);
  font-size: 0.92rem;
}

input::placeholder {
  color: var(--text-muted);
}

input[type="date"]:not([data-has-value="true"])::-webkit-datetime-edit {
  color: transparent;
}

input[type="date"]:not([data-has-value="true"]):focus::-webkit-datetime-edit {
  color: var(--text-primary);
}

.btn-primary,
.btn-secondary,
.scan-receipt-btn {
  padding: 10px 16px;
  border-radius: var(--radius-sm);
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
  max-width: 100%;
}

.btn-primary {
  background: var(--accent);
  border: 1px solid rgba(147, 197, 253, 0.35);
  color: #ffffff;
}

.btn-primary:hover {
  background: var(--accent-hover);
}

.btn-secondary {
  background: #0d234d;
  border: 1px solid var(--border);
  color: var(--text-primary);
}

.btn-secondary:hover {
  background: #143470;
}

.receipt-scanner-box {
  margin-top: 18px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.scan-receipt-btn {
  background: rgba(16, 185, 129, 0.16);
  border: 1px solid rgba(16, 185, 129, 0.45);
  color: #a7f3d0;
}

.section-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}

.section-header-row h2 {
  margin-bottom: 0;
}

.filter-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
  max-width: 100%;
}

.filter-controls input[type="date"] {
  width: auto;
  min-width: 135px;
  max-width: 100%;
}

.table-responsive {
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}

table {
  width: 100%;
  border-collapse: collapse;
}

th,
td {
  padding: 11px 12px;
  text-align: left;
  border-bottom: 1px solid var(--border);
  font-size: 0.9rem;
}

th {
  color: var(--text-secondary);
  font-size: 0.78rem;
  letter-spacing: 0.05em;
}

.goal-form,
.trial-form {
  display: flex;
  gap: 12px;
  align-items: flex-end;
  flex-wrap: wrap;
}

.goals-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 14px;
}

.plan-options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
  margin-bottom: 18px;
}

.plan-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--surface-elevated);
  cursor: pointer;
}

.plan-card input[type="radio"] {
  width: auto;
}

.pix-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 16px 0;
}

.pix-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

hr {
  border: none;
  border-top: 1px solid var(--border);
  margin: 18px 0;
}

.alert-banner {
  padding: 12px 16px;
  border-radius: var(--radius-sm);
  background: #3b1118;
  border: 1px solid rgba(239, 68, 68, 0.5);
  color: #fecaca;
}

/* ==========================================================================
   RESPONSIVIDADE (TABLETS E TELAS MÉDIAS)
   ========================================================================== */
@media (max-width: 900px) {
  .app-container {
    display: flex;
    flex-direction: column;
  }

  .sidebar {
    position: sticky;
    top: 0;
    z-index: 20;
    width: 100%;
    min-width: 100%;
    height: auto;
    min-height: auto;
    max-height: none;
    overflow-y: visible;
    border-right: none;
    border-bottom: 1px solid var(--border);
    padding: 14px 16px;
    gap: 12px;
  }

  .sidebar-header {
    margin-bottom: 4px;
  }

  .sidebar-nav {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 6px;
  }

  .nav-item {
    width: auto;
    flex: 1 1 auto;
    text-align: center;
    padding: 9px 12px;
  }

  .summary-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* ==========================================================================
   RESPONSIVIDADE (CELULARES)
   ========================================================================== */
@media (max-width: 600px) {
  .main-content {
    padding: 14px 12px;
    gap: 14px;
  }

  .topbar h1 {
    font-size: 1.35rem;
  }

  .card {
    padding: 14px 12px;
  }

  .section-header-row {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .filter-controls {
    width: 100%;
    flex-direction: column;
    align-items: stretch;
  }

  .filter-controls input[type="date"],
  .filter-controls button {
    width: 100%;
    min-width: 0;
  }

  #transactions-section .table-responsive {
    overflow-x: visible;
  }

  #transactions-section table,
  #transactions-section thead,
  #transactions-section tbody,
  #transactions-section tr,
  #transactions-section th,
  #transactions-section td {
    display: block;
    width: 100%;
  }

  #transactions-section thead {
    display: none;
  }

  #transactions-section tr {
    background: var(--surface-elevated);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 10px 12px;
    margin-bottom: 10px;
  }

  #transactions-section td {
    padding: 5px 0;
    border-bottom: none;
    font-size: 0.86rem;
    word-break: break-word;
  }

  #transactions-section td:last-child {
    padding-top: 8px;
    margin-top: 4px;
    border-top: 1px solid var(--border);
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
}

/* ==========================================================================
   IMPRESSÃO
   ========================================================================== */
@media print {
  body {
    background: #ffffff !important;
    background-image: none !important;
    color: #000000 !important;
  }

  body::before,
  body::after,
  .no-print {
    display: none !important;
  }

  .card,
  .summary-card,
  .dashboard-quick-voice {
    background: #ffffff !important;
    color: #000000 !important;
    border: 1px solid #cccccc !important;
  }

  th,
  td {
    color: #000000 !important;
    border-bottom: 1px solid #dddddd !important;
  }
}