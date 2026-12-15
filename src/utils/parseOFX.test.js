import assert from 'node:assert/strict';
import test from 'node:test';
import { parseOFX } from './parseOFX.js';

test('classifica valores pelo sinal, independentemente do tipo informado', () => {
  const ofx = [
    '<STMTTRN><TRNTYPE>OTHER<DTPOSTED>20261201<TRNAMT>-123.45<FITID>1<MEMO>Despesa</STMTTRN>',
    '<STMTTRN><TRNTYPE>OTHER<DTPOSTED>20261202<TRNAMT>456.78<FITID>2<MEMO>Receita</STMTTRN>',
    '<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261203<TRNAMT>-12,50<FITID>3<MEMO>Débito</STMTTRN>',
    '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261204<TRNAMT>+23,50<FITID>4<MEMO>Crédito</STMTTRN>'
  ].join('\n');

  assert.deepEqual(parseOFX(ofx), [
    { date: '01', description: 'Despesa', FITID: '1', debit: 123.45, credit: 0 },
    { date: '02', description: 'Receita', FITID: '2', debit: 0, credit: 456.78 },
    { date: '03', description: 'Débito', FITID: '3', debit: 12.5, credit: 0 },
    { date: '04', description: 'Crédito', FITID: '4', debit: 0, credit: 23.5 }
  ]);
});

test('ignora transações sem valor numérico', () => {
  const ofx = '<STMTTRN><DTPOSTED>20261201<TRNAMT><MEMO>Inválido</STMTTRN>';
  assert.deepEqual(parseOFX(ofx), []);
});
