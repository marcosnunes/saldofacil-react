/** Parse de OFX simples para extrair transações bancárias. */
export function parseOFX(ofxData) {
  const transactions = [];
  const lines = ofxData.split(/<STMTTRN>/);

  for (let i = 1; i < lines.length; i++) {
    const transactionData = lines[i];
    const transaction = {};

    const dateMatch = transactionData.match(/<DTPOSTED>(\d{8})/);
    const amountMatch = transactionData.match(/<TRNAMT>([+-]?\d+(?:[.,]\d+)?)/);
    const fitidMatch = transactionData.match(/<FITID>([^<]+)/);
    const memoMatch = transactionData.match(/<MEMO>([^<]+)/);

    if (dateMatch) transaction.date = dateMatch[1].substring(6, 8);
    if (memoMatch) transaction.description = memoMatch[1].trim();
    if (fitidMatch) transaction.FITID = fitidMatch[1].trim();

    if (amountMatch) {
      const amount = parseFloat(amountMatch[1].replace(',', '.'));
      transaction.debit = amount < 0 ? Math.abs(amount) : 0;
      transaction.credit = amount >= 0 ? amount : 0;
    }

    if (transaction.date && transaction.description && (transaction.credit !== undefined || transaction.debit !== undefined)) {
      transactions.push(transaction);
    }
  }

  return transactions;
}
