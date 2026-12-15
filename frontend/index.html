<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Meu Financeiro</title>
  <link rel="stylesheet" href="styles.css" />
  <style>
    #confirm-card-btn {
      background: linear-gradient(135deg, #34d399 0%, #10b981 48%, #064e3b 100%) !important;
      color: #ffffff !important;
      font-weight: 800 !important;
      font-size: 0.95rem !important;
      letter-spacing: 0.02em;
      border: 1px solid rgba(110, 231, 183, 0.65) !important;
      border-radius: 10px !important;
      padding: 12px 22px !important;
      width: 100%;
      cursor: pointer;
      box-shadow: 0 6px 20px rgba(16, 185, 129, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.35) !important;
      transition: transform 0.18s ease, box-shadow 0.18s ease, filter 0.18s ease !important;
    }

    #confirm-card-btn:hover {
      filter: brightness(1.1);
      transform: translateY(-1px);
      box-shadow: 0 8px 24px rgba(52, 211, 153, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.45) !important;
    }

    #confirm-card-btn:active {
      transform: translateY(0);
    }
  </style>
</head>
<body>
  <!-- Tela de Autenticação -->
  <div id="auth-screen" class="auth-container" style="display: none;">
    <div class="auth-card">
      <h1>Meu Financeiro</h1>
      <p>Acesse sua conta para gerenciar seus lançamentos e metas.</p>

      <form id="login-form">
        <div class="form-group" style="margin-bottom: 12px;">
          <label for="login-email">E-mail</label>
          <input id="login-email" type="email" placeholder="seu@email.com" required />
        </div>
        <div class="form-group" style="margin-bottom: 16px;">
          <label for="login-password">Senha</label>
          <input id="login-password" type="password" placeholder="••••••••" required />
        </div>
        <button type="submit" class="btn-primary" style="width: 100%; margin-bottom: 10px;">Entrar</button>
        <button type="button" id="show-register-btn" class="btn-secondary" style="width: 100%;">Criar conta</button>
      </form>

      <form id="register-form" style="display: none;">
        <div class="form-group" style="margin-bottom: 12px;">
          <label for="reg-name">Nome</label>
          <input id="reg-name" type="text" placeholder="Seu nome" required />
        </div>
        <div class="form-group" style="margin-bottom: 12px;">
          <label for="reg-email">E-mail</label>
          <input id="reg-email" type="email" placeholder="seu@email.com" required />
        </div>
        <div class="form-group" style="margin-bottom: 12px;">
          <label for="reg-password">Senha</label>
          <input id="reg-password" type="password" placeholder="Crie uma senha" required />
        </div>
        <div class="form-group" style="margin-bottom: 12px;">
          <label for="reg-phone">WhatsApp / Telefone (com DDD)</label>
          <input id="reg-phone" type="tel" placeholder="(11) 99999-9999" required />
        </div>
        <div class="form-group" style="margin-bottom: 16px;">
          <label style="display: flex; align-items: flex-start; gap: 8px; font-size: 0.85rem; color: var(--text-secondary); cursor: pointer; line-height: 1.4;">
            <input id="reg-whatsapp-consent" type="checkbox" style="margin-top: 3px; width: auto;" required />
            <span>
              Aceito receber alertas no WhatsApp sobre meu teste grátis de 7 dias e lembretes de renovação da assinatura, conforme a política de privacidade.
            </span>
          </label>
        </div>
        <button type="submit" class="btn-primary" style="width: 100%; margin-bottom: 10px;">Cadastrar</button>
        <button type="button" id="show-login-btn" class="btn-secondary" style="width: 100%;">Já tenho conta</button>
      </form>
    </div>
  </div>

  <!-- Tela Principal do Aplicativo -->
  <div id="app-screen" class="app-container">
    <aside class="sidebar no-print">
      <div>
        <div class="sidebar-header">
          <h2>MEU FINANCEIRO</h2>
          <span class="plan-badge">PRO</span>
        </div>

        <nav class="sidebar-nav">
          <button type="button" class="nav-item active" data-section="dashboard-section">Dashboard</button>
          <button type="button" class="nav-item" data-section="transactions-section">Lançamentos</button>
          <button type="button" class="nav-item" data-section="installments-section">Parcelados</button>
          <button type="button" class="nav-item" data-section="goals-section">Metas</button>
          <button
            type="button"
            id="nav-plans-upgrade-btn"
            class="nav-item"
            data-section="plans-section"
            style="display: flex; align-items: center; justify-content: space-between; gap: 8px;"
          >
            <span>Planos</span>
            <span style="background: linear-gradient(135deg, #f59e0b, #ea580c); color: #111827; font-size: 0.72rem; font-weight: 800; padding: 3px 8px; border-radius: 999px; letter-spacing: 0.04em; box-shadow: 0 2px 10px rgba(245, 158, 11, 0.35);">
              Upgrade
            </span>
          </button>
        </nav>
      </div>

      <div class="sidebar-footer">
        <button type="button" id="logout-btn" class="btn-secondary" style="width: 100%;">Sair</button>
      </div>
    </aside>

    <main class="main-content">
      <header class="topbar">
        <h1>Meu Financeiro</h1>
      </header>

      <!-- Seção Dashboard -->
      <section id="dashboard-section" class="app-section" style="display: flex;">
        <!-- Barra Rápida de Voz -->
        <div class="dashboard-quick-voice no-print">
          <div class="voice-compact-bar">
            <button type="button" id="start-record-btn" class="voice-inline-trigger" title="Gravar lançamento por voz" aria-label="Gravar lançamento por voz">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"></path>
                <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
                <line x1="12" y1="19" x2="12" y2="22"></line>
              </svg>
            </button>

            <div id="voice-waves" class="voice-waves" aria-hidden="true">
              <span></span><span></span><span></span><span></span><span></span>
            </div>

            <span id="voice-status" class="voice-status-inline">Microfone pronto.</span>
          </div>

          <div id="voice-result" class="voice-result-box" style="display: none;">
            <span id="voice-transcript"></span>
          </div>
        </div>

        <!-- Cartões de Resumo -->
        <div class="summary-grid">
          <div class="summary-card balance">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
              <span>SALDO ATUAL</span>
              <button type="button" id="toggle-balance-btn" class="btn-secondary" style="padding: 4px 8px; font-size: 0.78rem;" title="Mostrar ou ocultar saldo">
                👁️
              </button>
            </div>
            <strong id="balance-value">R$ 0,00</strong>
          </div>

          <div class="summary-card income">
            <span>ENTRADAS</span>
            <strong id="income-value">R$ 0,00</strong>
          </div>

          <div class="summary-card expense">
            <span>SAÍDAS</span>
            <strong id="expense-value">R$ 0,00</strong>
          </div>

          <div class="summary-card investment">
            <span>INVESTIMENTOS</span>
            <strong id="investment-value">R$ 0,00</strong>
          </div>
        </div>

        <!-- Alerta e Controle de Consumo Mensal -->
        <div id="monthly-budget-alert" class="card">
          <div class="section-header-row">
            <h2>Controle de Consumo Mensal</h2>
            <span id="monthly-consumption-label" style="color: var(--text-secondary); font-size: 0.9rem;">0% do limite</span>
          </div>
          <div id="monthly-consumption-bar-wrap" style="width: 100%; height: 12px; border-radius: 999px; background: rgba(255, 255, 255, 0.08); overflow: hidden; margin-bottom: 12px;">
            <div id="monthly-consumption-bar" style="width: 0%; height: 100%; background: linear-gradient(90deg, #ef4444, #991b1b); transition: width 0.25s ease;"></div>
          </div>
          <p id="monthly-alert-message" style="color: var(--text-secondary); font-size: 0.9rem;">
            Acompanhe seus gastos mensais e categorias abaixo.
          </p>
        </div>

        <!-- Evolução do Saldo -->
        <div class="card">
          <h2>Evolução do Saldo (R$)</h2>
          <div id="balance-evolution-chart" class="chart-wrapper" style="width: 100%; min-height: 195px;"></div>
        </div>

        <!-- Novo Lançamento -->
        <div class="card no-print">
          <h2>Novo Lançamento</h2>
          <form id="transaction-form">
            <div class="form-grid">
              <div class="form-group">
                <label for="description">Descrição</label>
                <input id="description" type="text" placeholder="Ex: Supermercado, Salário..." required />
              </div>

              <div class="form-group">
                <label for="amount">Valor (R$)</label>
                <input id="amount" type="number" step="0.01" min="0" placeholder="0,00" required />
              </div>

              <div class="form-group">
                <label for="date">Data</label>
                <input id="date" type="date" required />
              </div>

              <div class="form-group">
                <label for="type">Tipo</label>
                <select id="type">
                  <option value="expense">Saída</option>
                  <option value="income">Entrada</option>
                  <option value="investment">Investimento</option>
                </select>
              </div>

              <div class="form-group">
                <label for="category">Categoria</label>
                <select id="category">
                  <option value="Alimentação">Alimentação</option>
                  <option value="Moradia">Moradia</option>
                  <option value="Veículo">Veículo</option>
                  <option value="Saúde">Saúde</option>
                  <option value="Salário">Salário</option>
                  <option value="Investimentos">Investimentos</option>
                  <option value="Outros">Outros</option>
                </select>
              </div>

              <div class="form-group">
                <label for="installments">Parcelas (Opcional)</label>
                <input id="installments" type="number" min="1" max="60" placeholder="1" />
              </div>
            </div>

            <button type="submit" class="btn-primary">Adicionar Lançamento</button>
          </form>

          <div class="receipt-scanner-box">
            <label for="receipt-file-input" style="font-size: 0.85rem; color: var(--text-secondary);">Leitura de comprovante (em breve)</label>
            <input id="receipt-file-input" type="file" accept="image/*,application/pdf" />
            <button type="button" id="scan-receipt-btn" class="scan-receipt-btn">Escanear Comprovante</button>
          </div>
        </div>
      </section>

      <!-- Seção Lançamentos -->
      <section id="transactions-section" class="app-section" style="display: none;">
        <div class="card">
          <div class="section-header-row">
            <h2>Histórico de Lançamentos</h2>
            <div class="filter-controls no-print">
              <input id="filter-start-date" type="date" aria-label="Data inicial" />
              <input id="filter-end-date" type="date" aria-label="Data final" />
              <button type="button" id="clear-filter-btn" class="btn-secondary">Limpar</button>
              <button type="button" id="print-report-btn" class="btn-primary">Imprimir / PDF</button>
            </div>
          </div>

          <div class="table-responsive">
            <table>
              <thead>
                <tr>
                  <th>DATA</th>
                  <th>DESCRIÇÃO</th>
                  <th>CATEGORIA</th>
                  <th>TIPO</th>
                  <th>VALOR</th>
                  <th class="no-print">AÇÕES</th>
                </tr>
              </thead>
              <tbody id="transactions-tbody"></tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- Seção Parcelados -->
      <section id="installments-section" class="app-section" style="display: none;">
        <div class="card">
          <div class="section-header-row">
            <h2>Controle de Compras Parceladas</h2>
          </div>
          <p style="color: var(--text-secondary); font-size: 0.9rem; margin-bottom: 16px;">
            Veja o parcelamento, o valor total, quantas parcelas restam e o valor que resta pagar. Clique em <strong>Pagar 1 Parcela</strong> a cada pagamento.
          </p>
          <div id="installments-list" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: 14px;"></div>
        </div>
      </section>

      <!-- Seção Metas -->
      <section id="goals-section" class="app-section" style="display: none;">
        <div class="card">
          <h2>Metas Financeiras &amp; Limite Mensal</h2>
          <form id="goal-form" class="goal-form" style="margin-bottom: 18px;">
            <div class="form-group">
              <label for="goal-title">Nome da Meta</label>
              <input id="goal-title" type="text" placeholder="Ex: Reserva de emergência" />
            </div>
            <div class="form-group">
              <label for="goal-target">Valor Alvo (R$)</label>
              <input id="goal-target" type="number" step="0.01" min="0" placeholder="0,00" />
            </div>
            <button type="submit" class="btn-primary">Salvar Meta</button>
          </form>
          <div id="goals-list" class="goals-grid"></div>
        </div>
      </section>

      <!-- Seção Planos -->
      <section id="plans-section" class="app-section" style="display: none;">
        <div class="card">
          <h2>Planos</h2>
          <p style="color: var(--text-secondary); font-size: 0.92rem; margin-bottom: 18px;">
            Escolha o plano desejado e clique em <strong>Fazer Upgrade</strong> para escolher a forma de pagamento.
          </p>

          <div class="plan-options" style="margin-bottom: 18px;">
            <label class="plan-card">
              <input type="radio" name="plan" value="mensal" checked />
              <span>Plano Mensal</span>
            </label>
            <label class="plan-card">
              <input type="radio" name="plan" value="anual" />
              <span>Plano Anual</span>
            </label>
          </div>

          <button
            type="button"
            id="open-checkout-btn"
            onclick="const checkout = document.getElementById('checkout-panel'); checkout.style.display = 'block'; checkout.scrollIntoView({ behavior: 'smooth', block: 'nearest' });"
            style="background: linear-gradient(135deg, #f59e0b, #ea580c); color: #111827; font-weight: 800; border: none; padding: 11px 20px; border-radius: 8px; cursor: pointer; box-shadow: 0 4px 14px rgba(245, 158, 11, 0.35);"
          >
            Fazer Upgrade
          </button>

          <!-- Etapa interna de pagamento (exibida ao clicar em Fazer Upgrade) -->
          <div id="checkout-panel" style="display: none; margin-top: 22px; padding-top: 20px; border-top: 1px solid rgba(255, 255, 255, 0.12);">
            <h3 style="margin-bottom: 12px; font-size: 1rem;">Escolha a forma de pagamento</h3>

            <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 16px;">
              <button
                type="button"
                id="select-pix-btn"
                class="btn-secondary"
                onclick="document.getElementById('pix-payment-box').style.display = 'block'; document.getElementById('card-payment-box').style.display = 'none';"
              >
                Pagar via Pix
              </button>
              <button
                type="button"
                id="select-card-btn"
                class="btn-secondary"
                onclick="document.getElementById('card-payment-box').style.display = 'block'; document.getElementById('pix-payment-box').style.display = 'none';"
              >
                Pagar com Cartão de Crédito
              </button>
            </div>

            <div id="pix-payment-box" class="pix-box" style="display: none;">
              <label for="pix-key-input" style="font-size: 0.85rem; color: var(--text-secondary);">Chave Pix / Copia e Cola</label>
              <input id="pix-key-input" type="text" value="celiorobertomorais@hotmail.com" readonly />
              <div class="pix-actions">
                <button type="button" id="copy-pix-btn" class="btn-secondary">Copiar Chave Pix</button>
              </div>
            </div>

            <div id="card-payment-box" style="display: none; max-width: 420px;">
              <div class="form-group" style="margin-bottom: 10px;">
                <label for="card-number">Número do cartão</label>
                <input id="card-number" type="text" placeholder="0000 0000 0000 0000" />
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px;">
                <div class="form-group">
                  <label for="card-expiry">Validade</label>
                  <input id="card-expiry" type="text" placeholder="MM/AA" />
                </div>
                <div class="form-group">
                  <label for="card-cvv">CVV</label>
                  <input id="card-cvv" type="text" placeholder="123" />
                </div>
              </div>
              <button type="button" id="confirm-card-btn">Confirmar Pagamento no Cartão</button>
            </div>
          </div>
        </div>
      </section>
    </main>
  </div>

  <script src="script.js?v=1.0.2"></script>
</body>
</html>