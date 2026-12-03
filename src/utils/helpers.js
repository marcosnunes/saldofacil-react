import { ref, get } from 'firebase/database';
import { database } from '../config/firebase';

/** Meses (PT) e chaves em inglês lowercase usadas nas keys do RTDB */
export const monthsPT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

export const monthsLowercase = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december'
];

export function getMonthName(index, lang = 'pt') {
  if (lang === 'pt') {
    return monthsPT[index];
  }
  return monthsLowercase[index];
}

export function getMonthIndex(monthName) {
  const lowerName = monthName.toLowerCase();
  const indexEN = monthsLowercase.indexOf(lowerName);
  if (indexEN !== -1) return indexEN;

  const indexPT = monthsPT.findIndex(m => m.toLowerCase() === lowerName);
  return indexPT;
}

export function formatCurrency(value, currency = 'BRL') {
  const num = Number(value) || 0;
  try {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(num);
  } catch {
    // Fallback simples
    return `R$ ${num.toFixed(2)}`;
  }
}

export function uuidv4() {
  // Simple UUID v4 generator (sufficient for client-side ids)
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Busca todos os anos disponíveis para um usuário
 * Retorna array com os anos que possuem dados no Firebase
 */
export async function getAvailableYears(userId) {
  try {
    const userRef = ref(database, `users/${userId}`);
    const snapshot = await get(userRef);
    
    if (!snapshot.exists()) {
      return [];
    }

    const userData = snapshot.val();
    const years = Object.keys(userData)
      .filter(key => !isNaN(parseInt(key)))
      .map(key => parseInt(key))
      .sort((a, b) => a - b);

    return years;
  } catch {
    console.error('Erro ao buscar os anos disponíveis.');
    return [];
  }
}

/** Parse de OFX simples para extrair transações (mantido do original) */
export function parseOFX(ofxData) {
  const transactions = [];
  const lines = ofxData.split(/<STMTTRN>/);

  for (let i = 1; i < lines.length; i++) {
    const transactionData = lines[i];
    const transaction = {};

    const typeMatch = transactionData.match(/<TRNTYPE>([^<]+)/);
    const dateMatch = transactionData.match(/<DTPOSTED>(\d{8})/);
    const amountMatch = transactionData.match(/<TRNAMT>([-\d,.]*)/);
    const fitidMatch = transactionData.match(/<FITID>([^<]+)/);
    const memoMatch = transactionData.match(/<MEMO>([^<]+)/);

    if (dateMatch) transaction.date = dateMatch[1].substring(6, 8);
    if (memoMatch) transaction.description = memoMatch[1].trim();
    if (fitidMatch) transaction.FITID = fitidMatch[1].trim();

    if (amountMatch) {
      const amount = parseFloat(amountMatch[1].replace(',', '.'));
      if (typeMatch && typeMatch[1].toUpperCase() === 'CREDIT') {
        transaction.credit = Math.abs(amount);
        transaction.debit = 0;
      } else {
        transaction.debit = Math.abs(amount);
        transaction.credit = 0;
      }
    }

    if (transaction.date && transaction.description && (transaction.credit !== undefined || transaction.debit !== undefined)) {
      transactions.push(transaction);
    }
  }

  return transactions;
}

export function parseCreditCardOFX(ofxData) {
  const transactions = [];
  const monthsPTLocal = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
  ];

  // Para cartão, DTASOF normalmente representa a competência da fatura.
  const statementDateMatch = ofxData.match(/<DTASOF>(\d{8})/i) || ofxData.match(/<DTEND>(\d{8})/i);
  const statementYear = statementDateMatch ? parseInt(statementDateMatch[1].substring(0, 4), 10) : null;
  const statementMonthIndex = statementDateMatch ? parseInt(statementDateMatch[1].substring(4, 6), 10) - 1 : null;
  const statementMonth = statementMonthIndex !== null && statementMonthIndex >= 0 && statementMonthIndex <= 11
    ? monthsPTLocal[statementMonthIndex]
    : null;

  const transactionBlocks = ofxData.split(/<STMTTRN>/i).slice(1);
  if (transactionBlocks.length === 0) {
    return [];
  }

  const getTagValue = (block, tag) => {
    const regex = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i');
    const match = block.match(regex);
    return match ? match[1].trim() : '';
  };

  for (const rawBlock of transactionBlocks) {
    const block = rawBlock.split(/<\/STMTTRN>/i)[0];
    const amountRaw = getTagValue(block, 'TRNAMT');
    const postedDateRaw = getTagValue(block, 'DTPOSTED');
    const fitidRaw = getTagValue(block, 'FITID');
    const memoRaw = getTagValue(block, 'MEMO') || getTagValue(block, 'NAME') || 'Lancamento cartao';

    const amount = parseFloat(String(amountRaw).replace(',', '.'));
    if (!Number.isFinite(amount)) {
      continue;
    }

    // Importa apenas despesas do cartão (valores negativos).
    if (amount >= 0) {
      continue;
    }

    const postedDateMatch = postedDateRaw.match(/(\d{8})/);
    let year = statementYear;
    let monthIndex = statementMonthIndex;
    let day = '';
    let monthNumber = '';
    let postedYear = '';

    if ((!year || monthIndex === null || monthIndex < 0 || monthIndex > 11) && postedDateMatch) {
      const dateStr = postedDateMatch[1];
      year = parseInt(dateStr.substring(0, 4), 10);
      monthIndex = parseInt(dateStr.substring(4, 6), 10) - 1;
    }

    if (postedDateMatch) {
      const dateStr = postedDateMatch[1];
      postedYear = dateStr.substring(0, 4);
      day = dateStr.substring(6, 8);
      monthNumber = dateStr.substring(4, 6);
    }

    if (!year || monthIndex === null || monthIndex < 0 || monthIndex > 11) {
      continue;
    }

    const month = monthsPTLocal[monthIndex];
    const fitid = fitidRaw || `${year}${monthIndex + 1}-${memoRaw}-${Math.abs(amount).toFixed(2)}`;
    const description = day && monthNumber ? `${memoRaw} (${day}/${monthNumber})` : memoRaw;
    const purchaseDate = day && monthNumber && postedYear ? `${day}/${monthNumber}/${postedYear}` : null;

    transactions.push({
      month,
      year,
      invoiceMonth: statementMonth || month,
      invoiceYear: statementYear || year,
      purchaseDate,
      description,
      value: Math.abs(amount),
      fitid
    });
  }

  return transactions;
}

/**
 * Busca os dados financeiros persistidos do usuário para a IA local.
 * Os nós são mantidos no formato original para não descartar campos dos registros.
 */
export const fetchAndSaveDataForAI = async userId => {
  if (!userId) {
    console.error("ID do usuário não fornecido para buscar dados para IA.");
    return null;
  }

  try {
    const sources = [
      'users',
      'creditCardData',
      'creditCardBalances',
      'investmentsData',
      'investmentBalances',
      'tithes'
    ];
    const snapshots = await Promise.all(
      sources.map(source => get(ref(database, `${source}/${userId}`)))
    );
    const data = Object.fromEntries(
      sources.map((source, index) => [source, snapshots[index].val() || {}])
    );
    return data;
  } catch (error) {
    console.error("Erro ao buscar os dados para análise.", error);
    return null;
  }
};
