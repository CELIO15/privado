function renderBalanceEvolutionChart() {

const container = document.getElementById('balance-evolution-chart');

if (!container) return;



const sorted = [...state.transactions].sort((a, b) =>

String(a.date || '').localeCompare(String(b.date || ''))

);



const points = [{ label: 'Início', value: 0 }];

let running = 0;

for (const tx of sorted) {

const amt = Number(tx.amount) || 0;

if (tx.type === 'income') {

running += amt;

} else {

running -= amt;

}

const d = String(tx.date || '').slice(5, 10);

const label = d ? `${d.slice(3, 5)}/${d.slice(0, 2)}` : '';

points.push({ label, value: Number(running.toFixed(2)) });

}



if (points.length === 1) {

points.push({ label: 'Hoje', value: 0 });

}



const width = 680;

const height = 195;

const padX = 36;

const padTop = 22;

const padBottom = 30;

const innerW = width - padX * 2;

const innerH = height - padTop - padBottom;



const values = points.map((p) => p.value);

let minVal = Math.min(...values, 0);

let maxVal = Math.max(...values, 0);

if (minVal === maxVal) {

maxVal = minVal + 100;

}

const range = maxVal - minVal;



const coords = points.map((p, idx) => {

const x = padX + (idx / Math.max(1, points.length - 1)) * innerW;

const y = padTop + (1 - (p.value - minVal) / range) * innerH;

return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), ...p };

});



const linePath = coords

.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`)

.join(' ');



const baselineY = padTop + innerH;

const areaPath =

`${linePath} L ${coords[coords.length - 1].x} ${baselineY} ` +

`L ${coords[0].x} ${baselineY} Z`;



const lastPt = coords[coords.length - 1];

const maxLabel = state.hideBalance ? 'R$ ••••' : formatBRL(maxVal);

const minLabel = state.hideBalance ? 'R$ ••••' : formatBRL(minVal);

const lastLabel = state.hideBalance ? 'R$ ••••' : formatBRL(lastPt.value);



const step = Math.max(1, Math.ceil(coords.length / 6));

const xLabelsSvg = coords

.filter((_, idx) => idx === 0 || idx === coords.length - 1 || idx % step === 0)

.map(

(c) =>

`<text x="${c.x}" y="${height - 8}" text-anchor="middle" fill="#94a3b8" font-size="11">${escapeHtml(c.label)}</text>`

)

.join('');



const dotsSvg = coords

.map(

(c) =>

`<circle cx="${c.x}" cy="${c.y}" r="${c === lastPt ? 5 : 3.2}" fill="#93c5fd" stroke="#0f172a" stroke-width="1.6" />`

)

.join('');



container.innerHTML = `

<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="none" style="display: block; overflow: visible;">

<defs>

<linearGradient id="blueAreaGrad" x1="0" y1="0" x2="0" y2="1">

<stop offset="0%" stop-color="#3b82f6" stop-opacity="0.72" />

<stop offset="45%" stop-color="#2563eb" stop-opacity="0.38" />

<stop offset="80%" stop-color="#1d4ed8" stop-opacity="0.16" />

<stop offset="100%" stop-color="#0f172a" stop-opacity="0.02" />

</linearGradient>

<linearGradient id="blueLineGrad" x1="0" y1="0" x2="1" y2="0">

<stop offset="0%" stop-color="#38bdf8" />

<stop offset="50%" stop-color="#3b82f6" />

<stop offset="100%" stop-color="#93c5fd" />

</linearGradient>

</defs>



<line x1="${padX}" y1="${padTop}" x2="${width - padX}" y2="${padTop}" stroke="rgba(148,163,184,0.16)" stroke-dasharray="4 4" />

<line x1="${padX}" y1="${baselineY}" x2="${width - padX}" y2="${baselineY}" stroke="rgba(148,163,184,0.22)" />



<path d="${areaPath}" fill="url(#blueAreaGrad)" />

<path d="${linePath}" fill="none" stroke="url(#blueLineGrad)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />



${dotsSvg}



<text x="${padX}" y="${padTop - 6}" fill="#94a3b8" font-size="11">${escapeHtml(maxLabel)}</text>

<text x="${padX}" y="${baselineY - 6}" fill="#94a3b8" font-size="11">${escapeHtml(minLabel)}</text>

<text x="${width - padX}" y="${padTop - 6}" text-anchor="end" fill="#93c5fd" font-size="11" font-weight="700">Atual: ${escapeHtml(lastLabel)}</text>



${xLabelsSvg}

</svg>

`;

}



function renderDashboard() {

const { income, expense, investment, balance, referenceIncome } = computeSummary();

const mask = (val) => (state.hideBalance ? 'R$ ••••' : formatBRL(val));



const balanceEl = document.getElementById('balance-value');

const incomeEl = document.getElementById('income-value');

const expenseEl = document.getElementById('expense-value');

const investmentEl = document.getElementById('investment-value');



if (balanceEl) balanceEl.textContent = mask(balance);

if (incomeEl) incomeEl.textContent = mask(income);

if (expenseEl) expenseEl.textContent = mask(expense);

if (investmentEl) investmentEl.textContent = mask(investment);



const userLimit = Number(state.monthlyLimit) > 0 ? Number(state.monthlyLimit) : 0;

const referenceBase = userLimit;

const pct =

referenceBase > 0

? Math.min(100, Math.max(0, Math.round((expense / referenceBase) * 100)))

: 0;



const limitBar = document.getElementById('monthly-consumption-bar');

const limitLabel = document.getElementById('monthly-consumption-label');

const alertMsg = document.getElementById('monthly-alert-message');



if (limitBar) limitBar.style.width = `${pct}%`;

if (limitLabel) {

if (state.hideBalance) {

limitLabel.textContent = '••% da receita';

} else if (referenceBase > 0) {

limitLabel.textContent = `${pct}% de ${formatBRL(referenceBase)}`;

} else {

limitLabel.textContent = 'Defina sua receita mensal';

}

}

if (alertMsg) {

if (state.hideBalance) {

alertMsg.textContent = 'Valores ocultos no modo privacidade.';

} else if (referenceBase <= 0) {

alertMsg.textContent = 'Informe abaixo a sua receita mensal para acompanhar o consumo.';

} else if (expense > referenceBase) {

alertMsg.textContent = `Atenção: consumo acima da sua receita (${formatBRL(referenceBase)}).`;

} else {

alertMsg.textContent = `Receita de referência: ${formatBRL(referenceBase)} (entradas: ${formatBRL(referenceIncome)}).`;

}

}



if (typeof ensureEditableMonthlyLimitControl === 'function') {

ensureEditableMonthlyLimitControl();

}

renderBalanceEvolutionChart();

}



function getFilteredTransactions() {

return state.transactions.filter((tx) => {

const txDate = String(tx.date || '').slice(0, 10);

if (state.filterStartDate && txDate < state.filterStartDate) return false;

if (state.filterEndDate && txDate > state.filterEndDate) return false;

return true;

});

}



function renderTransactions() {

const tbody = document.getElementById('transactions-tbody');

if (!tbody) return;



const filtered = getFilteredTransactions();

if (!filtered.length) {

tbody.innerHTML =

'<tr><td colspan="6" style="color: var(--text-secondary); padding: 14px;">Nenhum lançamento encontrado no período.</td></tr>';

return;

}



const trashIconSvg = `

<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">

<polyline points="3 6 5 6 21 6"></polyline>

<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>

<path d="M10 11v6"></path>

<path d="M14 11v6"></path>

<path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path>

</svg>

`;



tbody.innerHTML = filtered

.map((tx) => {

const isIncome = tx.type === 'income';

const isInvestment = tx.type === 'investment';

const sign = isIncome ? '+' : '-';

const color = isIncome ? '#10b981' : isInvestment ? '#3b82f6' : '#ef4444';

const typeLabel = isIncome ? 'Entrada' : isInvestment ? 'Investimento' : 'Saída';

const instBadge =

tx.totalInstallments && tx.totalInstallments > 1

? ` <span style="font-size: 0.78rem; color: var(--text-secondary);">(${tx.installmentNumber || 1}/${tx.totalInstallments}x)</span>`

: '';

const amountText = state.hideBalance ? `${sign} R$ ••••` : `${sign} ${formatBRL(tx.amount)}`;



return `

<tr data-id="${escapeHtml(tx.id)}">

<td>${formatDateBR(tx.date)}</td>

<td>${escapeHtml(tx.description)}${instBadge}</td>

<td>${escapeHtml(tx.category || 'Outros')}</td>

<td>${typeLabel}</td>

<td style="color: ${color}; font-weight: 700; white-space: nowrap;">${amountText}</td>

<td class="no-print">

<button

type="button"

class="delete-tx-btn"

data-delete-id="${escapeHtml(tx.id)}"

title="Excluir lançamento"

aria-label="Excluir lançamento"

style="background: transparent; border: none; color: #94a3b8; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 5px; border-radius: 6px;"

>${trashIconSvg}</button>

</td>

</tr>

`;

})

.join('');



tbody.querySelectorAll('.delete-tx-btn').forEach((btn) => {

btn.addEventListener('click', (e) => {

e.stopPropagation();

const idToDelete = btn.dataset.deleteId;

state.transactions = state.transactions.filter((item) => item.id !== idToDelete);

saveState();

renderAll();

});

});

}



function renderInstallments() {

const listEl = document.getElementById('installments-list');

if (!listEl) return;



listEl.style.width = '100%';

listEl.style.margin = '0';

listEl.style.padding = '0';

listEl.style.display = 'block';

listEl.style.textAlign = 'left';



const installmentTxs = state.transactions

.filter((tx) => Number(tx.totalInstallments) > 1)

.sort((a, b) => {

const dCmp = String(a.date || '').localeCompare(String(b.date || ''));

if (dCmp !== 0) return dCmp;

return (Number(a.installmentNumber) || 1) - (Number(b.installmentNumber) || 1);

});



if (!installmentTxs.length) {

listEl.innerHTML =

'<p style="color: var(--text-secondary); font-size: 0.9rem; margin: 0;">Nenhuma compra parcelada cadastrada.</p>';

return;

}



const totalRemaining = installmentTxs

.filter((tx) => !tx.isPaid)

.reduce((acc, tx) => acc + (Number(tx.amount) || 0), 0);

const paidCount = installmentTxs.filter((tx) => Boolean(tx.isPaid)).length;

const totalCount = installmentTxs.length;



const summaryHtml = `

<div style="display: flex; justify-content: flex-start; align-items: center; flex-wrap: wrap; gap: 16px; width: 100%; margin-bottom: 10px; font-size: 0.85rem; color: var(--text-secondary);">

<span>${paidCount}/${totalCount} parcelas pagas</span>

<span>Restante: <strong style="color: #f8fafc;">${state.hideBalance ? 'R$ ••••' : formatBRL(totalRemaining)}</strong></span>

</div>

`;



const rowsHtml = installmentTxs

.map((tx) => {

const num = Number(tx.installmentNumber) || 1;

const total = Number(tx.totalInstallments) || 2;

const paid = Boolean(tx.isPaid);

const amountText = state.hideBalance ? 'R$ ••••' : formatBRL(tx.amount);



return `

<tr data-tx-id="${escapeHtml(tx.id)}" style="border-bottom: 1px solid rgba(148,163,184,0.14);">

<td style="padding: 9px 10px 9px 0; text-align: left; white-space: nowrap;">${formatDateBR(tx.date)}</td>

<td style="padding: 9px 10px; text-align: left;">

<strong>${escapeHtml(tx.description)}</strong>

<span style="font-size: 0.78rem; color: var(--text-secondary); margin-left: 4px;">${num}/${total}x</span>

</td>

<td style="padding: 9px 10px; text-align: left; white-space: nowrap; font-weight: 700;">${amountText}</td>

<td style="padding: 9px 10px; text-align: left; white-space: nowrap;">

<span style="font-size: 0.78rem; padding: 3px 8px; border-radius: 999px; background: ${paid ? 'rgba(16,185,129,0.16)' : 'rgba(245,158,11,0.16)'}; color: ${paid ? '#34d399' : '#fbbf24'};">

${paid ? 'Paga' : 'Pendente'}

</span>

</td>

<td class="no-print" style="padding: 9px 0 9px 10px; text-align: left; white-space: nowrap;">

<button

type="button"

class="toggle-installment-btn"

data-tx-id="${escapeHtml(tx.id)}"

style="padding: 5px 12px; border-radius: 7px; border: 1px solid ${paid ? 'rgba(148,163,184,0.35)' : '#10b981'}; background: ${paid ? 'transparent' : '#10b981'}; color: ${paid ? '#e2e8f0' : '#052e16'}; font-size: 0.8rem; font-weight: 700; cursor: pointer;"

>

${paid ? 'Desfazer' : 'Pagar'}

</button>

</td>

</tr>

`;

})

.join('');



listEl.innerHTML = `

${summaryHtml}

<div style="width: 100%; overflow-x: auto;">

<table style="width: 100%; border-collapse: collapse; font-size: 0.88rem; table-layout: auto; text-align: left;">

<thead>

<tr style="text-align: left; color: var(--text-secondary); border-bottom: 1px solid rgba(148,163,184,0.24);">

<th style="padding: 8px 10px 8px 0; text-align: left; white-space: nowrap;">Vencimento</th>

<th style="padding: 8px 10px; text-align: left;">Compra / Parcela</th>

<th style="padding: 8px 10px; text-align: left; white-space: nowrap;">Valor</th>

<th style="padding: 8px 10px; text-align: left; white-space: nowrap;">Status</th>

<th class="no-print" style="padding: 8px 0 8px 10px; text-align: left; white-space: nowrap;">Ação</th>

</tr>

</thead>

<tbody>${rowsHtml}</tbody>

</table>

</div>

`;



listEl.querySelectorAll('.toggle-installment-btn').forEach((btn) => {

btn.addEventListener('click', () => {

const txId = btn.dataset.txId;

const targetTx = state.transactions.find((t) => t.id === txId);

if (targetTx) {

targetTx.isPaid = !targetTx.isPaid;

saveState();

renderInstallments();

}

});

});

}



function ensureVoiceWaveStyles() {

if (document.getElementById('voice-wave-style')) return;

const style = document.createElement('style');

style.id = 'voice-wave-style';

style.textContent = `

@keyframes mfWaveBounce {

0%, 100% { transform: scaleY(0.35); opacity: 0.55; }

50% { transform: scaleY(1); opacity: 1; }

}

.voice-wave.active span,

.voice-wave.is-recording span,

.voice-wave.listening span,

#voice-wave.active span {

animation: mfWaveBounce 0.75s ease-in-out infinite;

}

`;

document.head.appendChild(style);

}



function setVoiceRecordingUI(isRecording) {

state.isRecording = Boolean(isRecording);

ensureVoiceWaveStyles();



const btn = typeof getVoiceButton === 'function' ? getVoiceButton() : null;

const waveContainer =

document.getElementById('voice-wave') ||

document.querySelector('.voice-wave, [data-role="voice-wave"]');



if (btn) {

btn.classList.toggle('is-recording', state.isRecording);

btn.classList.toggle('recording', state.isRecording);

btn.classList.toggle('listening', state.isRecording);

btn.setAttribute('aria-pressed', state.isRecording ? 'true' : 'false');

btn.style.transform = '';

btn.disabled = false;

}



if (waveContainer) {

waveContainer.classList.toggle('active', state.isRecording);

waveContainer.classList.toggle('is-recording', state.isRecording);

waveContainer.classList.toggle('listening', state.isRecording);

}

}



function normalizeVoiceNumberWords(raw) {

let txt = String(raw || '').toLowerCase();



const units = {

zero: 0, um: 1, uma: 1, dois: 2, duas: 2, três: 3, tres: 3,

quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,

dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14,

quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19

};

const tens = {

vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50,

sessenta: 60, setenta: 70, oitenta: 80, noventa: 90

};

const hundreds = {

cem: 100, cento: 100, duzentos: 200, duzentas: 200,

trezentos: 300, trezentas: 300, quatrocentos: 400, quatrocentas: 400,

quinhentos: 500, quinhentas: 500, seiscentos: 600, seiscentas: 600,

setecentos: 700, setecentas: 700, oitocentos: 800, oitocentas: 800,

novecentos: 900, novecentas: 900

};



txt = txt

.replace(/\brs\b|\breais?\b|\b real\b/gi, ' ')

.replace(/\bcentavos?\b/gi, ' ')

.replace(/\bvírgula\b|\bvirgula\b/gi, ',')

.replace(/\be\s+meio\b/gi, ',50')

.replace(/\bmeia\b/gi, ',50');



txt = txt.replace(

/\b(?:(um|uma|dois|duas|três|tres|quatro|cinco|seis|sete|oito|nove|\d+)\s+)?mil\b/gi,

(_, mult) => {

const m = mult ? (units[mult.toLowerCase()] ?? parseInt(mult, 10)) : 1;

return String((Number.isFinite(m) ? m : 1) * 1000);

}

);



const wordTokens = Object.keys({ ...hundreds, ...tens, ...units }).join('|');

const comboRegex = new RegExp(`\\b(?:${wordTokens})(?:\\s+(?:e\\s+)?(?:${wordTokens}))*\\b`, 'gi');

txt = txt.replace(comboRegex, (match) => {

const parts = match

.toLowerCase()

.split(/\s+/)

.filter((p) => p && p !== 'e');

let total = 0;

let hasAny = false;

for (const p of parts) {

if (hundreds[p] !== undefined) {

total += hundreds[p];

hasAny = true;

} else if (tens[p] !== undefined) {

total += tens[p];

hasAny = true;

} else if (units[p] !== undefined) {

total += units[p];

hasAny = true;

}

}

return hasAny ? String(total) : match;

});



return txt;

}



function parseVoiceTransaction(rawTranscript) {

const original = String(rawTranscript || '').trim();

if (!original) return null;



const normalized = normalizeVoiceNumberWords(original);



let type = 'expense';

if (/\b(recebi|salário|salario|entrada|ganhei|freela|pix\s+recebido|venda)\b/i.test(normalized)) {

type = 'income';

} else if (/\b(investi|investimento|tesouro|cdb|ação|acao|ações|acoes|fii|cripto)\b/i.test(normalized)) {

type = 'investment';

}



const totalInstallments = typeof detectInstallmentsFromText === 'function'

? detectInstallmentsFromText(normalized)

: 1;



const withoutInstallments = normalized.replace(

/\b(?:em|de|parcelado\s+em|até)?\s*\d{1,2}\s*(?:x|vezes|parcelas?)\b/gi,

' '

);



const moneyMatches = [

...withoutInstallments.matchAll(

/(?:r\$\s*)?(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/gi

)

];



let amount = 0;

for (const m of moneyMatches) {

const candidate = sanitizeReceiptAmount(parseCurrencyInput(m[1]));

if (candidate !== null && candidate > amount) {

amount = candidate;

}

}



if (!amount || amount <= 0) return null;



let category = 'Outros';

if (/\b(mercado|supermercado|feira|padaria|açougue|acougue|hortifruti)\b/i.test(normalized)) {

category = 'Alimentação';

} else if (/\b(uber|99|gasolina|combustível|combustivel|ônibus|onibus|metrô|metro|estacionamento)\b/i.test(normalized)) {

category = 'Transporte';

} else if (/\b(aluguel|condomínio|condominio|luz|energia|água|agua|internet|gás|gas)\b/i.test(normalized)) {

category = 'Moradia';

} else if (/\b(farmácia|farmacia|médico|medico|consulta|exame|remédio|remedio)\b/i.test(normalized)) {

category = 'Saúde';

} else if (type === 'income') {

category = 'Receita';

} else if (type === 'investment') {

category = 'Investimentos';

}



const description = original

.replace(/\b(gastei|paguei|comprei|recebi|ganhei|investi|no\s+crédito|no\s+debito|no\s+débito|no\s+pix|em\s+\d+\s*(?:x|vezes|parcelas?))\b/gi, ' ')

.replace(/\b(?:r\$\s*)?\d+(?:[.,]\d{1,2})?\b/gi, ' ')

.replace(/\s+/g, ' ')

.trim() || (type === 'income' ? 'Entrada por Voz' : 'Lançamento por Voz');



return {

description: description.slice(0, 60),

amount,

type,

category,

totalInstallments

};

}



function submitVoiceTransactionAuto(parsed) {

if (!parsed || !parsed.amount || parsed.amount <= 0 || typeof addTransaction !== 'function') {

return false;

}



const descInput = document.getElementById('description');

const amtInput = document.getElementById('amount');

const typeInput = document.getElementById('type');

const catInput = document.getElementById('category');

const instInput = document.getElementById('installments');



if (descInput) descInput.value = parsed.description;

if (amtInput) amtInput.value = parsed.amount.toFixed(2);

if (typeInput) typeInput.value = parsed.type;

if (catInput) catInput.value = parsed.category;

if (instInput) instInput.value = String(parsed.totalInstallments);



const created = addTransaction({

description: parsed.description,

amount: parsed.amount,

type: parsed.type,

category: parsed.category,

date: todayISO(),

totalInstallments: parsed.totalInstallments,

isPaid: true

});



if (descInput) descInput.value = '';

if (amtInput) amtInput.value = '';

if (instInput) instInput.value = '1';



return Array.isArray(created) && created.length > 0;

}



function showVoiceResultPreview(transcript, parsed) {

const resultBox = document.getElementById('voice-result');

if (!resultBox) return;

resultBox.style.display = 'block';

if (parsed) {

resultBox.textContent =

`"${transcript}" → ${parsed.description} (${formatBRL(parsed.amount)}${parsed.totalInstallments > 1 ? ` em ${parsed.totalInstallments}x` : ''})`;

} else {

resultBox.textContent = `"${transcript}"`;

}

}



function stopVoiceRecognition(reason = 'done') {

if (activeRecognition) {

try {

activeRecognition.onresult = null;

activeRecognition.onerror = null;

activeRecognition.onend = null;

activeRecognition.stop();

} catch (_) {}

activeRecognition = null;

}

setVoiceRecordingUI(false);

if (reason === 'cancel' && typeof resetVoicePrompt === 'function') {

resetVoicePrompt();

}

}



function startVoiceRecognition() {

const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

if (!SpeechRec) {

setVoiceRecordingUI(false);

notifyUser('Reconhecimento de voz não suportado neste navegador.', 4000);

return;

}



if (state.isRecording || activeRecognition) {

stopVoiceRecognition('done');

return;

}



voiceTranscriptBuffer = '';

let autoSubmitted = false;



const rec = new SpeechRec();

rec.lang = 'pt-BR';

rec.interimResults = true;

rec.continuous = false;

rec.maxAlternatives = 1;

activeRecognition = rec;



setVoiceRecordingUI(true);

notifyUser('Ouvindo... fale valor, descrição e parcelas.', 0);



rec.onresult = (event) => {

let interim = '';

let finalText = '';

for (let i = event.resultIndex; i < event.results.length; i++) {

const res = event.results[i];

const txt = (res && res[0] && res[0].transcript) || '';

if (res.isFinal) {

finalText += txt;

} else {

interim += txt;

}

}

const combined = (finalText || interim).trim();

if (combined) {

voiceTranscriptBuffer = combined;

showVoiceResultPreview(combined, parseVoiceTransaction(combined));

}

};



rec.onerror = (event) => {

const code = (event && event.error) || 'unknown';

stopVoiceRecognition('error');

if (code === 'not-allowed' || code === 'service-not-allowed') {

notifyUser('Permissão do microfone bloqueada no navegador.', 4500);

} else if (code === 'no-speech') {

notifyUser('Nenhuma fala detectada. Tente novamente.', 3500);

} else if (code === 'network') {

notifyUser('Falha de rede no reconhecimento de voz.', 3500);

} else {

notifyUser('Não foi possível capturar o áudio. Tente de novo.', 3500);

}

};



rec.onend = () => {

const spoken = String(voiceTranscriptBuffer || '').trim();

voiceTranscriptBuffer = '';

stopVoiceRecognition('done');



if (!spoken || autoSubmitted) {

if (typeof resetVoicePrompt === 'function') resetVoicePrompt();

return;

}



const parsed = parseVoiceTransaction(spoken);

if (!parsed || parsed.amount <= 0) {

notifyUser(`Ouvi "${spoken}", mas não identifiquei o valor.`, 4000);

return;

}



autoSubmitted = true;

const saved = submitVoiceTransactionAuto(parsed);

if (saved) {

notifyUser(`Enviado por voz: ${parsed.description} (${formatBRL(parsed.amount)}).`, 3500);

} else {

notifyUser('Lançamento já registrado.', 2500);

}

};



try {

rec.start();

} catch (err) {

console.error('Erro ao iniciar reconhecimento de voz:', err);

stopVoiceRecognition('error');

notifyUser('Erro ao destravar o microfone. Recarregue se persistir.', 4000);

}

}



function initVoiceInput() {

setVoiceRecordingUI(false);



const voiceBtn = typeof getVoiceButton === 'function' ? getVoiceButton() : null;

if (voiceBtn && !voiceBtn.dataset.voiceBound) {

voiceBtn.dataset.voiceBound = '1';

voiceBtn.addEventListener('click', (e) => {

e.preventDefault();

if (state.isRecording) {

stopVoiceRecognition('done');

} else {

startVoiceRecognition();

}

});

}



document.querySelectorAll('button').forEach((btn) => {

if (btn.dataset.voiceBound === '1') return;

const label = `${btn.id || ''} ${btn.getAttribute('aria-label') || ''} ${btn.textContent || ''}`.toLowerCase();

if (/\b(microfone|falar|áudio|audio|voz)\b/.test(label)) {

btn.dataset.voiceBound = '1';

btn.addEventListener('click', (e) => {

e.preventDefault();

if (state.isRecording) {

stopVoiceRecognition('done');

} else {

startVoiceRecognition();

}

});

}

});

}

})();Function renderBalanceEvolutionChart() {

const container = document.getElementById('balance-evolution-chart');

if (!container) return;



const sorted = [...state.transactions].sort((a, b) =>

String(a.date || '').localeCompare(String(b.date || ''))

);



const points = [{ label: 'Início', value: 0 }];

let running = 0;

for (const tx of sorted) {

const amt = Number(tx.amount) || 0;

if (tx.type === 'income') {

running += amt;

} else {

running -= amt;

}

const d = String(tx.date || '').slice(5, 10);

const label = d ? `${d.slice(3, 5)}/${d.slice(0, 2)}` : '';

points.push({ label, value: Number(running.toFixed(2)) });

}



if (points.length === 1) {

points.push({ label: 'Hoje', value: 0 });

}



const width = 680;

const height = 195;

const padX = 36;

const padTop = 22;

const padBottom = 30;

const innerW = width - padX * 2;

const innerH = height - padTop - padBottom;



const values = points.map((p) => p.value);

let minVal = Math.min(...values, 0);

let maxVal = Math.max(...values, 0);

if (minVal === maxVal) {

maxVal = minVal + 100;

}

const range = maxVal - minVal;



const coords = points.map((p, idx) => {

const x = padX + (idx / Math.max(1, points.length - 1)) * innerW;

const y = padTop + (1 - (p.value - minVal) / range) * innerH;

return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), ...p };

});



const linePath = coords

.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`)

.join(' ');



const baselineY = padTop + innerH;

const areaPath =

`${linePath} L ${coords[coords.length - 1].x} ${baselineY} ` +

`L ${coords[0].x} ${baselineY} Z`;



const lastPt = coords[coords.length - 1];

const maxLabel = state.hideBalance ? 'R$ ••••' : formatBRL(maxVal);

const minLabel = state.hideBalance ? 'R$ ••••' : formatBRL(minVal);

const lastLabel = state.hideBalance ? 'R$ ••••' : formatBRL(lastPt.value);



const step = Math.max(1, Math.ceil(coords.length / 6));

const xLabelsSvg = coords

.filter((_, idx) => idx === 0 || idx === coords.length - 1 || idx % step === 0)

.map(

(c) =>

`<text x="${c.x}" y="${height - 8}" text-anchor="middle" fill="#94a3b8" font-size="11">${escapeHtml(c.label)}</text>`

)

.join('');



const dotsSvg = coords

.map(

(c) =>

`<circle cx="${c.x}" cy="${c.y}" r="${c === lastPt ? 5 : 3.2}" fill="#93c5fd" stroke="#0f172a" stroke-width="1.6" />`

)

.join('');



container.innerHTML = `

<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="none" style="display: block; overflow: visible;">

<defs>

<linearGradient id="blueAreaGrad" x1="0" y1="0" x2="0" y2="1">

<stop offset="0%" stop-color="#3b82f6" stop-opacity="0.72" />

<stop offset="45%" stop-color="#2563eb" stop-opacity="0.38" />

<stop offset="80%" stop-color="#1d4ed8" stop-opacity="0.16" />

<stop offset="100%" stop-color="#0f172a" stop-opacity="0.02" />

</linearGradient>

<linearGradient id="blueLineGrad" x1="0" y1="0" x2="1" y2="0">

<stop offset="0%" stop-color="#38bdf8" />

<stop offset="50%" stop-color="#3b82f6" />

<stop offset="100%" stop-color="#93c5fd" />

</linearGradient>

</defs>



<line x1="${padX}" y1="${padTop}" x2="${width - padX}" y2="${padTop}" stroke="rgba(148,163,184,0.16)" stroke-dasharray="4 4" />

<line x1="${padX}" y1="${baselineY}" x2="${width - padX}" y2="${baselineY}" stroke="rgba(148,163,184,0.22)" />



<path d="${areaPath}" fill="url(#blueAreaGrad)" />

<path d="${linePath}" fill="none" stroke="url(#blueLineGrad)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />



${dotsSvg}



<text x="${padX}" y="${padTop - 6}" fill="#94a3b8" font-size="11">${escapeHtml(maxLabel)}</text>

<text x="${padX}" y="${baselineY - 6}" fill="#94a3b8" font-size="11">${escapeHtml(minLabel)}</text>

<text x="${width - padX}" y="${padTop - 6}" text-anchor="end" fill="#93c5fd" font-size="11" font-weight="700">Atual: ${escapeHtml(lastLabel)}</text>



${xLabelsSvg}

</svg>

`;

}



function renderDashboard() {

const { income, expense, investment, balance, referenceIncome } = computeSummary();

const mask = (val) => (state.hideBalance ? 'R$ ••••' : formatBRL(val));



const balanceEl = document.getElementById('balance-value');

const incomeEl = document.getElementById('income-value');

const expenseEl = document.getElementById('expense-value');

const investmentEl = document.getElementById('investment-value');



if (balanceEl) balanceEl.textContent = mask(balance);

if (incomeEl) incomeEl.textContent = mask(income);

if (expenseEl) expenseEl.textContent = mask(expense);

if (investmentEl) investmentEl.textContent = mask(investment);



const userLimit = Number(state.monthlyLimit) > 0 ? Number(state.monthlyLimit) : 0;

const referenceBase = userLimit;

const pct =

referenceBase > 0

? Math.min(100, Math.max(0, Math.round((expense / referenceBase) * 100)))

: 0;



const limitBar = document.getElementById('monthly-consumption-bar');

const limitLabel = document.getElementById('monthly-consumption-label');

const alertMsg = document.getElementById('monthly-alert-message');



if (limitBar) limitBar.style.width = `${pct}%`;

if (limitLabel) {

if (state.hideBalance) {

limitLabel.textContent = '••% da receita';

} else if (referenceBase > 0) {

limitLabel.textContent = `${pct}% de ${formatBRL(referenceBase)}`;

} else {

limitLabel.textContent = 'Defina sua receita mensal';

}

}

if (alertMsg) {

if (state.hideBalance) {

alertMsg.textContent = 'Valores ocultos no modo privacidade.';

} else if (referenceBase <= 0) {

alertMsg.textContent = 'Informe abaixo a sua receita mensal para acompanhar o consumo.';

} else if (expense > referenceBase) {

alertMsg.textContent = `Atenção: consumo acima da sua receita (${formatBRL(referenceBase)}).`;

} else {

alertMsg.textContent = `Receita de referência: ${formatBRL(referenceBase)} (entradas: ${formatBRL(referenceIncome)}).`;

}

}



if (typeof ensureEditableMonthlyLimitControl === 'function') {

ensureEditableMonthlyLimitControl();

}

renderBalanceEvolutionChart();

}



function getFilteredTransactions() {

return state.transactions.filter((tx) => {

const txDate = String(tx.date || '').slice(0, 10);

if (state.filterStartDate && txDate < state.filterStartDate) return false;

if (state.filterEndDate && txDate > state.filterEndDate) return false;

return true;

});

}



function renderTransactions() {

const tbody = document.getElementById('transactions-tbody');

if (!tbody) return;



const filtered = getFilteredTransactions();

if (!filtered.length) {

tbody.innerHTML =

'<tr><td colspan="6" style="color: var(--text-secondary); padding: 14px;">Nenhum lançamento encontrado no período.</td></tr>';

return;

}



const trashIconSvg = `

<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">

<polyline points="3 6 5 6 21 6"></polyline>

<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>

<path d="M10 11v6"></path>

<path d="M14 11v6"></path>

<path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path>

</svg>

`;



tbody.innerHTML = filtered

.map((tx) => {

const isIncome = tx.type === 'income';

const isInvestment = tx.type === 'investment';

const sign = isIncome ? '+' : '-';

const color = isIncome ? '#10b981' : isInvestment ? '#3b82f6' : '#ef4444';

const typeLabel = isIncome ? 'Entrada' : isInvestment ? 'Investimento' : 'Saída';

const instBadge =

tx.totalInstallments && tx.totalInstallments > 1

? ` <span style="font-size: 0.78rem; color: var(--text-secondary);">(${tx.installmentNumber || 1}/${tx.totalInstallments}x)</span>`

: '';

const amountText = state.hideBalance ? `${sign} R$ ••••` : `${sign} ${formatBRL(tx.amount)}`;



return `

<tr data-id="${escapeHtml(tx.id)}">

<td>${formatDateBR(tx.date)}</td>

<td>${escapeHtml(tx.description)}${instBadge}</td>

<td>${escapeHtml(tx.category || 'Outros')}</td>

<td>${typeLabel}</td>

<td style="color: ${color}; font-weight: 700; white-space: nowrap;">${amountText}</td>

<td class="no-print">

<button

type="button"

class="delete-tx-btn"

data-delete-id="${escapeHtml(tx.id)}"

title="Excluir lançamento"

aria-label="Excluir lançamento"

style="background: transparent; border: none; color: #94a3b8; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 5px; border-radius: 6px;"

>${trashIconSvg}</button>

</td>

</tr>

`;

})

.join('');



tbody.querySelectorAll('.delete-tx-btn').forEach((btn) => {

btn.addEventListener('click', (e) => {

e.stopPropagation();

const idToDelete = btn.dataset.deleteId;

state.transactions = state.transactions.filter((item) => item.id !== idToDelete);

saveState();

renderAll();

});

});

}



function renderInstallments() {

const listEl = document.getElementById('installments-list');

if (!listEl) return;



listEl.style.width = '100%';

listEl.style.margin = '0';

listEl.style.padding = '0';

listEl.style.display = 'block';

listEl.style.textAlign = 'left';



const installmentTxs = state.transactions

.filter((tx) => Number(tx.totalInstallments) > 1)

.sort((a, b) => {

const dCmp = String(a.date || '').localeCompare(String(b.date || ''));

if (dCmp !== 0) return dCmp;

return (Number(a.installmentNumber) || 1) - (Number(b.installmentNumber) || 1);

});



if (!installmentTxs.length) {

listEl.innerHTML =

'<p style="color: var(--text-secondary); font-size: 0.9rem; margin: 0;">Nenhuma compra parcelada cadastrada.</p>';

return;

}



const totalRemaining = installmentTxs

.filter((tx) => !tx.isPaid)

.reduce((acc, tx) => acc + (Number(tx.amount) || 0), 0);

const paidCount = installmentTxs.filter((tx) => Boolean(tx.isPaid)).length;

const totalCount = installmentTxs.length;



const summaryHtml = `

<div style="display: flex; justify-content: flex-start; align-items: center; flex-wrap: wrap; gap: 16px; width: 100%; margin-bottom: 10px; font-size: 0.85rem; color: var(--text-secondary);">

<span>${paidCount}/${totalCount} parcelas pagas</span>

<span>Restante: <strong style="color: #f8fafc;">${state.hideBalance ? 'R$ ••••' : formatBRL(totalRemaining)}</strong></span>

</div>

`;



const rowsHtml = installmentTxs

.map((tx) => {

const num = Number(tx.installmentNumber) || 1;

const total = Number(tx.totalInstallments) || 2;

const paid = Boolean(tx.isPaid);

const amountText = state.hideBalance ? 'R$ ••••' : formatBRL(tx.amount);



return `

<tr data-tx-id="${escapeHtml(tx.id)}" style="border-bottom: 1px solid rgba(148,163,184,0.14);">

<td style="padding: 9px 10px 9px 0; text-align: left; white-space: nowrap;">${formatDateBR(tx.date)}</td>

<td style="padding: 9px 10px; text-align: left;">

<strong>${escapeHtml(tx.description)}</strong>

<span style="font-size: 0.78rem; color: var(--text-secondary); margin-left: 4px;">${num}/${total}x</span>

</td>

<td style="padding: 9px 10px; text-align: left; white-space: nowrap; font-weight: 700;">${amountText}</td>

<td style="padding: 9px 10px; text-align: left; white-space: nowrap;">

<span style="font-size: 0.78rem; padding: 3px 8px; border-radius: 999px; background: ${paid ? 'rgba(16,185,129,0.16)' : 'rgba(245,158,11,0.16)'}; color: ${paid ? '#34d399' : '#fbbf24'};">

${paid ? 'Paga' : 'Pendente'}

</span>

</td>

<td class="no-print" style="padding: 9px 0 9px 10px; text-align: left; white-space: nowrap;">

<button

type="button"

class="toggle-installment-btn"

data-tx-id="${escapeHtml(tx.id)}"

style="padding: 5px 12px; border-radius: 7px; border: 1px solid ${paid ? 'rgba(148,163,184,0.35)' : '#10b981'}; background: ${paid ? 'transparent' : '#10b981'}; color: ${paid ? '#e2e8f0' : '#052e16'}; font-size: 0.8rem; font-weight: 700; cursor: pointer;"

>

${paid ? 'Desfazer' : 'Pagar'}

</button>

</td>

</tr>

`;

})

.join('');



listEl.innerHTML = `

${summaryHtml}

<div style="width: 100%; overflow-x: auto;">

<table style="width: 100%; border-collapse: collapse; font-size: 0.88rem; table-layout: auto; text-align: left;">

<thead>

<tr style="text-align: left; color: var(--text-secondary); border-bottom: 1px solid rgba(148,163,184,0.24);">

<th style="padding: 8px 10px 8px 0; text-align: left; white-space: nowrap;">Vencimento</th>

<th style="padding: 8px 10px; text-align: left;">Compra / Parcela</th>

<th style="padding: 8px 10px; text-align: left; white-space: nowrap;">Valor</th>

<th style="padding: 8px 10px; text-align: left; white-space: nowrap;">Status</th>

<th class="no-print" style="padding: 8px 0 8px 10px; text-align: left; white-space: nowrap;">Ação</th>

</tr>

</thead>

<tbody>${rowsHtml}</tbody>

</table>

</div>

`;



listEl.querySelectorAll('.toggle-installment-btn').forEach((btn) => {

btn.addEventListener('click', () => {

const txId = btn.dataset.txId;

const targetTx = state.transactions.find((t) => t.id === txId);

if (targetTx) {

targetTx.isPaid = !targetTx.isPaid;

saveState();

renderInstallments();

}

});

});

}



function ensureVoiceWaveStyles() {

if (document.getElementById('voice-wave-style')) return;

const style = document.createElement('style');

style.id = 'voice-wave-style';

style.textContent = `

@keyframes mfWaveBounce {

0%, 100% { transform: scaleY(0.35); opacity: 0.55; }

50% { transform: scaleY(1); opacity: 1; }

}

.voice-wave.active span,

.voice-wave.is-recording span,

.voice-wave.listening span,

#voice-wave.active span {

animation: mfWaveBounce 0.75s ease-in-out infinite;

}

`;

document.head.appendChild(style);

}



function setVoiceRecordingUI(isRecording) {

state.isRecording = Boolean(isRecording);

ensureVoiceWaveStyles();



const btn = typeof getVoiceButton === 'function' ? getVoiceButton() : null;

const waveContainer =

document.getElementById('voice-wave') ||

document.querySelector('.voice-wave, [data-role="voice-wave"]');



if (btn) {

btn.classList.toggle('is-recording', state.isRecording);

btn.classList.toggle('recording', state.isRecording);

btn.classList.toggle('listening', state.isRecording);

btn.setAttribute('aria-pressed', state.isRecording ? 'true' : 'false');

btn.style.transform = '';

btn.disabled = false;

}



if (waveContainer) {

waveContainer.classList.toggle('active', state.isRecording);

waveContainer.classList.toggle('is-recording', state.isRecording);

waveContainer.classList.toggle('listening', state.isRecording);

}

}



function normalizeVoiceNumberWords(raw) {

let txt = String(raw || '').toLowerCase();



const units = {

zero: 0, um: 1, uma: 1, dois: 2, duas: 2, três: 3, tres: 3,

quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,

dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14,

quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19

};

const tens = {

vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50,

sessenta: 60, setenta: 70, oitenta: 80, noventa: 90

};

const hundreds = {

cem: 100, cento: 100, duzentos: 200, duzentas: 200,

trezentos: 300, trezentas: 300, quatrocentos: 400, quatrocentas: 400,

quinhentos: 500, quinhentas: 500, seiscentos: 600, seiscentas: 600,

setecentos: 700, setecentas: 700, oitocentos: 800, oitocentas: 800,

novecentos: 900, novecentas: 900

};



txt = txt

.replace(/\brs\b|\breais?\b|\b real\b/gi, ' ')

.replace(/\bcentavos?\b/gi, ' ')

.replace(/\bvírgula\b|\bvirgula\b/gi, ',')

.replace(/\be\s+meio\b/gi, ',50')

.replace(/\bmeia\b/gi, ',50');



txt = txt.replace(

/\b(?:(um|uma|dois|duas|três|tres|quatro|cinco|seis|sete|oito|nove|\d+)\s+)?mil\b/gi,

(_, mult) => {

const m = mult ? (units[mult.toLowerCase()] ?? parseInt(mult, 10)) : 1;

return String((Number.isFinite(m) ? m : 1) * 1000);

}

);



const wordTokens = Object.keys({ ...hundreds, ...tens, ...units }).join('|');

const comboRegex = new RegExp(`\\b(?:${wordTokens})(?:\\s+(?:e\\s+)?(?:${wordTokens}))*\\b`, 'gi');

txt = txt.replace(comboRegex, (match) => {

const parts = match

.toLowerCase()

.split(/\s+/)

.filter((p) => p && p !== 'e');

let total = 0;

let hasAny = false;

for (const p of parts) {

if (hundreds[p] !== undefined) {

total += hundreds[p];

hasAny = true;

} else if (tens[p] !== undefined) {

total += tens[p];

hasAny = true;

} else if (units[p] !== undefined) {

total += units[p];

hasAny = true;

}

}

return hasAny ? String(total) : match;

});



return txt;

}



function parseVoiceTransaction(rawTranscript) {

const original = String(rawTranscript || '').trim();

if (!original) return null;



const normalized = normalizeVoiceNumberWords(original);



let type = 'expense';

if (/\b(recebi|salário|salario|entrada|ganhei|freela|pix\s+recebido|venda)\b/i.test(normalized)) {

type = 'income';

} else if (/\b(investi|investimento|tesouro|cdb|ação|acao|ações|acoes|fii|cripto)\b/i.test(normalized)) {

type = 'investment';

}



const totalInstallments = typeof detectInstallmentsFromText === 'function'

? detectInstallmentsFromText(normalized)

: 1;



const withoutInstallments = normalized.replace(

/\b(?:em|de|parcelado\s+em|até)?\s*\d{1,2}\s*(?:x|vezes|parcelas?)\b/gi,

' '

);



const moneyMatches = [

...withoutInstallments.matchAll(

/(?:r\$\s*)?(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/gi

)

];



let amount = 0;

for (const m of moneyMatches) {

const candidate = sanitizeReceiptAmount(parseCurrencyInput(m[1]));

if (candidate !== null && candidate > amount) {

amount = candidate;

}

}



if (!amount || amount <= 0) return null;



let category = 'Outros';

if (/\b(mercado|supermercado|feira|padaria|açougue|acougue|hortifruti)\b/i.test(normalized)) {

category = 'Alimentação';

} else if (/\b(uber|99|gasolina|combustível|combustivel|ônibus|onibus|metrô|metro|estacionamento)\b/i.test(normalized)) {

category = 'Transporte';

} else if (/\b(aluguel|condomínio|condominio|luz|energia|água|agua|internet|gás|gas)\b/i.test(normalized)) {

category = 'Moradia';

} else if (/\b(farmácia|farmacia|médico|medico|consulta|exame|remédio|remedio)\b/i.test(normalized)) {

category = 'Saúde';

} else if (type === 'income') {

category = 'Receita';

} else if (type === 'investment') {

category = 'Investimentos';

}



const description = original

.replace(/\b(gastei|paguei|comprei|recebi|ganhei|investi|no\s+crédito|no\s+debito|no\s+débito|no\s+pix|em\s+\d+\s*(?:x|vezes|parcelas?))\b/gi, ' ')

.replace(/\b(?:r\$\s*)?\d+(?:[.,]\d{1,2})?\b/gi, ' ')

.replace(/\s+/g, ' ')

.trim() || (type === 'income' ? 'Entrada por Voz' : 'Lançamento por Voz');



return {

description: description.slice(0, 60),

amount,

type,

category,

totalInstallments

};

}



function submitVoiceTransactionAuto(parsed) {

if (!parsed || !parsed.amount || parsed.amount <= 0 || typeof addTransaction !== 'function') {

return false;

}



const descInput = document.getElementById('description');

const amtInput = document.getElementById('amount');

const typeInput = document.getElementById('type');

const catInput = document.getElementById('category');

const instInput = document.getElementById('installments');



if (descInput) descInput.value = parsed.description;

if (amtInput) amtInput.value = parsed.amount.toFixed(2);

if (typeInput) typeInput.value = parsed.type;

if (catInput) catInput.value = parsed.category;

if (instInput) instInput.value = String(parsed.totalInstallments);



const created = addTransaction({

description: parsed.description,

amount: parsed.amount,

type: parsed.type,

category: parsed.category,

date: todayISO(),

totalInstallments: parsed.totalInstallments,

isPaid: true

});



if (descInput) descInput.value = '';

if (amtInput) amtInput.value = '';

if (instInput) instInput.value = '1';



return Array.isArray(created) && created.length > 0;

}



function showVoiceResultPreview(transcript, parsed) {

const resultBox = document.getElementById('voice-result');

if (!resultBox) return;

resultBox.style.display = 'block';

if (parsed) {

resultBox.textContent =

`"${transcript}" → ${parsed.description} (${formatBRL(parsed.amount)}${parsed.totalInstallments > 1 ? ` em ${parsed.totalInstallments}x` : ''})`;

} else {

resultBox.textContent = `"${transcript}"`;

}

}



function stopVoiceRecognition(reason = 'done') {

if (activeRecognition) {

try {

activeRecognition.onresult = null;

activeRecognition.onerror = null;

activeRecognition.onend = null;

activeRecognition.stop();

} catch (_) {}

activeRecognition = null;

}

setVoiceRecordingUI(false);

if (reason === 'cancel' && typeof resetVoicePrompt === 'function') {

resetVoicePrompt();

}

}



function startVoiceRecognition() {

const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

if (!SpeechRec) {

setVoiceRecordingUI(false);

notifyUser('Reconhecimento de voz não suportado neste navegador.', 4000);

return;

}



if (state.isRecording || activeRecognition) {

stopVoiceRecognition('done');

return;

}



voiceTranscriptBuffer = '';

let autoSubmitted = false;



const rec = new SpeechRec();

rec.lang = 'pt-BR';

rec.interimResults = true;

rec.continuous = false;

rec.maxAlternatives = 1;

activeRecognition = rec;



setVoiceRecordingUI(true);

notifyUser('Ouvindo... fale valor, descrição e parcelas.', 0);



rec.onresult = (event) => {

let interim = '';

let finalText = '';

for (let i = event.resultIndex; i < event.results.length; i++) {

const res = event.results[i];

const txt = (res && res[0] && res[0].transcript) || '';

if (res.isFinal) {

finalText += txt;

} else {

interim += txt;

}

}

const combined = (finalText || interim).trim();

if (combined) {

voiceTranscriptBuffer = combined;

showVoiceResultPreview(combined, parseVoiceTransaction(combined));

}

};



rec.onerror = (event) => {

const code = (event && event.error) || 'unknown';

stopVoiceRecognition('error');

if (code === 'not-allowed' || code === 'service-not-allowed') {

notifyUser('Permissão do microfone bloqueada no navegador.', 4500);

} else if (code === 'no-speech') {

notifyUser('Nenhuma fala detectada. Tente novamente.', 3500);

} else if (code === 'network') {

notifyUser('Falha de rede no reconhecimento de voz.', 3500);

} else {

notifyUser('Não foi possível capturar o áudio. Tente de novo.', 3500);

}

};



rec.onend = () => {

const spoken = String(voiceTranscriptBuffer || '').trim();

voiceTranscriptBuffer = '';

stopVoiceRecognition('done');



if (!spoken || autoSubmitted) {

if (typeof resetVoicePrompt === 'function') resetVoicePrompt();

return;

}



const parsed = parseVoiceTransaction(spoken);

if (!parsed || parsed.amount <= 0) {

notifyUser(`Ouvi "${spoken}", mas não identifiquei o valor.`, 4000);

return;

}



autoSubmitted = true;

const saved = submitVoiceTransactionAuto(parsed);

if (saved) {

notifyUser(`Enviado por voz: ${parsed.description} (${formatBRL(parsed.amount)}).`, 3500);

} else {

notifyUser('Lançamento já registrado.', 2500);

}

};



try {

rec.start();

} catch (err) {

console.error('Erro ao iniciar reconhecimento de voz:', err);

stopVoiceRecognition('error');

notifyUser('Erro ao destravar o microfone. Recarregue se persistir.', 4000);

}

}



function initVoiceInput() {

setVoiceRecordingUI(false);



const voiceBtn = typeof getVoiceButton === 'function' ? getVoiceButton() : null;

if (voiceBtn && !voiceBtn.dataset.voiceBound) {

voiceBtn.dataset.voiceBound = '1';

voiceBtn.addEventListener('click', (e) => {

e.preventDefault();

if (state.isRecording) {

stopVoiceRecognition('done');

} else {

startVoiceRecognition();

}

});

}



document.querySelectorAll('button').forEach((btn) => {

if (btn.dataset.voiceBound === '1') return;

const label = `${btn.id || ''} ${btn.getAttribute('aria-label') || ''} ${btn.textContent || ''}`.toLowerCase();

if (/\b(microfone|falar|áudio|audio|voz)\b/.test(label)) {

btn.dataset.voiceBound = '1';

btn.addEventListener('click', (e) => {

e.preventDefault();

if (state.isRecording) {

stopVoiceRecognition('done');

} else {

startVoiceRecognition();

}

});

}

});

}

})();

Recebi o Bloco 1 — ele está exatamente como você enviou, com o gráfico de evolução de saldo, dashboard, transações, parceladas, reconhecimento de voz e o fechamento })();.

Pode mandar o Bloco 2 e a sua recapitulação do que está funcionando e do que falhou, para seguirmos ponto a ponto.

// --- PLANOS, ASSINATURAS, CHECKOUT (CARTÃO / PIX) E LGPD ---

function resolvePlanKey(rawKey) {

const k = String(rawKey || '').trim().toLowerCase();

if (!k) return null;

if (PLAN_RULES[k]) return k;

if (k.includes('trial') || k.includes('teste') || k.includes('7')) return 'trial_7d';

if (k.includes('month') || k.includes('mensal')) return 'monthly';

if (k.includes('year') || k.includes('annual') || k.includes('anual')) return 'annual';

return null;

}



function recordLgpdConsent({ action, channel, email, phone, planId, notes }) {

const entry = {

id: `lgpd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,

action: action || 'consent_granted',

legalBasis: 'consent_and_contract_execution_lgpd',

purpose: 'expiration_and_renewal_notifications_whatsapp_email',

policyVersion: LGPD_POLICY_VERSION,

planId: planId || null,

channel: channel || 'whatsapp_email',

maskedEmail: email ? maskEmailForUI(email) : null,

maskedPhone: phone ? maskPhoneForUI(phone) : null,

notes: notes || '',

timestamp: new Date().toISOString()

};

state.lgpdConsentLog.unshift(entry);

if (state.lgpdConsentLog.length > 50) {

state.lgpdConsentLog = state.lgpdConsentLog.slice(0, 50);

}

return entry;

}



function buildSubscriptionRecord({ planKey, email, phone, paymentMethod, consentAccepted }) {

const rule = PLAN_RULES[planKey] || PLAN_RULES.monthly;

const startDate = todayISO();

const expirationDate = addDaysISO(startDate, rule.durationDays);

const alertDate = addDaysISO(startDate, rule.alertOnDay);

const cleanEmail = String(email || '').trim().toLowerCase();

const cleanPhone = normalizePhoneBR(phone);

const method = paymentMethod === 'pix' ? 'pix' : 'card';



return {

subscriptionId: `sub_${Date.now()}`,

planId: rule.id,

planLabel: rule.label,

paymentMethod: method,

status: 'active_pending_backend_sync',

startDate,

alertDate,

expirationDate,

alertRuleSummary: rule.summary,

contact: {

email: cleanEmail,

whatsapp: cleanPhone

},

notifications: {

whatsappEnabled: Boolean(consentAccepted && cleanPhone),

emailEnabled: Boolean(consentAccepted && cleanEmail),

optedOut: false

},

lgpd: {

consentGiven: Boolean(consentAccepted),

consentTimestamp: new Date().toISOString(),

policyVersion: LGPD_POLICY_VERSION,

purpose: 'Notificação prévia de vencimento e renovação do plano via WhatsApp e e-mail',

retentionNote: 'Dados mantidos enquanto a assinatura estiver ativa ou até solicitação de revogação/exclusão.'

}

};

}



async function syncSubscriptionWithBackend(subscriptionRecord) {

const payload = {

subscriptionId: subscriptionRecord.subscriptionId,

planId: subscriptionRecord.planId,

paymentMethod: subscriptionRecord.paymentMethod,

startDate: subscriptionRecord.startDate,

alertDate: subscriptionRecord.alertDate,

expirationDate: subscriptionRecord.expirationDate,

contact: {

email: subscriptionRecord.contact.email,

whatsapp: subscriptionRecord.contact.whatsapp

},

notifications: subscriptionRecord.notifications,

lgpd: subscriptionRecord.lgpd

};



try {

const res = await fetch(SUBSCRIPTION_ENDPOINT, {

method: 'POST',

headers: { 'Content-Type': 'application/json' },

body: JSON.stringify(payload)

});

if (!res.ok) {

return { synced: false, reason: `HTTP_${res.status}` };

}

return { synced: true };

} catch (_) {

return { synced: false, reason: 'OFFLINE_OR_ENDPOINT_PENDING' };

}

}



async function revokeLgpdNotificationConsent() {

if (!state.subscription) {

notifyUser('Nenhuma assinatura ativa para revogar alertas.', 3000);

return;

}



const current = state.subscription;

current.notifications = {

whatsappEnabled: false,

emailEnabled: false,

optedOut: true,

optedOutAt: new Date().toISOString()

};

current.lgpd.consentRevokedAt = new Date().toISOString();



recordLgpdConsent({

action: 'consent_revoked_opt_out',

channel: 'whatsapp_email',

email: current.contact && current.contact.email,

phone: current.contact && current.contact.whatsapp,

planId: current.planId,

notes: 'Titular revogou consentimento para avisos de vencimento.'

});



saveState();



try {

await fetch(LGPD_OPT_OUT_ENDPOINT, {

method: 'POST',

headers: { 'Content-Type': 'application/json' },

body: JSON.stringify({

subscriptionId: current.subscriptionId,

optedOutAt: current.notifications.optedOutAt,

policyVersion: LGPD_POLICY_VERSION

})

});

} catch (_) {}



renderSubscriptionsSection();

notifyUser('Alertas desativados conforme LGPD.', 3000);

}



function clearLocalSubscriptionAndLogs() {

const prevPlan = state.subscription ? state.subscription.planId : null;

state.subscription = null;

state.lgpdConsentLog = [];

saveState();



recordLgpdConsent({

action: 'local_data_erased',

planId: prevPlan,

notes: 'Dados locais da assinatura removidos pelo usuário.'

});

saveState();

renderSubscriptionsSection();

notifyUser('Dados locais removidos.', 2500);

}



function updatePaymentMethodUI(method) {

const cleanMethod = method === 'pix' ? 'pix' : 'card';

const methodInput = document.getElementById('checkout-payment-method');

if (methodInput) methodInput.value = cleanMethod;



const cardBox = document.getElementById('checkout-card-fields');

const pixBox = document.getElementById('checkout-pix-info');

if (cardBox) cardBox.style.display = cleanMethod === 'card' ? 'grid' : 'none';

if (pixBox) pixBox.style.display = cleanMethod === 'pix' ? 'block' : 'none';



document.querySelectorAll('[data-payment-method]').forEach((btn) => {

const active = btn.dataset.paymentMethod === cleanMethod;

btn.style.borderColor = active ? '#fbbf24' : 'rgba(148,163,184,0.3)';

btn.style.background = active ? 'rgba(245,158,11,0.16)' : 'rgba(2,6,23,0.45)';

btn.style.color = active ? '#fde68a' : '#cbd5e1';

});

}



function openPlanCheckout(rawPlanKey) {

const planKey = resolvePlanKey(rawPlanKey) || 'monthly';

pendingCheckoutPlanKey = planKey;

const rule = PLAN_RULES[planKey];



const modalOrBox = document.getElementById('plan-checkout-modal') || document.getElementById('plan-checkout-panel');

if (modalOrBox) {

modalOrBox.style.display = 'flex';

modalOrBox.classList.remove('hidden');

}



const titleEl = document.getElementById('checkout-selected-plan-title');

const ruleEl = document.getElementById('checkout-selected-plan-rule');

const planInput = document.getElementById('checkout-plan-input');



if (titleEl) titleEl.textContent = rule.label;

if (ruleEl) ruleEl.textContent = rule.summary;

if (planInput) planInput.value = planKey;



updatePaymentMethodUI('card');



const phoneInput =

document.getElementById('checkout-phone') ||

document.getElementById('checkout-whatsapp') ||

document.querySelector('[data-checkout="phone"]');

const emailInput =

document.getElementById('checkout-email') ||

document.querySelector('[data-checkout="email"]');

const consentInput =

document.getElementById('checkout-lgpd-consent') ||

document.querySelector('[data-checkout="lgpd"]');



if (state.subscription && state.subscription.contact) {

if (phoneInput && !phoneInput.value) {

phoneInput.value = state.subscription.contact.whatsapp || '';

}

if (emailInput && !emailInput.value) {

emailInput.value = state.subscription.contact.email || '';

}

}

if (consentInput) {

consentInput.checked = false;

}



if (phoneInput) {

phoneInput.focus();

}

}



function closePlanCheckout() {

pendingCheckoutPlanKey = null;

const modalOrBox = document.getElementById('plan-checkout-modal') || document.getElementById('plan-checkout-panel');

if (modalOrBox) {

modalOrBox.style.display = 'none';

modalOrBox.classList.add('hidden');

}

}



async function handlePlanCheckoutSubmit(e) {

if (e) e.preventDefault();



const planInput = document.getElementById('checkout-plan-input');

const planKey = resolvePlanKey((planInput && planInput.value) || pendingCheckoutPlanKey) || 'monthly';

const methodEl = document.getElementById('checkout-payment-method');

const paymentMethod = methodEl && methodEl.value === 'pix' ? 'pix' : 'card';



const phoneEl =

document.getElementById('checkout-phone') ||

document.getElementById('checkout-whatsapp') ||

document.querySelector('[data-checkout="phone"]');

const emailEl =

document.getElementById('checkout-email') ||

document.querySelector('[data-checkout="email"]');

const consentEl =

document.getElementById('checkout-lgpd-consent') ||

document.querySelector('[data-checkout="lgpd"]');



const rawPhone = phoneEl ? phoneEl.value : '';

const rawEmail = emailEl ? emailEl.value : '';

const consentAccepted = Boolean(consentEl && consentEl.checked);



if (!isValidPhoneBR(rawPhone)) {

notifyUser('Informe um WhatsApp válido com DDD.', 3500);

if (phoneEl) phoneEl.focus();

return;

}



if (!isValidEmail(rawEmail)) {

notifyUser('Informe um e-mail válido.', 3500);

if (emailEl) emailEl.focus();

return;

}



if (!consentAccepted) {

notifyUser('Marque o aceite LGPD abaixo para continuar.', 3500);

if (consentEl) consentEl.focus();

return;

}



const record = buildSubscriptionRecord({

planKey,

email: rawEmail,

phone: rawPhone,

paymentMethod,

consentAccepted: true

});



state.subscription = record;

recordLgpdConsent({

action: 'consent_granted_at_checkout',

channel: 'whatsapp_email',

email: record.contact.email,

phone: record.contact.whatsapp,

planId: record.planId,

notes: `Pagamento: ${paymentMethod.toUpperCase()} • Aviso em ${formatDateBR(record.alertDate)}`

});

saveState();



const syncResult = await syncSubscriptionWithBackend(record);

if (syncResult.synced) {

record.status = 'active';

saveState();

}



closePlanCheckout();

renderSubscriptionsSection();

notifyUser(

paymentMethod === 'pix'

? `Pix gerado para ${record.planLabel}! Aviso em ${formatDateBR(record.alertDate)}.`

: `${record.planLabel} ativado! Aviso em ${formatDateBR(record.alertDate)}.`,

4000

);

}



function ensureSubscriptionsUI() {

const section =

document.getElementById('subscriptions-section') ||

document.getElementById('plans-section');

if (!section) return;



let host = document.getElementById('plans-lgpd-checkout-container');

if (!host) {

host = document.createElement('div');

host.id = 'plans-lgpd-checkout-container';

host.style.cssText = 'width: 100%; margin-top: 10px; display: flex; flex-direction: column; gap: 12px;';



host.innerHTML = `

<div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding: 12px 14px; border-radius: 12px; background: #f59e0b; color: #0f172a; box-shadow: 0 4px 14px rgba(245,158,11,0.28);">

<div style="font-size: 0.92rem; font-weight: 800;">Teste grátis por 7 dias</div>

<button type="button" data-plan="trial_7d" style="padding: 8px 16px; border-radius: 8px; border: none; background: #0f172a; color: #fbbf24; font-size: 0.84rem; font-weight: 800; cursor: pointer;">

Fazer upgrade

</button>

</div>



<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px;">

<button type="button" data-plan="monthly" style="padding: 12px 14px; border-radius: 10px; border: 1px solid rgba(59,130,246,0.45); background: rgba(37,99,235,0.16); color: #f8fafc; font-weight: 700; font-size: 0.9rem; cursor: pointer; text-align: left;">

Plano Mensal

<span style="display: block; font-size: 0.74rem; font-weight: 400; color: #94a3b8; margin-top: 2px;">Cartão ou Pix →</span>

</button>

<button type="button" data-plan="annual" style="padding: 12px 14px; border-radius: 10px; border: 1px solid rgba(148,163,184,0.28); background: rgba(15,23,42,0.5); color: #f8fafc; font-weight: 700; font-size: 0.9rem; cursor: pointer; text-align: left;">

Plano Anual

<span style="display: block; font-size: 0.74rem; font-weight: 400; color: #94a3b8; margin-top: 2px;">Cartão ou Pix →</span>

</button>

</div>



<form id="plan-checkout-modal" style="display: none; border: 1px solid rgba(245,158,11,0.45); border-radius: 12px; padding: 14px; background: rgba(15,23,42,0.82); flex-direction: column; gap: 10px;">

<input type="hidden" id="checkout-plan-input" value="monthly" />

<input type="hidden" id="checkout-payment-method" value="card" />



<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">

<div>

<strong id="checkout-selected-plan-title" style="font-size: 0.96rem;">Checkout</strong>

<span id="checkout-selected-plan-rule" style="display: block; font-size: 0.74rem; color: #94a3b8; margin-top: 2px;"></span>

</div>

<button type="button" id="cancel-plan-checkout-btn" style="background: transparent; border: 1px solid rgba(148,163,184,0.3); color: #cbd5e1; border-radius: 6px; padding: 4px 9px; font-size: 0.74rem; cursor: pointer;">Fechar</button>

</div>



<div style="display: flex; gap: 8px;">

<button type="button" data-payment-method="card" style="flex: 1; padding: 8px 10px; border-radius: 8px; border: 1px solid #fbbf24; background: rgba(245,158,11,0.16); color: #fde68a; font-size: 0.82rem; font-weight: 700; cursor: pointer;">Cartão</button>

<button type="button" data-payment-method="pix" style="flex: 1; padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(148,163,184,0.3); background: rgba(2,6,23,0.45); color: #cbd5e1; font-size: 0.82rem; font-weight: 700; cursor: pointer;">Pix</button>

</div>



<div id="checkout-card-fields" style="display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 8px;">

<input type="text" inputmode="numeric" placeholder="Número do cartão" style="padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(148,163,184,0.3); background: rgba(2,6,23,0.65); color: #f8fafc; font-size: 0.82rem;" />

<input type="text" inputmode="numeric" placeholder="MM/AA" style="padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(148,163,184,0.3); background: rgba(2,6,23,0.65); color: #f8fafc; font-size: 0.82rem;" />

<input type="text" inputmode="numeric" placeholder="CVV" style="padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(148,163,184,0.3); background: rgba(2,6,23,0.65); color: #f8fafc; font-size: 0.82rem;" />

</div>



<div id="checkout-pix-info" style="display: none; padding: 8px 10px; border-radius: 8px; border: 1px dashed rgba(52,211,153,0.45); background: rgba(16,185,129,0.08); color: #6ee7b7; font-size: 0.78rem;">

Pagamento instantâneo via Pix liberado após confirmar seus dados abaixo.

</div>



<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 8px;">

<input id="checkout-phone" type="tel" required placeholder="WhatsApp com DDD" style="padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(148,163,184,0.3); background: rgba(2,6,23,0.65); color: #f8fafc; font-size: 0.84rem;" />

<input id="checkout-email" type="email" required placeholder="Seu e-mail" style="padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(148,163,184,0.3); background: rgba(2,6,23,0.65); color: #f8fafc; font-size: 0.84rem;" />

</div>



<button type="submit" id="confirm-plan-checkout-btn" style="align-self: flex-start; padding: 8px 18px; border-radius: 8px; border: none; background: #f59e0b; color: #0f172a; font-size: 0.84rem; font-weight: 800; cursor: pointer;">

Confirmar

</button>



<label style="display: flex; align-items: flex-start; gap: 6px; font-size: 0.7rem; color: #94a3b8; line-height: 1.35; cursor: pointer; border-top: 1px solid rgba(148,163,184,0.14); padding-top: 8px;">

<input id="checkout-lgpd-consent" type="checkbox" required style="margin-top: 2px; transform: scale(0.9);" />

<span>LGPD: autorizo o uso do WhatsApp e e-mail apenas para avisos de vencimento.</span>

</label>

</form>



<div id="subscription-status-card" style="font-size: 0.74rem; color: #94a3b8;"></div>

`;



section.appendChild(host);



host.querySelectorAll('[data-payment-method]').forEach((btn) => {

btn.addEventListener('click', () => updatePaymentMethodUI(btn.dataset.paymentMethod));

});



const cancelBtn = document.getElementById('cancel-plan-checkout-btn');

if (cancelBtn) cancelBtn.addEventListener('click', closePlanCheckout);



const checkoutForm = document.getElementById('plan-checkout-modal');

if (checkoutForm) checkoutForm.addEventListener('submit', handlePlanCheckoutSubmit);

}

}



function renderSubscriptionsSection() {

ensureSubscriptionsUI();

const card = document.getElementById('subscription-status-card');

if (!card) return;



const sub = state.subscription;

if (!sub) {

card.innerHTML =

'<div style="font-size: 0.7rem; color: #64748b;">LGPD: dados protegidos e usados apenas para avisos de vencimento.</div>';

return;

}



const emailDisplay = state.hideBalance

? maskEmailForUI(sub.contact && sub.contact.email)

: escapeHtml((sub.contact && sub.contact.email) || '-');

const phoneDisplay = state.hideBalance

? maskPhoneForUI(sub.contact && sub.contact.whatsapp)

: escapeHtml((sub.contact && sub.contact.whatsapp) || '-');



const optedOut = Boolean(sub.notifications && sub.notifications.optedOut);

const alertStatusText = optedOut ? 'Avisos revogados' : `Alerta em ${formatDateBR(sub.alertDate)}`;

const methodLabel = sub.paymentMethod === 'pix' ? 'Pix' : 'Cartão';



card.innerHTML = `

<div style="border: 1px solid rgba(148,163,184,0.18); border-radius: 10px; padding: 10px 12px; background: rgba(15,23,42,0.35); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">

<div style="font-size: 0.74rem; color: #cbd5e1;">

<strong>${escapeHtml(sub.planLabel)}</strong> (${methodLabel}) • ${escapeHtml(alertStatusText)} • ${phoneDisplay} / ${emailDisplay}

</div>

<div style="display: flex; gap: 8px;">

${

!optedOut

? '<button type="button" id="revoke-lgpd-consent-btn" style="background: transparent; border: none; color: #fbbf24; font-size: 0.7rem; text-decoration: underline; cursor: pointer; padding: 0;">Revogar avisos</button>'

: ''

}

<button type="button" id="erase-local-sub-btn" style="background: transparent; border: none; color: #f87171; font-size: 0.7rem; text-decoration: underline; cursor: pointer; padding: 0;">Apagar dados</button>

</div>

</div>

`;



const revokeBtn = document.getElementById('revoke-lgpd-consent-btn');

if (revokeBtn) revokeBtn.addEventListener('click', revokeLgpdNotificationConsent);

const eraseBtn = document.getElementById('erase-local-sub-btn');

if (eraseBtn) eraseBtn.addEventListener('click', clearLocalSubscriptionAndLogs);

}



function initSubscriptionPlans() {

ensureSubscriptionsUI();



document.querySelectorAll('[data-plan], [data-subscription-plan]').forEach((btn) => {

if (btn.dataset.planBound === '1') return;

btn.dataset.planBound = '1';

btn.addEventListener('click', (e) => {

e.preventDefault();

const rawKey = btn.dataset.plan || btn.dataset.subscriptionPlan || btn.id || btn.textContent;

openPlanCheckout(rawKey);

});

});



const checkoutForm = document.getElementById('plan-checkout-modal') || document.getElementById('checkout-form');

if (checkoutForm && checkoutForm.tagName === 'FORM' && !checkoutForm.dataset.submitBound) {

checkoutForm.dataset.submitBound = '1';

checkoutForm.addEventListener('submit', handlePlanCheckoutSubmit);

}



renderSubscriptionsSection();

}



function renderGoals() {

const listEl = document.getElementById('goals-list');

if (!listEl) return;



const { balance, referenceIncome } = computeSummary();

if (!state.goals.length) {

listEl.innerHTML =

'<p style="color: var(--text-secondary); font-size: 0.9rem;">Nenhuma meta cadastrada ainda. Crie uma meta personalizada com o valor do seu objetivo.</p>';

return;

}



listEl.innerHTML = state.goals

.map((rawGoal) => {

const goal = typeof normalizeGoal === 'function' ? normalizeGoal(rawGoal) : rawGoal;

const target = Math.max(1, Number(goal.targetAmount) || 1);

const current =

goal.linkMode === 'balance'

? Math.max(0, balance)

: goal.linkMode === 'income'

? Math.max(0, referenceIncome)

: Math.max(0, goal.savedAmount || 0);

const pct = Math.min(100, Math.max(0, Math.round((current / target) * 100)));

const currentText = state.hideBalance ? 'R$ ••••' : formatBRL(current);

const targetText = state.hideBalance ? 'R$ ••••' : formatBRL(target);



return `

<div class="card goal-card" data-goal-id="${escapeHtml(goal.id)}" style="margin: 0; padding: 14px 16px;">

<div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 8px;">

<strong>${escapeHtml(goal.name)}</strong>

<span style="font-size: 0.85rem; color: var(--text-secondary);">${pct}%</span>

</div>

<div style="font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 8px;">

${currentText} de ${targetText}

</div>

<div style="width: 100%; height: 8px; background: rgba(255,255,255,0.08); border-radius: 999px; overflow: hidden;">

<div style="width: ${pct}%; height: 100%; background: #3b82f6;"></div>

</div>

</div>

`;

})

.join('');

}



function renderAll() {

if (typeof renderAuthVisibility === 'function') renderAuthVisibility();

if (typeof toggleHideBalanceVisual === 'function') toggleHideBalanceVisual();

renderDashboard();

renderTransactions();

renderInstallments();

renderGoals();

renderSubscriptionsSection();

}



function hasRecentDuplicateTransaction(description, amount, installments, baseDate) {

const now = Date.now();

const sig = `${String(description || '').trim().toLowerCase()}|${Number(amount).toFixed(2)}|${installments}|${baseDate}`;

if (sig === lastReceiptSignature && now - lastReceiptTimestamp < 5000) {

return true;

}

lastReceiptSignature = sig;

lastReceiptTimestamp = now;

return false;

}



function addTransaction({

description,

amount,

type = 'expense',

category = 'Outros',

date = todayISO(),

totalInstallments = 1,

isPaid = true,

skipDuplicateGuard = false

}) {

const cleanAmount = sanitizeReceiptAmount(amount) ?? Math.abs(Number(amount) || 0);

if (!cleanAmount || cleanAmount <= 0) return [];



const installments = Math.max(1, Math.min(120, parseInt(totalInstallments, 10) || 1));

const cleanDesc = String(description || 'Lançamento').trim() || 'Lançamento';

const cleanCat = String(category || 'Outros').trim() || 'Outros';

const baseDate = String(date || todayISO()).slice(0, 10);



if (!skipDuplicateGuard && hasRecentDuplicateTransaction(cleanDesc, cleanAmount, installments, baseDate)) {

return [];

}



const normalizedType =

type === 'income' ? 'income' : type === 'investment' ? 'investment' : 'expense';

const created = [];

const stamp = Date.now();



if (installments > 1) {

const groupId = `grp_${stamp}_${Math.random().toString(36).slice(2, 7)}`;

const baseInstallment = Number((cleanAmount / installments).toFixed(2));

const diffCents = Number((cleanAmount - baseInstallment * installments).toFixed(2));



for (let i = 1; i <= installments; i++) {

const instAmount =

i === installments

? Number((baseInstallment + diffCents).toFixed(2))

: baseInstallment;



const tx = {

id: `tx_${stamp}_${i}_${Math.random().toString(36).slice(2, 6)}`,

installmentGroupId: groupId,

description: cleanDesc,

amount: instAmount,

originalTotalAmount: Number(cleanAmount.toFixed(2)),

paymentMethod: 'installment',

type: normalizedType,

category: cleanCat,

date: addMonthsISO(baseDate, i - 1),

installmentNumber: i,

totalInstallments: installments,

isPaid: i === 1 ? Boolean(isPaid) : false

};

state.transactions.unshift(tx);

created.push(tx);

}

} else {

const tx = {

id: `tx_${stamp}_${Math.random().toString(36).slice(2, 7)}`,

description: cleanDesc,

amount: Number(cleanAmount.toFixed(2)),

originalTotalAmount: Number(cleanAmount.toFixed(2)),

paymentMethod: 'cash',

type: normalizedType,

category: cleanCat,

date: baseDate,

installmentNumber: 1,

totalInstallments: 1,

isPaid: Boolean(isPaid)

};

state.transactions.unshift(tx);

created.push(tx);

}



saveState();

renderAll();

return created;

}



function shrinkImageLeve(file) {

return new Promise((resolve) => {

if (!file || !file.type || !file.type.startsWith('image/')) {

resolve({ blob: file, mimeType: (file && file.type) || 'application/octet-stream' });

return;

}



if (file.size <= 350 * 1024 && typeof createImageBitmap !== 'function') {

resolve({ blob: file, mimeType: file.type });

return;

}



const url = URL.createObjectURL(file);

const img = new Image();



img.onload = () => {

try {

const w = img.naturalWidth || img.width || 0;

const h = img.naturalHeight || img.height || 0;

if (!w || !h) {

URL.revokeObjectURL(url);

resolve({ blob: file, mimeType: file.type });

return;

}



const maxSide = Math.max(w, h);

const ratio = maxSide > MAX_IMAGE_SIDE ? MAX_IMAGE_SIDE / maxSide : 1;

const outW = Math.max(1, Math.round(w * ratio));

const outH = Math.max(1, Math.round(h * ratio));



const canvas = document.createElement('canvas');

canvas.width = outW;

canvas.height = outH;

const ctx = canvas.getContext('2d', { alpha: false });

if (!ctx) {

URL.revokeObjectURL(url);

resolve({ blob: file, mimeType: file.type });

return;

}



ctx.fillStyle = '#ffffff';

ctx.fillRect(0, 0, outW, outH);

ctx.drawImage(img, 0, 0, outW, outH);



canvas.toBlob(

(blob) => {

URL.revokeObjectURL(url);

canvas.width = 0;

canvas.height = 0;

if (blob && blob.size > 0) {

resolve({ blob, mimeType: 'image/jpeg' });

} else {

resolve({ blob: file, mimeType: file.type });

}

},

'image/jpeg',

JPEG_QUALITY

);

} catch (_) {

URL.revokeObjectURL(url);

resolve({ blob: file, mimeType: file.type });

}

};



img.onerror = () => {

URL.revokeObjectURL(url);

resolve({ blob: file, mimeType: file.type });

};



img.src = url;

});

}



function blobToBase64(blob) {

return new Promise((resolve, reject) => {

const reader = new FileReader();

reader.onload = () => {

const result = String(reader.result || '');

const base64 = result.includes(',') ? result.split(',')[1] : result;

resolve(base64);

};

reader.onerror = reject;

reader.readAsDataURL(blob);

});

}



function detectInstallmentsFromText(text) {

const raw = String(text || '');

if (!raw.trim()) return 1;

const patterns = [

/\b(\d{1,2})\s*[x×]\b/i,

/\(\s*(\d{1,2})\s*[x×]\s*R?\$?/i,

/\b(?:em|de|parcelado\s+em|parcelas\s+em|até)\s+(\d{1,2})\s*(?:x|vezes|parcelas?)\b/i,

/\b(\d{1,2})\s*(?:vezes|parcelas?)\b/i,

/\b0?([2-9]|1[0-2])\s*\/\s*(0?[2-9]|1[0-2])\b/i

];

for (const re of patterns) {

const m = raw.match(re);

if (m) {

const candidate = parseInt(m[1], 10);

if (candidate >= 2 && candidate <= 72) {

return candidate;

}

}

}

return 1;

}



function stripDatesHoursAndIdsFromText(text) {

return String(text || '')

.replace(/\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b/g, ' ')

.replace(/\b\d{2,4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}\b/g, ' ')

.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ')

.replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, ' ')

.replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, ' ')

.replace(/\b(?:operação|operacao|aut|nsu|aid|série|serie|protocolo|chave(?:\s+de\s+acesso)?|nfc-?e|nf-?e)\s*#?\s*[:\-]?\s*[a-z0-9\s.-]{6,}/gi, ' ')

.replace(/(?:\d[\s.-]*){8,}/g, ' ')

.replace(/(?:^|[^\d,])(?:19|20)[.\s]?\d{2}(?=$|[^\d,])/g, ' ');

}



function extractPaidValueFromReceiptText(text) {

if (!text || typeof text !== 'string') return null;



const linhas = text

.split(/\r?\n/)

.map((l) => l.trim())

.filter(Boolean);



const termosIgnorar = [

'CHAVE DE ACESSO', 'PROTOCOLO', 'CNPJ', 'CPF', 'LEI FEDERAL', 'TRIBUTOS',

'NSU', 'NFC-E', 'NF-E', 'SERIE', 'SÉRIE', 'OPERADORA', 'CAIXA',

'CONSULTA', 'HTTP', 'WWW.', 'DATA DE AUTORIZA', 'CONSUMIDOR',

'EMISSÃO', 'EMISSAO', 'VENCIMENTO'

];



const termosPrioritarios = [

'VALOR PAGO', 'VALOR TOTAL', 'TOTAL A PAGAR', 'TOTAL GERAL',

'TOTAL', 'VALOR DA COMPRA', 'VALOR DO PIX', 'PIX'

];



const temTermoIgnorado = (linha) => {

const upper = linha.toUpperCase();

return termosIgnorar.some((termo) => upper.includes(termo));

};



const extrairValoresDaLinha = (linha) => {

if (!linha || temTermoIgnorado(linha)) return [];



const limpa = stripDatesHoursAndIdsFromText(linha);

const regex =

/R\$\s*(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)|(\d{1,3}(?:[.\s]\d{3})+,\d{1,2}|\d+,\d{1,2})\b/gi;



const encontrados = [];

for (const m of limpa.matchAll(regex)) {

const bruto = (m[1] || m[2] || '').replace(/\s+/g, '');

const parsed = parseCurrencyInput(bruto);

const val = sanitizeReceiptAmount(parsed);

if (val !== null) {

encontrados.push({

val,

hasRS: /R\$/i.test(m[0]),

hasComma: bruto.includes(',')

});

}

}

return encontrados;

};



for (let i = 0; i < linhas.length; i++) {

const linha = linhas[i];

const upper = linha.toUpperCase();

if (temTermoIgnorado(linha)) continue;



const batePrioridade = termosPrioritarios.some((t) => upper.includes(t));

if (batePrioridade) {

const naMesma = extrairValoresDaLinha(linha);

if (naMesma.length > 0) {

naMesma.sort((a, b) => {

if (a.hasRS !== b.hasRS) return b.hasRS - a.hasRS;

if (a.hasComma !== b.hasComma) return b.hasComma - a.hasComma;

return b.val - a.val;

});

return naMesma[0].val;

}



if (i + 1 < linhas.length) {

const naProxima = extrairValoresDaLinha(linhas[i + 1]);

if (naProxima.length > 0) {

naProxima.sort((a, b) => {

if (a.hasRS !== b.hasRS) return b.hasRS - a.hasRS;

if (a.hasComma !== b.hasComma) return b.hasComma - a.hasComma;

return b.val - a.val;

});

return naProxima[0].val;

}

}

}

}



return null;

}



function extractMoneyTokensFromText(text) {

const paidStrict = extractPaidValueFromReceiptText(text);

if (paidStrict !== null) {

return [

{

val: paidStrict,

hasRS: true,

raw: `R$ ${paidStrict.toFixed(2).replace('.', ',')}`

}

];

}



const cleaned = stripDatesHoursAndIdsFromText(text);

const regex =

/R\$\s*(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)|(\d{1,3}(?:[.\s]\d{3})+,\d{1,2}|\d+,\d{1,2})\b/gi;

const items = [];

for (const m of cleaned.matchAll(regex)) {

const hasRS = /R\$/i.test(m[0]);

const rawNum = (m[1] || m[2] || '').replace(/\s+/g, '');

const val = sanitizeReceiptAmount(parseCurrencyInput(rawNum));

if (val !== null && val < 5000000) {

items.push({ val, hasRS, raw: m[0].trim() });

}

}

return items;

}



function pickBestAmountFromOCRText(text, installments) {

const paidStrict = extractPaidValueFromReceiptText(text);

if (paidStrict !== null) return paidStrict;



const lines = String(text || '')

.split(/\r?\n/)

.map((l) => l.trim())

.filter(Boolean);



const ignoreLineRegex =

/\b(chave\s*(?:de\s*)?acesso|protocolo|cnpj|cpf|lei\s*federal|tributos|nsu|nfc-?e|nf-?e|s[ée]rie|operadora|caixa|consulta|http|www\.|data\s*de\s*autoriza|emiss[aã]o|vencimento)\b/i;

const totalKeywords =

/\b(total|você\s*cobrou|voce\s*cobrou|valor\s*(?:da\s*)?(?:compra|pago|final|liquido|líquido)|a\s*pagar|aprovado|pix)\b/i;

const installmentLineRegex = /\(\s*\d{1,2}\s*[x×]|\b\d{1,2}\s*[x×]\s*R?\$|\bparcela/i;



const priorityAmounts = [];

const fallbackAmounts = [];



for (let i = 0; i < lines.length; i++) {

const line = lines[i];

if (ignoreLineRegex.test(line)) continue;



const nextLine = lines[i + 1] || '';

const isInstallmentLine = installmentLineRegex.test(line);



let tokens = extractMoneyTokensFromText(line);

if (

!tokens.length &&

totalKeywords.test(line) &&

nextLine &&

!ignoreLineRegex.test(nextLine) &&

!installmentLineRegex.test(nextLine)

) {

tokens = extractMoneyTokensFromText(nextLine);

}



if (!tokens.length) continue;



for (const tk of tokens) {

const cleanVal = sanitizeReceiptAmount(tk.val);

if (cleanVal === null) continue;



if (totalKeywords.test(line) && !isInstallmentLine) {

priorityAmounts.push(cleanVal);

} else if (!isInstallmentLine) {

fallbackAmounts.push(cleanVal);

}

}

}



if (priorityAmounts.length) return Math.max(...priorityAmounts);

if (fallbackAmounts.length) return Math.max(...fallbackAmounts);



if (installments > 1) {

for (const line of lines) {

if (ignoreLineRegex.test(line)) continue;

if (installmentLineRegex.test(line)) {

const instTokens = extractMoneyTokensFromText(line)

.map((t) => sanitizeReceiptAmount(t.val))

.filter((v) => v !== null);

if (instTokens.length) {

const multiplied = sanitizeReceiptAmount(Math.max(...instTokens) * installments);

if (multiplied !== null) return multiplied;

}

}

}

}



return 0;

}



async function extractReceiptWithOCR(sourceBlob) {

if (typeof Tesseract === 'undefined') {

return {

amount: 0,

installments: 1,

paymentMethod: 'cash',

description: 'Compra via Comprovante',

source: 'none'

};

}



const { data } = await Tesseract.recognize(sourceBlob, 'por');

const text = (data && data.text) || '';

const installments = detectInstallmentsFromText(text);

const amount = pickBestAmountFromOCRText(text, installments);



let description = 'Compra via Comprovante';

if (/mercado\s*pago/i.test(text)) description = 'Mercado Pago';



return {

amount,

installments,

paymentMethod: installments > 1 ? 'installment' : 'cash',

description,

source: 'ocr'

};

}



async function extractReceiptWithAI(file) {

const { blob: lightBlob, mimeType } = await shrinkImageLeve(file);

const apiKey = getGeminiApiKey();



if (!apiKey) return await extractReceiptWithOCR(lightBlob);



try {

const base64Data = await blobToBase64(lightBlob);

const controller = new AbortController();

const timeoutId = setTimeout(() => controller.abort(), 20000);



const response = await fetch(

`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,

{

method: 'POST',

headers: { 'Content-Type': 'application/json' },

signal: controller.signal,

body: JSON.stringify({

contents: [

{

parts: [

{ inline_data: { mime_type: mimeType, data: base64Data } },

{

text:

'Extraia os dados financeiros deste comprovante.\n' +

'- "amount": valor total como número.\n' +

'- "installments": quantidade de parcelas (1 se à vista).\n' +

'- "description": nome curto do estabelecimento ou meio de pagamento.\n' +

'Responda apenas em JSON válido.'

}

]

}

],

generationConfig: {

temperature: 0,

responseMimeType: 'application/json',

responseSchema: {

type: 'OBJECT',

properties: {

amount: { type: 'NUMBER' },

installments: { type: 'INTEGER' },

description: { type: 'STRING' }

},

required: ['amount', 'installments']

}

}

})

}

);



clearTimeout(timeoutId);

if (!response.ok) throw new Error(`Falha na API Gemini (${response.status})`);



const data = await response.json();

const rawText =

data &&

data.candidates &&

data.candidates[0] &&

data.candidates[0].content &&

data.candidates[0].content.parts &&

data.candidates[0].content.parts[0] &&

data.candidates[0].content.parts[0].text;



const parsed = JSON.parse(rawText || '{}');

const rawAmount =

typeof parsed.amount === 'string' ? parseCurrencyInput(parsed.amount) : Number(parsed.amount);

const amount = sanitizeReceiptAmount(rawAmount) ?? 0;

const installments = Math.max(1, Math.min(120, parseInt(parsed.installments, 10) || 1));

const description = String(parsed.description || '').trim() || 'Compra via Comprovante';



if (amount <= 0) return await extractReceiptWithOCR(lightBlob);



return {

amount,

installments,

paymentMethod: installments > 1 ? 'installment' : 'cash',

description,

source: 'ai'

};

} catch (aiErr) {

console.warn('Falha ou demora na IA, usando fallback OCR:', aiErr);

return await extractReceiptWithOCR(lightBlob);

}

}



function populateTransactionFormFromReceipt(parsed) {

const descInput = document.getElementById('description');

const amountInput = document.getElementById('amount');

const dateInput = document.getElementById('date');

const typeSelect = document.getElementById('type');

const installmentsInput = document.getElementById('installments');



const safeAmount = sanitizeReceiptAmount(parsed && parsed.amount);

if (descInput && parsed.description) descInput.value = parsed.description;

if (amountInput && safeAmount !== null && safeAmount > 0) amountInput.value = safeAmount.toFixed(2);

if (dateInput && !dateInput.value) dateInput.value = todayISO();

if (typeSelect) typeSelect.value = 'expense';

if (installmentsInput) installmentsInput.value = String(parsed.installments || 1);

}



async function handleReceiptFile(file) {

if (!file || isProcessingReceipt) return;

isProcessingReceipt = true;

notifyUser('Lendo comprovante...', 0);



try {

const parsed = await extractReceiptWithAI(file);

const safeAmount = sanitizeReceiptAmount(parsed && parsed.amount);



if (safeAmount === null || safeAmount <= 0) {

notifyUser('Não foi possível ler o valor. Preencha manualmente.', 4000);

return;

}



populateTransactionFormFromReceipt({ ...parsed, amount: safeAmount });



const catEl = document.getElementById('category');

const dateEl = document.getElementById('date');

const typeEl = document.getElementById('type');

const descEl = document.getElementById('description');

const instEl = document.getElementById('installments');



const created = addTransaction({

description:

(descEl && descEl.value && descEl.value.trim()) ||

parsed.description ||

'Compra via Comprovante',

amount: safeAmount,

type: (typeEl && typeEl.value) || 'expense',

category: (catEl && catEl.value) || 'Outros',

date: (dateEl && dateEl.value) || todayISO(),

totalInstallments: Math.max(

1,

parseInt((instEl && instEl.value) || parsed.installments || 1, 10) || 1

),

isPaid: true

});



if (!created.length) {

notifyUser('Lançamento já registrado.', 2500);

return;

}



notifyUser('Lançamento adicionado!', 2500);

} catch (err) {

console.error('Erro ao processar comprovante:', err);

notifyUser('Erro ao ler o comprovante.', 3500);

} finally {

isProcessingReceipt = false;

}

}



function initReceiptScanner() {

const fileInput =

document.getElementById('receipt-file-input') ||

document.getElementById('scan-receipt-input') ||

document.querySelector('input[type="file"]');



const scanBtn =

document.getElementById('scan-receipt-btn') ||

document.getElementById('btn-scan-receipt') ||

document.querySelector('[data-action="scan-receipt"]');



if (scanBtn && fileInput) {

scanBtn.addEventListener('click', () => {

if (isProcessingReceipt) return;

fileInput.click();

});

}



if (fileInput) {

fileInput.addEventListener('change', async (e) => {

const inputEl = e.target;

const file = inputEl && inputEl.files && inputEl.files[0];

if (!file) return;

await handleReceiptFile(file);

inputEl.value = '';

});

}

}



function initPrintExport() {

const triggerPrint = (e) => {

if (e) e.preventDefault();

try {

window.print();

} catch (err) {

console.error('Erro ao abrir impressão:', err);

notifyUser('Não foi possível abrir a impressão neste navegador.', 3000);

}

};



document

.querySelectorAll(

'#print-btn, #export-pdf-btn, #export-print-btn, #btn-print, #btn-export-pdf, [data-action="print"], [data-action="export-pdf"]'

)

.forEach((btn) => btn.addEventListener('click', triggerPrint));



document.querySelectorAll('button, a').forEach((el) => {

const txt = (el.textContent || '').trim().toLowerCase();

if (txt.includes('imprimir') || txt.includes('exportar pdf') || txt.includes('pdf')) {

if (!el.dataset.printBound) {

el.dataset.printBound = '1';

el.addEventListener('click', triggerPrint);

}

}

});

}



function initNavigationAndActions() {

document.querySelectorAll('.nav-item[data-section]').forEach((btn) => {

btn.addEventListener('click', (e) => {

e.preventDefault();

if (typeof showSection === 'function') showSection(btn.dataset.section);

});

});



const hideBtn = typeof getHideBalanceButton === 'function' ? getHideBalanceButton() : null;

if (hideBtn) {

hideBtn.addEventListener('click', (e) => {

e.preventDefault();

state.hideBalance = !state.hideBalance;

saveState();

renderAll();

});

}



const txForm =

document.getElementById('transaction-form') ||

document.getElementById('add-transaction-form');

if (txForm) {

txForm.addEventListener('submit', (e) => {

e.preventDefault();

const descEl = document.getElementById('description');

const amtEl = document.getElementById('amount');

const typeEl = document.getElementById('type');

const catEl = document.getElementById('category');

const dateEl = document.getElementById('date');

const instEl = document.getElementById('installments');



const amount = sanitizeReceiptAmount(parseCurrencyInput(amtEl ? amtEl.value : 0));

if (!amount || amount <= 0) {

notifyUser('Informe um valor válido maior que zero.', 3000);

return;

}



const totalInstallments = instEl ? Math.max(1, parseInt(instEl.value, 10) || 1) : 1;



addTransaction({

description: descEl ? descEl.value : 'Lançamento',

amount,

type: typeEl ? typeEl.value : 'expense',

category: catEl ? catEl.value : 'Outros',

date: dateEl && dateEl.value ? dateEl.value : todayISO(),

totalInstallments

});



txForm.reset();

if (dateEl) dateEl.value = todayISO();

notifyUser('Lançamento salvo!', 2500);

});

}



const startFilter = document.getElementById('filter-start-date');

const endFilter = document.getElementById('filter-end-date');

if (startFilter) {

startFilter.addEventListener('change', () => {

state.filterStartDate = startFilter.value || '';

saveState();

renderTransactions();

});

}

if (endFilter) {

endFilter.addEventListener('change', () => {

state.filterEndDate = endFilter.value || '';

saveState();

renderTransactions();

});

}



initPrintExport();

if (typeof setGeminiApiKey === 'function') window.setGeminiKey = setGeminiApiKey;

}



document.addEventListener('DOMContentLoaded', () => {

try {

if (typeof loadState === 'function') loadState();

const dateInput = document.getElementById('date');

if (dateInput && !dateInput.value && typeof todayISO === 'function') dateInput.value = todayISO();

initNavigationAndActions();

initVoiceInput();

initSubscriptionPlans();

initReceiptScanner();

if (typeof resetVoicePrompt === 'function') resetVoicePrompt();

if (typeof showSection === 'function') showSection(state.activeSection || 'dashboard-section');

renderAll();

} catch (err) {

console.error('Falha na inicialização do script.js:', err);

}

});

})();